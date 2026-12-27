// The trainer's calendar (TG14, section 18): a time of its own for a weekday, one date moved, cancelled or added, and what
// the reminders, the compliance and the client list make of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { boundPort } from './helpers.mjs';
import { addDays, applyDates, checkDates, checkSchedule, expectedOn, reminderDecision, replan, scheduleFrom } from '../fork/trainer.js';
import { complianceOf } from '../fork/trainer-compliance.js';
import { calendarOf } from '../fork/trainer-calendar.js';

const MON = '2026-12-21', TUE = '2026-12-22', SAT = '2026-12-26', TODAY = '2026-12-27';   // a Sunday
const link = more => ({ status: 'active', schedule: { days: [1, 6], time: '18:30', remind: true, times: { 6: '12:00' } }, createdAt: '2026-11-01T10:00:00Z', ...more });

test('a weekday can have a time of its own, and only what differs is kept', () => {
  const made = checkSchedule({ days: [6, 1], time: '18:30', times: { 1: '18:30', 6: '12:00', 3: '09:00' }, remind: true });
  assert.deepEqual(made.schedule, { days: [1, 6], time: '18:30', remind: true, times: { 6: '12:00' } });
  assert.deepEqual(checkSchedule({ days: [1], time: '' }).schedule, { days: [1], time: '', remind: false });
  for (const times of [{ 8: '10:00' }, { 1: '25:00' }, { 1: 5 }, 'x', []]) {
    const r = checkSchedule({ days: [1], times });
    assert.ok(r.error || (Array.isArray(times) && !r.error), JSON.stringify(times));
  }
  assert.deepEqual(expectedOn(link(), MON), { time: '18:30' });
  assert.deepEqual(expectedOn(link(), SAT), { time: '12:00' });
  assert.equal(expectedOn(link(), TUE), null);
});

test('a week counts from the day it was first set: the days before had no plan to miss', () => {
  const week = checkSchedule({ days: [1, 6], time: '18:30' }).schedule;
  const first = scheduleFrom(week, null, SAT);
  assert.deepEqual(first, { ...week, since: SAT });
  assert.deepEqual([expectedOn({ schedule: first }, MON), expectedOn({ schedule: first }, SAT)], [null, { time: '18:30' }]);
  const c = complianceOf({ workouts: [], schedule: first, link: link({ schedule: first }), today: TODAY, tz: 'UTC' });
  assert.deepEqual([c.d7.planned, c.d30.planned, c.hasSchedule], [1, 1, true]);
  // Changed: the same day. Emptied and set again: a new one. Set before this was kept: all days, as it was.
  assert.equal(scheduleFrom(checkSchedule({ days: [2] }).schedule, first, TODAY).since, SAT);
  const empty = scheduleFrom(checkSchedule({ days: [] }).schedule, first, TODAY);
  assert.equal('since' in empty, false);
  assert.equal(scheduleFrom(week, empty, TODAY).since, TODAY);
  assert.equal('since' in scheduleFrom(week, { days: [3], time: '' }, TODAY), false);
});

test('a change for one date wins over the week, and one that says the same is not kept', () => {
  const l = link();
  assert.equal(applyDates(l, checkDates({ changes: [{ date: MON, off: true }, { date: TUE, time: '09:15' }] }, TODAY).changes, TODAY), true);
  assert.deepEqual(l.dates, { [MON]: null, [TUE]: '09:15' });
  assert.equal(expectedOn(l, MON), null);
  assert.deepEqual(expectedOn(l, TUE), { time: '09:15', once: true });
  // The usual time again, and a day off that was free anyway.
  applyDates(l, checkDates({ changes: [{ date: MON, time: '18:30' }, { date: TUE, off: true }] }, TODAY).changes, TODAY);
  assert.equal('dates' in l, false);
  // A change long gone is dropped by the next one; another time on a usual day stays.
  l.dates = { '2026-01-05': null };
  applyDates(l, checkDates({ changes: [{ date: MON, time: '20:00' }] }, TODAY).changes, TODAY);
  assert.deepEqual(l.dates, { [MON]: '20:00' });
  applyDates(l, checkDates({ changes: [{ date: MON, reset: true }] }, TODAY).changes, TODAY);
  assert.equal('dates' in l, false);
});

