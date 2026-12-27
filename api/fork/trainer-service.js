// The trainer mode's shared helpers (TG14, docs/telegram/TRAINER_MODE.md): who is calling, which client a request may
// touch, and how routines get to a client. The routes are in trainer-routes.js, the pure rules in trainer.js and the
// trainer-*.js files beside it.
import { createWindow } from '../rate-limit.js';
import { TRAINER_CLIENT_LIMIT, TOKEN_RE, ID_RE, hashToken, isTrainer, activeLinks, archivedLinks, currentLink, clientLink, inviteState } from './trainer.js';
import { complianceOf } from './trainer-compliance.js';
import { managedLinkFor, DOC_BYTES_MAX } from './trainer-managed.js';
import { ASSIGN_MAX, cleanContent, addToDoc, buildOffer, pushOffer, readTemplates, withoutNotes, seenResult, rememberResult } from './trainer-templates.js';
import { telegramPhotoUrl } from './telegram-auth.mjs';

export function trainerService({ db, saveDb, json, readSession, audit, tooMany, userNow, DATA, UNREADABLE, readStateStrict, stateIdentityMatches, commitBody, sendTelegramNotification }) {
  // Trainer mode (TG14, stage 1). Invites and links live in db.json (`trainerInvites`, `trainerLinks`); the
  // pure rules are in trainer.js. Reading a client's data is the one thing a trainer can do here.
  const TRAINER_INVITE_CREATES = createWindow({ max: 10, windowMs: 3600000 });
  const TRAINER_INVITE_TRIES = createWindow({ max: 20, windowMs: 600000 });
  const TRAINER_READS = createWindow({ max: 30, windowMs: 60000 });
  const TRAINER_WRITES = createWindow({ max: 60, windowMs: 60000 });
  const TRAINER_MANAGED_CREATES = createWindow({ max: 10, windowMs: 3600000 });
  setInterval(() => { TRAINER_INVITE_CREATES.sweep(); TRAINER_INVITE_TRIES.sweep(); TRAINER_READS.sweep(); TRAINER_WRITES.sweep(); TRAINER_MANAGED_CREATES.sweep(); }, 600000).unref();
  // link id -> when its last read was audited, so polling a client's page writes one line per ten minutes.
  const trainerReadNoted = new Map();
  function trainerFail(res, status, code, error, extra) {
    json(res, status, { error, code, ...(extra || {}) });
  }
  // The signed-in caller of a trainer route: a profile made through Telegram, with the tab check passed.
  function trainerCaller(req, res) {
    const user = readSession(req);
    if (!user) { json(res, 401, { error: 'not signed in' }); return null; }
    if (!stateIdentityMatches(req, res, user)) return null;
    if (!user.telegramId) { trainerFail(res, 403, 'telegram-required', 'Режим тренера доступен только при входе через Telegram'); return null; }
    return user;
  }
  // A short message to a client who signed in with Telegram, best effort (as the trainer's reminders): the archive and the
  // return change who can see the diary, so the client is told. Nothing for a client without Telegram or a closed profile.
  function tellClient(link, text) {
    const client = !link.managed && db.users.find(u => u.id === link.clientUid);
    if (client && !client.disabled && client.telegramId) void sendTelegramNotification(client.telegramId, text);
  }
  // The trainer's date ('YYYY-MM-DD') in their own time zone (set by the app), the server's UTC date if none is known.
  // Pauses and the archive are counted in these days.
  function trainerToday(user) {
    const tz = user.trainer && user.trainer.tz;
    return (tz && userNow(tz)?.date) || new Date().toISOString().slice(0, 10);
  }
  // How well the client keeps to the plan (trainer-compliance.js), for the trainer's screens. Only with the history
  // opened (a managed client has everything open); `S` is the document already read for this request, so a client's file
  // is read once. null when the history is closed or the document is unreadable.
  function trainerCompliance(user, link, S) {
    if (!link.grants || !link.grants.history || S === UNREADABLE) return null;
    // A lesson the trainer marked as held is a training day, with a record of it or not.
    const came = Object.entries(link.visits || {}).filter(([, mark]) => mark === 'came').map(([d]) => ({ d }));
    const workouts = came.length ? [...(Array.isArray(S?.workouts) ? S.workouts : []), ...came] : S && S.workouts;
    return complianceOf({ workouts, schedule: link.schedule, link, today: trainerToday(user), tz: user.trainer && user.trainer.tz });
  }
  // The trainer's day for a request that carries the app's time zone (`tz`): the zone is kept for the reminders, as the
  // schedule does, and the day is counted in it.
  function bodyZone(body) {
    const tz = body && typeof body.tz === 'string' && body.tz.length <= 64 ? body.tz : '';
    return tz && userNow(tz) ? tz : '';
  }
  // Only reads: a request that is then refused (a bad date, a link gone) must not change the stored zone.
  function trainerDayFor(user, body) {
    const tz = bodyZone(body);
    return (tz && userNow(tz).date) || trainerToday(user);
  }
  // Called by the write that went through, right before it saves. Returns the way back, for a save that fails.
  function rememberZone(user, body) {
    const tz = bodyZone(body), before = user.trainer;
    if (tz && before && before.tz !== tz) user.trainer = { ...before, tz };
    return () => { user.trainer = before; };
  }
  // The managed client behind `req.trainerId`, for its own trainer only. Another trainer's, a Telegram client's,
  // a revoked and an unknown id all read the same: not there.
  // `statuses` is for the two routes an archived client keeps (the export and the delete).
  function managedTarget(req, res, user, statuses) {
    if (!isTrainer(user)) { trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках'); return null; }
    const found = managedClientOf(user, req.trainerId, statuses);
    if (!found) {
      audit(req, 'trainer.denied', { ok: false, user, msg: 'no-managed-link' });
      trainerFail(res, 404, 'client-gone', 'Подопечный недоступен');
      return null;
    }
    return found;
  }
  // The rule behind managedTarget, for a route that works on several clients (templates, section 17): the managed client
  // of this trainer's active link `id` (`statuses` widens it for the two routes an archived client keeps), or null.
  function managedClientOf(user, id, statuses) {
    if (!isTrainer(user)) return null;
    const link = ID_RE.test(id || '') ? managedLinkFor(db, user.id, id, statuses) : null;
    const client = link && db.users.find(u => u.id === link.clientUid && u.managedBy === user.id);
    return client && !client.disabled ? { link, client } : null;
  }
  // The invite a token stands for, as seen by `user` who is about to open or accept it. A refusal is
  // { fail: { code, args } } with args ready for trainerFail; the wording never tells a stranger anything
  // beyond "this link does not work".
  function trainerInviteFor(token, user) {
    const refuse = (status, code, text) => ({ fail: { code, args: [status, code, text] } });
    const gone = () => refuse(404, 'invite-gone', 'Эта ссылка не работает: она отозвана или неверна');
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) return gone();
    const hash = hashToken(token);
    const invite = db.trainerInvites.find(i => i.hash === hash);
    const coach = invite && db.users.find(u => u.id === invite.coachUid);
    if (!invite || !coach || coach.disabled || !isTrainer(coach)) return gone();
    const state = inviteState(invite);
    if (state === 'revoked') return gone();
    if (state === 'used') return refuse(410, 'invite-used', 'Эта ссылка уже использована');
    if (state === 'expired') return refuse(410, 'invite-expired', 'Срок ссылки истёк, попросите тренера прислать новую');
    if (coach.id === user.id) return refuse(409, 'self-invite', 'Это ваша собственная ссылка');
    // An archived link still stands for the client: no other trainer until the client ends it.
    if (currentLink(db, user.id)) return refuse(409, 'has-trainer', 'У вас уже есть тренер. Сначала прекратите прежний доступ в настройках');
    if (activeLinks(db, coach.id).length >= TRAINER_CLIENT_LIMIT) return refuse(409, 'coach-full', 'У этого тренера сейчас нет свободных мест');
    return { invite, coach };
  }

  // The Telegram picture of a client who signed in with Telegram, for the trainer of an active link only (the client's
  // consent screen names it). Never for a managed client, who has none; the URL is checked again here as everywhere.
  // The archive as the trainer is shown it: the clients that still exist (the count and the list agree).
  function shownArchive(user) {
    return archivedLinks(db, user.id).filter(l => { const c = db.users.find(u => u.id === l.clientUid); return c && !c.disabled; });
  }
  function clientAvatar(client, link) {
    const url = link.managed || !client.telegramId ? '' : telegramPhotoUrl(client.telegramPhotoUrl);
    return url ? { avatarUrl: url } : {};
  }
  // The Telegram client behind `req.trainerId`, for the trainer of its active link only. Another trainer's link, a
  // client's own, an ended one and an unknown id all read the same: not there.
  function telegramClientTarget(req, res, user) {
    if (!isTrainer(user)) { trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках'); return null; }
    const link = ID_RE.test(req.trainerId || '') ? db.trainerLinks.find(l => l.id === req.trainerId && l.status === 'active' && l.coachUid === user.id && !l.managed) : null;
    const client = link && db.users.find(u => u.id === link.clientUid);
    if (!link || !client || client.disabled) {
      audit(req, 'trainer.denied', { ok: false, user, msg: 'no-link' });
      trainerFail(res, 404, 'client-gone', 'Подопечный недоступен: доступ закрыт или не открыт');
      return null;
    }
    return { link, client };
  }

  // ---- trainer templates and copying routines (TG14, docs/telegram/TRAINER_MODE.md section 17) ----
  // A template is the trainer's own file (trainer-templates.js); handing it to a client makes an independent copy:
  //  - a client without Telegram: written into the diary through commitBody, like every write of the trainer to a managed
  //    diary, after the managed client of this trainer's link has been resolved (managedClientOf);
  //  - a client who signed in with Telegram: nothing of their document is written. The offer is put on the link and the
  //    client's own app adds it with its own PUT /api/data.
  function templateCaller(req, res, window) {
    const user = trainerCaller(req, res);
    if (!user) return null;
    if (!isTrainer(user)) { trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках'); return null; }
    const wait = window.take(user.id);
    if (wait) { tooMany(res, wait); return null; }
    return user;
  }
  // The trainer's templates, or null after the 503 when the file cannot be read (it is then left alone).
  function templatesOr503(res, user) {
    const all = readTemplates(DATA, user.id);
    if (!all) trainerFail(res, 503, 'unreadable', 'Шаблоны сейчас не читаются, попробуйте позже');
    return all;
  }
  // One client's share of an assignment: { linkId, result: 'added' | 'offered' | 'error', code? }.
  function deliverToLink(req, user, linkId, content, { templateId = '', templateName = '', via = 'assign', requestId = '', scope = '' } = {}) {
    const fail = code => ({ linkId, result: 'error', code });
    const link = typeof linkId === 'string' && ID_RE.test(linkId)
      ? db.trainerLinks.find(l => l.id === linkId && l.coachUid === user.id && l.status === 'active') : null;
    const client = link && db.users.find(u => u.id === link.clientUid);
    if (!link || !client || client.disabled) return fail('client-gone');
    // The same request again (the answer was lost): what it answered, with nothing written a second time.
    const seen = seenResult(link, requestId, scope);
    if (seen) return seen;
    const keep = result => {
      if (!requestId) return;
      link.assigned = rememberResult(link.assigned, requestId, scope, result);
    };
    if (link.managed) {
      const t = managedClientOf(user, linkId);
      if (!t) return fail('client-gone');
      const cur = readStateStrict(t.client.id);
      if (cur === UNREADABLE) return fail('unreadable');
      const added = addToDoc(cur || {}, content, { templateId });
      if (JSON.stringify(added.doc).length > DOC_BYTES_MAX) return fail('doc-too-big');
      added.doc._ts = Math.max(Date.now(), (Number(cur?._ts) || 0) + 1);
      const out = commitBody(t.client, { state: added.doc, baseRev: cur?._rev || 0, baseWid: cur?._wid }, { coachUid: user.id });
      if (out.status !== 200) return fail('write-failed');
      audit(req, 'trainer.template.assign', { user, target: t.client, msg: via + ':added' });
      const done = { linkId, result: 'added', routineCount: added.routineIds.length };
      // The diary is written; failing to note the request only costs the protection against a repeat.
      const noted = link.assigned;
      keep(done);
      try { if (requestId) saveDb(); } catch (error) { link.assigned = noted; console.error('trainer request id was not saved', error.message); }
      return done;
    }
    const made = buildOffer(content, { templateId, templateName });
    if (made.error) return fail(made.error);
    const before = link.offers, noted = link.assigned;
    link.offers = pushOffer(before, made.offer);
    const done = { linkId, result: 'offered' };
    keep(done);
    try { saveDb(); } catch (error) { link.offers = before; link.assigned = noted; console.error('trainer offer was not saved', error.message); return fail('write-failed'); }
    audit(req, 'trainer.template.assign', { user, target: client, msg: via + ':offered' });
    return done;
  }
  // The links of a body's `linkIds` (or `toLinkIds`): a list of ids, without repeats, at most ASSIGN_MAX.
  function linkIdsOf(raw) {
    if (!Array.isArray(raw) || !raw.length || raw.length > ASSIGN_MAX || !raw.every(x => typeof x === 'string')) return null;
    return [...new Set(raw)];
  }
  // The routines of a managed client's diary named by `ids`, in that order, with the custom exercises they use; or an error body.
  function routinesOfDiary(client, ids) {
    const S = readStateStrict(client.id);
    if (S === UNREADABLE) return { fail: [503, 'unreadable', 'Дневник сейчас не читается, попробуйте позже'] };
    if (!Array.isArray(ids) || !ids.length || !ids.every(x => typeof x === 'string')) return { fail: [400, 'routines-required', 'Выберите хотя бы одну рутину'] };
    const have = new Map((Array.isArray(S?.routines) ? S.routines : []).filter(r => r && typeof r === 'object' && typeof r.id === 'string').map(r => [r.id, r]));
    const picked = [...new Set(ids)].map(id => have.get(id));
    if (picked.some(r => !r)) return { fail: [404, 'routine-gone', 'Такой рутины в дневнике подопечного нет. Подождите секунду, пока дневник сохранится, и повторите'] };
    const content = cleanContent({ routines: picked, customEx: Array.isArray(S?.customEx) ? S.customEx : [] });
    if (content.error) return { fail: [content.status || 400, content.error, content.text] };
    // What the trainer wrote about this client in the notes is not handed on to a template or to another client.
    return { content: { ...withoutNotes(content), dropped: content.dropped, unit: S?.unit === 'lb' ? 'lb' : 'kg' } };
  }

  // The offer `offerId` on the signed-in client's active link, taken off it; { offer, coach } or null.
  function takeOffer(user, offerId) {
    const link = clientLink(db, user.id);
    const at = link && ID_RE.test(offerId || '') ? (link.offers || []).findIndex(o => o && o.id === offerId) : -1;
    if (at < 0) return null;
    const before = link.offers;
    const offer = before[at];
    link.offers = before.filter((_, i) => i !== at);
    try { saveDb(); } catch (error) { link.offers = before; throw error; }
    return { offer, coach: db.users.find(u => u.id === link.coachUid) || null };
  }

  return {
    TRAINER_INVITE_CREATES, TRAINER_INVITE_TRIES, TRAINER_READS, TRAINER_WRITES, TRAINER_MANAGED_CREATES, trainerReadNoted, trainerFail,
    trainerCaller, tellClient, trainerToday, trainerCompliance, trainerDayFor, rememberZone, managedTarget, managedClientOf, trainerInviteFor,
    shownArchive, clientAvatar, telegramClientTarget, templateCaller, templatesOr503, deliverToLink, linkIdsOf, routinesOfDiary, takeOffer,
  };
}
