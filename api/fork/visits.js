// Lessons and attendance (TG14, docs/telegram/TRAINER_MODE.md section 19): what counts as a lesson that was, the pass that
// is spent by them, and when the bot has something to ask or to say. Pure: no files, no clock, no network.
//
// On the link:
//   visits   { 'YYYY-MM-DD': 'came' | 'auto' | 'burned' | 'missed' }   a journal, not a calculation: a changed week
//            never rewrites what was spent. came, auto and burned are spent; missed is not.
//   pass     { since, packs: [{ id, size, date }], before, ask }
//   answers  { 'YYYY-MM-DD': 'yes' | 'no' }     what the client told the bot
//   told     { 'YYYY-MM-DD': 'HH:MM' | '' | null }   the lessons the client was told about: the time said, null for «cancelled»
//   tell, quiet    the trainer wants the client asked; the client does not want to be written to
//   asked    'YYYY-MM-DD'                       the day the bot already asked the trainer about
import { addDays, expectedOn, newId, pausedOn, validDay } from './trainer.js';

export const MARK_BACK = 60;          // how far back a mark may be set
export const VISITS_SHOWN = 100;      // days of the journal an answer carries
export const VISITS_KEEP = 400;       // and how long a mark is kept
export const PACKS_MAX = 50;
export const SIZE_MAX = 100;
export const DEBT_MAX = 50;
export const NEXT_DAYS = 14;

const SPENT = new Set(['came', 'auto', 'burned']);
const MARKS = new Set(['came', 'burned', 'missed']);
/** Everything of a link that belongs to this feature; an ended link keeps none of it, an archived one the journal and the pass. */
export const VISIT_KEYS = ['pass', 'visits', 'answers', 'told', 'tell', 'quiet', 'asked'];
export const ARCHIVE_DROPS = ['answers', 'told', 'asked'];
export const dropKeys = (link, keys) => { for (const k of keys) delete link[k]; };

const isRec = x => !!x && typeof x === 'object' && !Array.isArray(x);
const minutes = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const intIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

const bought = pass => pass.packs.reduce((n, p) => n + p.size, 0);
const charged = link => Object.entries(link.visits || {}).filter(([d, m]) => d >= link.pass.since && SPENT.has(m)).length;

/** The pass as every answer of the api shows it: the current pack, what is left in all, and what waits after it. */
export function passView(link) {
  const pass = link && link.pass;
  if (!pass) return null;
  // Never below nothing: a remainder corrected upwards and then a workout deleted would leave more than was bought.
  const used = Math.max(0, pass.before + charged(link)), all = bought(pass);
  let at = 0, sum = 0;
  while (at < pass.packs.length - 1 && sum + pass.packs[at].size <= used) sum += pass.packs[at++].size;
  const size = pass.packs[at].size;
  return { size, used: Math.min(size, Math.max(0, used - sum)), left: all - used, ahead: all - sum - size, since: pass.since, ask: pass.ask };
}

/** The journal for the last `VISITS_SHOWN` days. */
export function visitsShown(link, today) {
  const from = addDays(today, -VISITS_SHOWN);
  return Object.fromEntries(Object.entries(link.visits || {}).filter(([d]) => d >= from));
}
/** `{ visits, pass }`, the answer of every write here. */
export const visitsBody = (link, today) => ({ visits: visitsShown(link, today), pass: passView(link) });

/** Old marks go (the spent ones are carried into `before`), and packs beyond the limit that are used up. */
export function prune(link, today) {
  const from = addDays(today, -VISITS_KEEP), pass = link.pass;
  for (const [d, mark] of Object.entries(link.visits || {})) {
    if (d >= from) continue;
    if (pass && d >= pass.since && SPENT.has(mark)) pass.before++;
    delete link.visits[d];
  }
  while (pass && pass.packs.length > PACKS_MAX && pass.before + charged(link) >= pass.packs[0].size) pass.before -= pass.packs.shift().size;
}