test('what is not a date, not a time or too far is refused', () => {
  for (const body of [null, {}, { changes: [] }, { changes: 'x' }, { changes: [null] }, { changes: Array(15).fill({ date: TODAY, off: true }) }]) assert.equal(checkDates(body, TODAY).error, 'bad-request', JSON.stringify(body));
  for (const date of ['2026-13-01', '2026-02-30', 'x', undefined, addDays(TODAY, -61), addDays(TODAY, 367)]) assert.equal(checkDates({ changes: [{ date, off: true }] }, TODAY).error, 'date-invalid', String(date));
  for (const c of [{ date: TODAY }, { date: TODAY, time: '9:00' }, { date: TODAY, time: null }]) assert.equal(checkDates({ changes: [c] }, TODAY).error, 'time-invalid', JSON.stringify(c));
});

test('the reminder goes by the date: another time, a cancelled day, an added one', () => {
  const at = (l, date, hhmm) => reminderDecision(l, { date, hhmm });
  assert.equal(at(link(), SAT, '10:59'), null);
  assert.equal(at(link(), SAT, '11:00'), 'send');
  assert.equal(at(link({ dates: { [SAT]: null } }), SAT, '11:00'), null);
  assert.equal(at(link({ dates: { [TUE]: '09:00' } }), TUE, '08:00'), 'send');
  assert.equal(at(link({ dates: { [SAT]: '20:00' } }), SAT, '11:00'), null);
  // A client with no weekdays, only single dates, is reminded of too.
  const single = { schedule: checkSchedule({ days: [], remind: true }).schedule, dates: { [TUE]: '09:00' } };
  assert.deepEqual([at(link(single), TUE, '08:00'), at(link(single), SAT, '11:00')], ['send', null]);
});

test('a reminder that went today goes again only when today itself is another one now', () => {
  const gone = more => link({ lastRemindDate: SAT, ...more });
  const dates = (l, changes) => { assert.equal(replan(l, SAT, () => applyDates(l, checkDates({ changes }, TODAY).changes, SAT)), true); return 'lastRemindDate' in l; };
  assert.equal(dates(gone(), [{ date: TUE, time: '09:00' }]), true, 'another day');
  assert.equal(dates(gone(), [{ date: SAT, time: '12:00' }]), true, 'today, but the time it had');
  assert.equal(dates(gone(), [{ date: SAT, time: '20:00' }]), false, 'today, later');
  assert.equal(dates(gone(), [{ date: SAT, off: true }]), false, 'today, cancelled');
  const week = (l, body) => { replan(l, SAT, () => { l.schedule = scheduleFrom(checkSchedule(body).schedule, l.schedule, SAT); }); return 'lastRemindDate' in l; };
  assert.equal(week(gone(), { days: [1, 2, 6], time: '18:30', times: { 6: '12:00' }, remind: true }), true, 'a Tuesday more');
  assert.equal(week(gone(), { days: [1, 6], time: '18:30', remind: true }), false, 'Saturday at the common time');
});

test('compliance: a cancelled day is not held against the client, a moved one is asked for where it went', () => {
  const of = (dates, workouts = []) => complianceOf({ workouts: workouts.map(d => ({ d })), schedule: link().schedule, link: link({ dates }), today: TODAY, tz: 'UTC' }).d7;
  assert.deepEqual([of().planned, of().done], [2, 0]);
  assert.deepEqual([of({ [MON]: null }).planned], [1]);
  const moved = of({ [MON]: null, [TUE]: '10:00' }, [TUE, SAT]);
  assert.deepEqual([moved.planned, moved.done, moved.pct], [2, 2, 100]);
  // Only single dates and no week at all is a plan too.
  const c = complianceOf({ workouts: [{ d: TUE }, { d: '2026-10-01' }], schedule: null, link: { ...link({ dates: { [TUE]: '' } }), schedule: null }, today: TODAY });
  assert.equal(c.hasSchedule, true);
  assert.deepEqual([c.d7.planned, c.d7.done], [1, 1]);
});

test('a client who came yesterday is not told they never trained: the last 30 days count also before the link', () => {
  const c = complianceOf({ workouts: [{ d: '2026-12-20' }, { d: '2026-12-01' }, { d: '2026-11-20' }], schedule: null, link: { status: 'active', createdAt: '2026-12-26T10:00:00Z' }, today: TODAY });
  assert.equal(c.trained30, 2);
  assert.equal(c.d30.workouts, 0);
});

