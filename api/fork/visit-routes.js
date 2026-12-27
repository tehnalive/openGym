// /api/trainer/links/{id}/(visits|pass|reminders) and the bot's /api/telegram/callback (TG14, section 19). The rules are
// in visits.js, the bot's side in visit-messages.js.
import { TELEGRAM_BOT_TOKEN, TELEGRAM_LOGIN } from './config.js';
import { ID_RE, isTrainer } from './trainer.js';
import { CALLBACK_WINDOW_MS, signedCallback } from './visit-messages.js';
import { applyPassOp, canBurn, checkMark, checkPassOp, prune, setMark, visitsBody } from './visits.js';

export function visitRoutes({ db, saveDb, json, readBody, readSession, audit, tooMany, readStateCached, stateIdentityMatches, service, visits }) {
  const { TRAINER_WRITES, trainerFail, trainerCaller, trainerDayFor, rememberZone } = service;
  const usedSigs = new Map();   // signature -> until when it would still be taken: a press counts once
  const trainedOn = (uid, date) => {
    const list = readStateCached(uid)?.workouts;
    return Array.isArray(list) && list.some(w => w?.d === date);
  };

  // The active link behind `req.trainerId` that `user` is on the given side of.
  const linkOf = (req, user, sides) => (ID_RE.test(req.trainerId || '')
    ? db.trainerLinks.find(l => l.id === req.trainerId && l.status === 'active' && sides.some(side => l[side] === user.id)) : null);

  // The opening of the trainer's two writes: who, which link, the body; the link is looked at again after the await.
  async function trainerWrite(req, res) {
    const user = trainerCaller(req, res);
    if (!user) return null;
    const wait = TRAINER_WRITES.take(user.id);
    if (wait) { tooMany(res, wait); return null; }
    if (!isTrainer(user)) { trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках'); return null; }
    const gone = () => { trainerFail(res, 404, 'link-gone', 'Связь не найдена'); return null; };
    const link = linkOf(req, user, ['coachUid']);
    if (!link) return gone();
    const body = await readBody(req);
    if (readSession(req) !== user || !stateIdentityMatches(req, res, user)) return null;
    if (!db.trainerLinks.includes(link) || link.status !== 'active' || !isTrainer(user)) return gone();
    return { user, link, body, today: trainerDayFor(user, body) };
  }
  // Change, save, or take both back.
  function write(user, link, body, fn) {
    const before = JSON.stringify(link);
    let undoZone = () => {};
    try { fn(); undoZone = rememberZone(user, body); saveDb(); } catch (error) {
      undoZone();
      for (const k of Object.keys(link)) delete link[k];
      Object.assign(link, JSON.parse(before));
      throw error;
    }
  }
  const clientOf = link => db.users.find(u => u.id === link.clientUid);

  return {
    'PUT /api/trainer/links/{id}/visits': async (req, res) => {
      const t = await trainerWrite(req, res);
      if (!t) return;
      const { user, link, body, today } = t;
      const made = checkMark(body, today);
      if (made.error) return trainerFail(res, 400, made.error, made.text);
      if (made.mark === 'burned' && !canBurn(link, made.date)) return trainerFail(res, 409, 'no-pass', 'Абонемента нет, списывать нечего');
      write(user, link, body, () => { setMark(link, made.date, made.mark, !made.mark && trainedOn(link.clientUid, made.date)); prune(link, today); });
      audit(req, 'trainer.visit', { user, target: clientOf(link), msg: made.mark || 'clear' });
      json(res, 200, visitsBody(link, today));
    },
    'PUT /api/trainer/links/{id}/pass': async (req, res) => {
      const t = await trainerWrite(req, res);
      if (!t) return;
      const { user, link, body, today } = t;
      const made = checkPassOp(link, body);
      if (made.error) return trainerFail(res, made.status, made.error, made.text);
      write(user, link, body, () => applyPassOp(link, made, today, made.op === 'start' && trainedOn(link.clientUid, today)));
      audit(req, 'trainer.pass', { user, target: clientOf(link), msg: made.op });
      json(res, 200, visitsBody(link, today));
    },
    // Either side of the link: the trainer's switch is `tell`, the client's own is `quiet`.
    'PUT /api/trainer/links/{id}/reminders': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      const gone = () => trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      const link = linkOf(req, user, ['coachUid', 'clientUid']);
      if (!link) return gone();
      const body = await readBody(req);
      if (readSession(req) !== user || !stateIdentityMatches(req, res, user)) return;
      if (!db.trainerLinks.includes(link) || link.status !== 'active') return gone();
      const coach = link.coachUid === user.id;
      if (coach && !isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      if (typeof body.on !== 'boolean') return trainerFail(res, 400, 'bad-request', 'Напоминание включается или выключается');
      if (coach && link.managed) return trainerFail(res, 409, 'managed-link', 'У подопечного нет Telegram');
      // The zone is the trainer's alone: the client's request must not move their days.
      write(user, link, coach ? body : {}, () => { if (coach) link.tell = body.on; else link.quiet = !body.on; });
      audit(req, 'trainer.reminders', { user, msg: body.on ? 'on' : 'off' });
      json(res, 200, { tell: !!link.tell, quiet: !!link.quiet });
    },
    // A button under one of the bot's messages, passed on by the bot process. No session: the bot's signature is the proof
    // of who pressed, so nothing is looked at before it holds.
    'POST /api/telegram/callback': async (req, res) => {
      const body = await readBody(req);
      const now = Date.now();
      for (const [sig, until] of usedSigs) if (until < now) usedSigs.delete(sig);
      if (!TELEGRAM_LOGIN || !signedCallback(TELEGRAM_BOT_TOKEN, body, now) || usedSigs.has(body.sig)) {
        return json(res, 403, { error: 'bad signature', code: 'bad-signature' });
      }
      usedSigs.set(body.sig, body.at + CALLBACK_WINDOW_MS);
      const { user, target, did, ...answer } = visits.press(body.from, body.data);
      if (did === 'cancel') audit(req, 'trainer.schedule', { user, target });
      else if (did) audit(req, 'trainer.visit', { user, target, msg: did });
      json(res, 200, answer);
    },
  };
}