const setVisit = (link, date, mark) => { link.visits = { ...link.visits, [date]: mark }; };
const dropVisit = (link, date) => { if (link.visits) delete link.visits[date]; };

/** Marks `date` as spent because the diary has a workout, or takes that mark back. What was marked by hand wins.
 *  A client who signed in with Telegram: only with the history opened, on a day they were expected. True when changed. */
export function settleDay(link, date, trained) {
  const had = link.visits?.[date];
  if (had && had !== 'auto') return false;
  const want = !!link.pass && date >= link.pass.since && trained
    && (link.managed === true || (!!link.grants?.history && !!expectedOn(link, date) && !pausedOn(link, date)));
  if (want === (had === 'auto')) return false;
  if (want) setVisit(link, date, 'auto'); else dropVisit(link, date);
  return true;
}

/** A mark by hand; null takes it off and lets the diary speak (settleDay). */
export function setMark(link, date, mark, trained) {
  if (mark) return setVisit(link, date, mark);
  dropVisit(link, date);
  settleDay(link, date, trained);
}

/** After single dates changed: a day turned off keeps no «not held» mark (cancelled or moved), and each day is settled. */
export function datesChanged(link, changes, trained) {
  for (const { date, value } of changes) {
    const mark = link.visits?.[date];
    if (value === null && (mark === 'missed' || mark === 'burned')) dropVisit(link, date);
    settleDay(link, date, trained(date));
  }
}

/** The body of "mark a day", or an error code with its text. */
export function checkMark(body, today) {
  const date = body?.date, mark = body?.mark;
  if (!validDay(date) || date < addDays(today, -MARK_BACK) || date > today) return { error: 'date-invalid', text: 'Дата указана неверно' };
  if (mark !== null && !MARKS.has(mark)) return { error: 'mark-invalid', text: 'Отметка указана неверно' };
  return { date, mark };
}
/** Whether something can be taken from the pass on `date`. */
export const canBurn = (link, date) => !!link.pass && date >= link.pass.since;

/** The body of "change the pass" against the link as it is: the change, or { error, text, status }. */
export function checkPassOp(link, body) {
  const bad = { error: 'pass-invalid', text: 'Абонемент указан неверно', status: 400 };
  const op = body?.op;
  if (!['start', 'add', 'left', 'ask', 'stop'].includes(op)) return bad;
  if (op === 'start') {
    if (link.pass) return { error: 'pass-exists', text: 'Абонемент уже заведён', status: 409 };
    const left = body.left === undefined ? body.size : body.left;
    return intIn(body.size, 1, SIZE_MAX) && intIn(left, 0, body.size) ? { op, size: body.size, left } : bad;
  }
  if (!link.pass) return { error: 'no-pass', text: 'Абонемента нет', status: 409 };
  if (op === 'add') {
    // Past the limit only when there is a used up pack to make room with.
    const full = link.pass.packs.length >= PACKS_MAX && link.pass.before + charged(link) < link.pass.packs[0].size;
    return intIn(body.size, 1, SIZE_MAX) && !full ? { op, size: body.size } : bad;
  }
  if (op === 'left') return intIn(body.left, -DEBT_MAX, bought(link.pass)) ? { op, left: body.left } : bad;
  if (op === 'ask') return typeof body.on === 'boolean' ? { op, on: body.on } : bad;
  return { op };
}

/** Puts a checked change on the link. `trained` is whether the diary has a workout today (used by start). */
export function applyPassOp(link, made, today, trained) {
  const { op } = made;
  if (op === 'start') {
    link.pass = { since: today, packs: [{ id: newId(), size: made.size, date: today }], before: 0, ask: true };
    settleDay(link, today, trained);
    // Today's lesson is already over and nothing is spent yet: it is not of this pass, which begins tomorrow.
    if (charged(link) > made.size - made.left) { link.pass.since = addDays(today, 1); settleDay(link, today, trained); }
    link.pass.before = made.size - made.left - charged(link);
  } else if (op === 'add') link.pass.packs.push({ id: newId(), size: made.size, date: today });
  else if (op === 'left') link.pass.before = bought(link.pass) - made.left - charged(link);
  else if (op === 'ask') link.pass.ask = made.on;
  else {
    delete link.pass;
    for (const [d, mark] of Object.entries(link.visits || {})) if (mark === 'auto') delete link.visits[d];
  }
  prune(link, today);
}

