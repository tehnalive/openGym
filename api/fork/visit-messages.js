// What the bot says about lessons (TG14, section 19): the question to the trainer after a lesson, the message to the
// client the evening before and when a lesson changes, and what a press of one of their buttons does. The rules are in
// visits.js. Best effort on the way out; a press is saved before it is answered.
import crypto from 'node:crypto';
import { SHARE_APP, SHARE_BOT } from './config.js';
import { addDays, applyDates, displayName, inviteLink, isTrainer, validDay } from './trainer.js';
import { createWindow } from '../rate-limit.js';
import {
  MARK_BACK, NEXT_DAYS, askDue, canBurn, clientNews, datesChanged, lessonOn, nextLesson, passView, passedAt, prune, setMark,
} from './visits.js';

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const dayWords = iso => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const at = time => (time ? ` в ${time}` : '');
export const UNAVAILABLE = 'Это занятие уже недоступно';

/** The line about the pass under a message; '' without one. */
export function passLine(view) {
  if (!view) return '';
  if (view.left === 1) return 'Осталось последнее занятие, пора продлить абонемент.';
  if (view.left === 0) return 'Абонемент закончился, пора продлить.';
  if (view.left < 0) return `Занятий в долг: ${-view.left}. Пора продлить абонемент.`;
  return `Осталось ${view.size - view.used} из ${view.size}${view.ahead ? ` и ещё ${view.ahead}` : ''}.`;
}
const withPass = (text, link) => [text, passLine(passView(link))].filter(Boolean).join('\n');

const button = (link, date, action, text) => ({ text, callback_data: `v:${link.id}:${date.replaceAll('-', '')}:${action}` });
const askKeys = (link, date) => [[button(link, date, 'y', 'Было'), button(link, date, 'n', 'Не было')]];
const fixKeys = (link, date) => [[button(link, date, 'e', 'Исправить')]];
const comeKeys = (link, date) => [[button(link, date, 'c', 'Приду'), button(link, date, 'd', 'Не смогу')]];

/** The bot's signature of a press: only the holder of the bot token can say who pressed what. */
export function signCallback(token, at_, from, data) {
  const key = crypto.createHmac('sha256', 'zhimolost-bot-callback').update(token).digest();
  return crypto.createHmac('sha256', key).update(`${at_}.${from}.${data}`).digest('hex');
}
export const CALLBACK_WINDOW_MS = 60000;
/** Whether the body of POST /api/telegram/callback is one the bot signed just now. */
export function signedCallback(token, body, now = Date.now()) {
  const { at: when, from, data, sig } = body || {};
  if (!token || !Number.isSafeInteger(when) || Math.abs(now - when) > CALLBACK_WINDOW_MS) return false;
  if (typeof from !== 'string' || !/^[1-9]\d{0,19}$/.test(from) || typeof data !== 'string' || Buffer.byteLength(data) > 64) return false;
  if (typeof sig !== 'string' || !/^[0-9a-f]{64}$/.test(sig)) return false;
  return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(signCallback(token, when, from, data), 'hex'));
}