test('the calendar names the days trained with the history opened, and the plan only of a diary the trainer keeps', () => {
  const S = { workouts: [{ d: MON }, { d: MON }, { d: '2026-01-01' }, { d: 'x' }, null], routines: [{ id: 'r1', name: 'Верх' }], week: { 1: 'r1' } };
  const mine = calendarOf({ managed: true, grants: { history: true } }, S, TODAY);
  assert.deepEqual(mine, { trained: [MON], plan: { '2026-12-28': 'Верх', '2027-01-04': 'Верх' } });
  assert.deepEqual(calendarOf({ grants: { history: true } }, S, TODAY), { trained: [MON] });
  assert.deepEqual(calendarOf({ grants: { measures: true } }, S, TODAY), {});
  // The pauses and the archive of that time come along: a day of theirs is not a missed one.
  const pauses = [{ from: '2026-10-01', to: '2026-10-05' }, { from: '2026-12-01', to: '2026-12-07', archived: true }, { from: '2026-12-26', to: null }];
  assert.deepEqual(calendarOf({ grants: { history: true }, pauses }, S, TODAY).away, [{ from: '2026-12-01', to: '2026-12-07' }, { from: '2026-12-26', to: null }]);
  assert.deepEqual(calendarOf({ managed: true, grants: { history: true } }, null, TODAY), {});
  assert.deepEqual(calendarOf({ managed: true, grants: { history: true } }, { workouts: {}, routines: 5, week: 7 }, TODAY), { trained: [], plan: {} });
});

/* --- the route --- */

const API = fileURLToPath(new URL('../', import.meta.url));
const TOKEN = '123456789:synthetic_telegram_test_token_not_a_secret';
const ORIGIN = 'https://gym.example.test';
function initData(id, name) {
  const fields = new Map([['user', JSON.stringify({ id, first_name: name })], ['query_id', 'q'], ['auth_date', String(Math.floor(Date.now() / 1000))]]);
  const check = [...fields].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  fields.set('hash', crypto.createHmac('sha256', crypto.createHmac('sha256', 'WebAppData').update(TOKEN).digest()).update(check).digest('hex'));
  return new URLSearchParams(fields).toString();
}

test('the route: only the trainer of the link, saved, and shown in the client list', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-cal-'));
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({ users: [], creds: [], subs: [], invites: [] }));
  let tail = '';
  const env = { ...process.env, PORT: '0', DATA_DIR: dir, ORIGIN, RP_ID: 'gym.example.test', TELEGRAM_BOT_TOKEN: TOKEN, INVITE_ONLY: '0', FIRST_USER_ADMIN: '0', PASSWORD_LOGIN: '0', COACH_DISABLED: '1', ADMIN_UIDS: '' };
  delete env.TELEGRAM_ALLOWED_IDS;
  const child = spawn(process.execPath, ['server.js'], { cwd: API, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  for (const s of [child.stdout, child.stderr]) s.on('data', c => { tail = (tail + c).slice(-16000); });
  t.after(async () => { if (child.exitCode === null) { const gone = once(child, 'exit'); child.kill(); await gone; } fs.rmSync(dir, { recursive: true, force: true }); });
  const port = await boundPort(child, () => tail);
  const signIn = async (id, name) => {
    const send = (cookie, route, method = 'GET', body) => fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const r = await send('', '/api/telegram/login', 'POST', { initData: initData(id, name) });
    const cookie = r.headers.getSetCookie().map(v => v.split(';')[0]).filter(v => !v.endsWith('=')).join('; ');
    return async (route, method, body) => { const a = await send(cookie, route, method, body); return { status: a.status, body: await a.json() }; };
  };
  const coach = await signIn(4_810_000_001, 'Ирина'), other = await signIn(4_810_000_002, 'Олег');
  for (const who of [coach, other]) assert.equal((await who('/api/trainer/me', 'PUT', { enabled: true, ageConfirmed: true })).status, 200);
  const { linkId } = (await coach('/api/trainer/managed', 'POST', { name: 'Вася', ageConfirmed: true })).body;
  const route = `/api/trainer/links/${linkId}/dates`, today = new Date().toISOString().slice(0, 10);

  const made = await coach(route, 'PUT', { changes: [{ date: today, time: '10:00' }, { date: addDays(today, 1), time: '' }], tz: 'UTC' });
  assert.deepEqual([made.status, made.body], [200, { dates: { [today]: '10:00', [addDays(today, 1)]: '' } }]);
  const row = (await coach('/api/trainer/clients')).body.clients[0];
  assert.deepEqual(row.dates, made.body.dates);
  assert.deepEqual([row.trained, row.plan], [[], {}]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).trainerLinks[0].dates[today], '10:00');

  assert.equal((await other(route, 'PUT', { changes: [{ date: today, off: true }] })).body.code, 'link-gone');
  assert.equal((await coach(route, 'PUT', { changes: [{ date: 'x', off: true }] })).body.code, 'date-invalid');
  assert.deepEqual((await coach('/api/trainer/clients')).body.clients[0].dates, made.body.dates);
  assert.deepEqual((await coach(route, 'PUT', { changes: [{ date: today, reset: true }, { date: addDays(today, 1), off: true }] })).body, { dates: {} });
});