/** The lesson that stands on `date`: { time }, or null when the client is not expected (cancelled, paused). */
export const lessonOn = (link, date) => (pausedOn(link, date) ? null : expectedOn(link, date));
/** Whether a lesson of today with a time of its own has already begun. */
export const passedAt = (time, date, now) => date === now.date && !!time && minutes(time) <= minutes(now.hhmm);

/** The nearest lesson ahead within two weeks: { date, time } or null. `now` = { date, hhmm } in the trainer's zone. */
export function nextLesson(link, now) {
  for (let i = 0; i <= NEXT_DAYS; i++) {
    const date = addDays(now.date, i), comes = lessonOn(link, date);
    if (comes && !passedAt(comes.time, date, now)) return { date, time: comes.time };
  }
  return null;
}

export const ASK_AFTER_MIN = 120;
export const ASK_AT = '21:00';          // on a day with no booked time
export const ASK_LATEST = '23:30';

/** Whether it is time to ask the trainer about today's lesson. The diary is the caller's to read, after this says yes. */
export function askDue(link, now) {
  if (link.status !== 'active' || !link.pass?.ask || link.asked === now.date || link.visits?.[now.date]) return null;
  const comes = lessonOn(link, now.date);
  if (!comes) return null;
  const at = comes.time ? Math.min(minutes(comes.time) + ASK_AFTER_MIN, minutes(ASK_LATEST)) : minutes(ASK_AT);
  return minutes(now.hhmm) >= at ? comes : null;
}

/** What the client is to hear now, with `told` and `answers` brought up to date. Mutates the link.
 *  `write` is whether they are to be written to at all (the trainer's switch, their own, Telegram).
 *  Returns { changed, news: [{ kind: 'tomorrow' | 'moved' | 'cancelled' | 'back', date, time, was?, first? }] }. */
export function clientNews(link, now, write) {
  const news = [];
  let changed = false;
  const drop = (key, date) => { if (isRec(link[key]) && date in link[key]) { delete link[key][date]; changed = true; } };
  for (const key of ['told', 'answers']) for (const date of Object.keys(link[key] || {})) if (date < now.date) drop(key, date);
  // Changes of what was said: by day and early evening, nobody is woken for them. But a lesson that begins before ten the
  // coming morning cannot wait for the day: by then they would be on their way.
  const day = now.hhmm >= '08:00' && now.hhmm < '22:00', morning = now.hhmm < '08:00' ? now.date : addDays(now.date, 1);
  const soon = (date, time) => !!time && date === morning && time < '10:00';
  for (const [date, was] of Object.entries(link.told || {})) {
    const time = lessonOn(link, date)?.time ?? null;
    if (time === was || !(day || soon(date, was) || soon(date, time))) continue;
    const no = link.answers?.[date] === 'no';
    drop('answers', date);
    changed = true;
    if (write) link.told[date] = time; else delete link.told[date];
    // Who said they cannot come is not told that it is cancelled: it is what they asked for.
    if (!write || passedAt(time ?? was, date, now) || (time === null && no)) continue;
    news.push(time === null ? { kind: 'cancelled', date, time: was } : was === null ? { kind: 'back', date, time } : { kind: 'moved', date, time, was });
  }
  const date = addDays(now.date, 1);
  if (write && now.hhmm >= '19:00' && now.hhmm < '22:00' && link.told?.[date] === undefined) {
    const comes = lessonOn(link, date);
    if (comes) {
      news.push({ kind: 'tomorrow', date, time: comes.time, first: !link.told });
      link.told = { ...link.told, [date]: comes.time };
      changed = true;
    }
  }
  return { changed, news };
}