export function visitMessages({ db, saveDb, userNow, readStateCached, sendTelegramNotification }) {
  const send = (telegramId, text, keyboard) => void sendTelegramNotification(telegramId, text, keyboard && { inline_keyboard: keyboard });
  const userOf = id => db.users.find(u => u.id === id);
  const trainedOn = (uid, date) => {
    const list = readStateCached(uid)?.workouts;
    return Array.isArray(list) && list.some(w => w?.d === date);
  };
  const nowOf = coach => (coach?.trainer?.tz ? userNow(coach.trainer.tz) : null) || userNow('UTC');

  // A change of one link, saved, or taken back whole when the save fails.
  function change(link, fn) {
    const before = JSON.stringify(link);
    try { fn(); saveDb(); } catch (error) {
      for (const k of Object.keys(link)) delete link[k];
      Object.assign(link, JSON.parse(before));
      throw error;
    }
  }

  // The pass ran down by a workout in the diary, where no message with a button says so: the trainer is told, once for
  // «one left» and once for «over», also when the workout is deleted and recorded again.
  const saidLeft = new Map();   // link id -> the remainder last spoken of, and of which packs and correction
  function tellRunOut(link, before) {
    const view = passView(link), coach = userOf(link.coachUid), client = userOf(link.clientUid);
    if (!view || !before || !view.ask || view.left >= before.left || view.left < 0 || view.left > 1) return;
    const what = [view.left, link.pass.packs.at(-1).id, link.pass.before].join();
    if (saidLeft.get(link.id) === what || !coach || coach.disabled || !coach.telegramId || !client) return;
    saidLeft.set(link.id, what);
    send(coach.telegramId, `${displayName(client)}: ${view.left ? 'осталось последнее занятие, пора продлить абонемент.' : 'абонемент закончился, пора продлить.'}`);
  }

  // The two steps of the check. Each puts what it says on the link and returns { undo, say: [send's arguments] }, or
  // nothing: the check saves once for all links and only then sends.
  const recorded = new Map();   // link id -> the day its diary was seen to have a workout: not opened again every minute
  function askTrainer(link) {
    if (!link.pass?.ask) return;
    const coach = userOf(link.coachUid);
    if (!coach || coach.disabled || !coach.telegramId || !isTrainer(coach) || !coach.trainer.tz) return;
    const now = userNow(coach.trainer.tz);
    const comes = now && askDue(link, now);
    if (!comes || recorded.get(link.id) === now.date) return;
    const client = userOf(link.clientUid);
    if (!client || client.disabled) return;
    // A diary closed to the trainer is not looked into: not asking would tell them there was a workout.
    if ((link.managed || link.grants?.history) && trainedOn(client.id, now.date)) { recorded.set(link.id, now.date); return; }
    const say = [[coach.telegramId, `${displayName(client)}, сегодня${at(comes.time)}. Занятие было?`, askKeys(link, now.date)]], was = link.asked;
    link.asked = now.date;
    return { say, undo: () => { if (was === undefined) delete link.asked; else link.asked = was; } };
  }

  function tellClientNews(link) {
    if (!link.told && !link.answers && !link.tell) return;
    const coach = userOf(link.coachUid);
    if (!coach || coach.disabled || !isTrainer(coach) || !coach.trainer.tz) return;
    const now = userNow(coach.trainer.tz);
    if (!now) return;
    const client = userOf(link.clientUid);
    const write = !!link.tell && !link.quiet && !link.managed && !!client && !client.disabled && !!client.telegramId;
    const draft = structuredClone({ told: link.told, answers: link.answers });
    const { changed, news } = clientNews(link, now, write);
    if (!changed) return;
    const say = news.map(n => {
      const day = dayWords(n.date);
      if (n.kind === 'tomorrow') {
        const hint = n.first ? '\nВыключить напоминания: Настройки → Мой тренер.' : '';
        return [client.telegramId, `Завтра${at(n.time)} занятие. Тренер: ${displayName(coach)}. Придёте?${hint}`, comeKeys(link, n.date)];
      }
      if (n.kind === 'back') return [client.telegramId, `Занятие ${day}${at(n.time)} всё-таки состоится. Придёте?`, comeKeys(link, n.date)];
      if (n.kind === 'moved') {
        const to = n.time ? `в ${n.time}` : 'без точного времени';
        return [client.telegramId, `Занятие ${day} теперь ${to}${n.was ? `, а не в ${n.was}` : ''}. Придёте?`, comeKeys(link, n.date)];
      }
      const next = nextLesson(link, now);
      return [client.telegramId, `Занятие ${day}${at(n.time)} отменено.${next ? `\nСледующее: ${dayWords(next.date)}${at(next.time)}.` : ''}`];
    });
    return { say, undo: () => { for (const k of ['told', 'answers']) if (draft[k] === undefined) delete link[k]; else link[k] = draft[k]; } };
  }

  // Once a minute. One link that fails does not stop the others, and everything is saved before anything is sent: a save
  // that fails says nothing now and all of it at the next minute, never the same thing twice.
  function tick() {
    const due = [];
    for (const link of db.trainerLinks || []) {
      if (link.status !== 'active') continue;
      for (const step of [askTrainer, tellClientNews]) {
        try { const made = step(link); if (made) due.push(made); } catch { console.error('trainer lesson message was skipped'); }
      }
    }
    if (!due.length) return;
    try { saveDb(); } catch {
      for (const { undo } of due) undo();
      console.error('trainer lesson messages were not saved');
      return;
    }
    for (const { say } of due) for (const args of say) send(...args);
  }

  // The trainer's buttons. null: not something that can be done any more.
  function trainerPress(link, coach, client, date, action) {
    const now = nowOf(coach), name = displayName(client), head = `${name}, ${dayWords(date)}`;
    if (action === 'x') {
      if (date < now.date || !lessonOn(link, date)) return null;
      let full = false;
      change(link, () => {
        const changes = [{ date, value: null }];
        if (!applyDates(link, changes, now.date)) { full = true; return; }   // nothing is changed then
        datesChanged(link, changes, d => trainedOn(client.id, d));   // the client hears of it from the check (clientNews)
      });
      return full ? { toast: 'Слишком много разовых изменений' } : { text: `${head}: занятие отменено.`, keyboard: [], toast: 'Занятие отменено', did: 'cancel' };
    }
    if (date < addDays(now.date, -MARK_BACK) || date > now.date) return null;
    if (link.dates?.[date] === null && !link.visits?.[date]) return null;   // cancelled since the question
    if (action === 'e') return { text: `${head}. Занятие было?`, keyboard: askKeys(link, date) };
    const burnable = canBurn(link, date);
    if (action === 'n' && burnable) {
      return { text: `${head}: занятия не было. Списать его с абонемента?`, keyboard: [[button(link, date, 'b', 'Списать'), button(link, date, 'k', 'Не списывать')]] };
    }
    if (action === 'b' && !burnable) return null;
    const mark = action === 'y' ? 'came' : action === 'b' ? 'burned' : 'missed';
    change(link, () => { setMark(link, date, mark, false); prune(link, now.date); });
    const said = mark === 'came' ? 'занятие было.' : mark === 'burned' ? 'занятия не было, списано.' : burnable ? 'занятия не было, не списано.' : 'занятия не было.';
    const toast = mark === 'burned' ? 'Списано' : mark === 'missed' && burnable ? 'Не списано' : 'Отмечено';
    return { text: withPass(`${head}: ${said}`, link), keyboard: fixKeys(link, date), toast, did: mark };
  }

  // The client's buttons.
  function clientPress(link, coach, client, date, action) {
    const now = nowOf(coach), comes = lessonOn(link, date);
    if (date < now.date || date > addDays(now.date, NEXT_DAYS) || !comes || passedAt(comes.time, date, now)) return null;
    const answer = action === 'c' ? 'yes' : 'no', was = link.answers?.[date];
    // What they answered to is what they now know: no «moved» message for it later.
    change(link, () => { link.answers = { ...link.answers, [date]: answer }; link.told = { ...link.told, [date]: comes.time }; });
    const when = `${dayWords(date)}${at(comes.time)}`, name = displayName(client);
    if (coach.telegramId && was !== answer) {
      if (answer === 'no') {
        send(coach.telegramId, `${name} не сможет прийти ${when}.`, [[button(link, date, 'x', 'Отменить занятие')],
          [{ text: 'Открыть расписание', url: inviteLink('d_' + date.replaceAll('-', ''), SHARE_BOT, SHARE_APP) }]]);
      } else if (was === 'no') send(coach.telegramId, `${name} всё-таки придёт ${when}.`);
    }
    return {
      text: `Занятие ${when}. Ваш ответ: ${answer === 'yes' ? 'приду.' : 'не смогу. Тренер предупреждён.'}`,
      keyboard: [[answer === 'yes' ? button(link, date, 'd', 'Не смогу') : button(link, date, 'c', 'Всё-таки приду')]],
      toast: 'Ответ передан тренеру',
    };
  }

  // Each change of mind is a message to the trainer, so there is an end to them.
  const PRESSES = createWindow({ max: 30, windowMs: 600000 });
  setInterval(() => PRESSES.sweep(), 600000).unref();

  // A press of a button by the Telegram account `from`: { text?, keyboard?, toast? }, and who did what for the audit.
  function press(from, data) {
    const found = /^v:([A-Za-z0-9_-]{8,32}):(\d{4})(\d{2})(\d{2}):([ynbkecdx])$/.exec(data);
    const users = db.users.filter(u => u.telegramId != null && String(u.telegramId) === from);
    const user = users.length === 1 && !users[0].disabled ? users[0] : null;
    if (user && PRESSES.take(user.id)) return { toast: 'Слишком много нажатий, попробуйте позже' };
    const date = found ? `${found[2]}-${found[3]}-${found[4]}` : '';
    const action = found?.[5];
    const link = found && db.trainerLinks.find(l => l.id === found[1] && l.status === 'active');
    let out = null;
    if (user && link && validDay(date)) {
      const coach = userOf(link.coachUid), client = userOf(link.clientUid);
      const theirs = action === 'c' || action === 'd';
      if (coach && !coach.disabled && isTrainer(coach) && client && !client.disabled
        && (theirs ? client === user && !link.managed : coach === user)) {
        out = theirs ? clientPress(link, coach, client, date, action) : trainerPress(link, coach, client, date, action);
      }
      if (out) { out.user = user; out.target = theirs ? coach : client; }
    }
    return out || { toast: UNAVAILABLE };
  }

  return { tick, press, tellRunOut };
}
