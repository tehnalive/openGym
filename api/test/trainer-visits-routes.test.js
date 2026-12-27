// Lessons and attendance (TG14, section 19) through the running server: the three routes, what the lists say, the buttons
// the bot passes on; and, with a clock of the test's own, the messages of the once-a-minute check.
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
import { addDays } from '../fork/trainer.js';
import { signCallback, visitMessages } from '../fork/visit-messages.js';

const API = fileURLToPath(new URL('../', import.meta.url));
const TOKEN = '123456789:synthetic_telegram_test_token_not_a_secret';
const ORIGIN = 'https://gym.example.test';
const TODAY = new Date().toISOString().slice(0, 10);

function initData(id, name) {
  const fields = new Map([['user', JSON.stringify({ id, first_name: name })], ['query_id', 'q'], ['auth_date', String(Math.floor(Date.now() / 1000))]]);
  const check = [...fields].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  fields.set('hash', crypto.createHmac('sha256', crypto.createHmac('sha256', 'WebAppData').update(TOKEN).digest()).update(check).digest('hex'));
  return new URLSearchParams(fields).toString();
}

async function server(t, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-visits-'));
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({ users: [], creds: [], subs: [], invites: [] }));
  const log = path.join(dir, 'telegram.log');
  let tail = '';
  const env = { ...process.env, PORT: '0', DATA_DIR: dir, ORIGIN, RP_ID: 'gym.example.test', TELEGRAM_BOT_TOKEN: TOKEN, INVITE_ONLY: '0', FIRST_USER_ADMIN: '0',
    PASSWORD_LOGIN: '0', COACH_DISABLED: '1', ADMIN_UIDS: '', TG_STUB_LOG: log, TELEGRAM_CARDS: '0', ...more };
  delete env.TELEGRAM_ALLOWED_IDS;
  const child = spawn(process.execPath, ['--import', './test/telegram-fetch-stub.mjs', 'server.js'], { cwd: API, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  for (const s of [child.stdout, child.stderr]) s.on('data', c => { tail = (tail + c).slice(-16000); });
  t.after(async () => { if (child.exitCode === null) { const gone = once(child, 'exit'); child.kill(); await gone; } fs.rmSync(dir, { recursive: true, force: true }); });
  const port = await boundPort(child, () => tail);
  const url = route => `http://127.0.0.1:${port}${route}`;
  const signIn = async (id, name) => {
    const send = (cookie, route, method = 'GET', body) => fetch(url(route), { method, headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const r = await send('', '/api/telegram/login', 'POST', { initData: initData(id, name) });
    const cookie = r.headers.getSetCookie().map(v => v.split(';')[0]).filter(v => !v.endsWith('=')).join('; ');
    const who = async (route, method, body) => { const a = await send(cookie, route, method, body); return { status: a.status, body: await a.json() }; };
    who.tg = String(id);
    return who;
  };
  // The bot's request: no cookie and no Origin, only its signature.
  const post = async body => { const r = await fetch(url('/api/telegram/callback'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  let tick = 0;
  const signed = (from, data, at = Date.now() - (tick++ % 50)) => ({ at, from, data, sig: signCallback(TOKEN, at, from, data) });
  return {
    dir, signIn, post, signed,
    press: (who, linkId, date, action) => post(signed(who.tg, `v:${linkId}:${date.replaceAll('-', '')}:${action}`)),
    db: () => JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')),
    link: id => JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).trainerLinks.find(l => l.id === id),
    sent: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : []),
  };
}

async function world(t, env) {
  const app = await server(t, env);
  const coach = await app.signIn(4_820_000_001, 'Данияр'), other = await app.signIn(4_820_000_002, 'Ирина');
  const client = await app.signIn(4_820_000_003, 'Олег'), stranger = await app.signIn(4_820_000_004, 'Аня');
  for (const who of [coach, other]) assert.equal((await who('/api/trainer/me', 'PUT', { enabled: true, ageConfirmed: true })).status, 200);
  const invite = (await coach('/api/trainer/invites', 'POST', {})).body.link;
  const accepted = await client('/api/trainer/invites/accept', 'POST', { token: new URL(invite).searchParams.get('startapp'), ageConfirmed: true, grants: { history: true } });
  const linkId = accepted.body.linkId;
  const managed = (await coach('/api/trainer/managed', 'POST', { name: 'Вася', ageConfirmed: true })).body.linkId;
  const every = { days: [1, 2, 3, 4, 5, 6, 7], time: '23:59', tz: 'UTC' };
  for (const id of [linkId, managed]) assert.equal((await coach(`/api/trainer/links/${id}/schedule`, 'PUT', every)).status, 200);
  const route = (id, tail) => `/api/trainer/links/${id}/${tail}`;
  const row = async id => (await coach('/api/trainer/clients')).body.clients.find(c => c.linkId === id);
  return { app, coach, other, client, stranger, linkId, managed, route, row };
}
// The diary of either kind of client gains or loses today's workout.
const diary = (w, kind) => async days => {
  const [who, path_] = kind === 'own' ? [w.client, '/api/data'] : [w.coach, `/api/trainer/managed/${w.managed}/data`];
  const cur = (await who(path_)).body;
  const workouts = days.map(d => ({ id: 'w' + d, d, name: 'A', entries: [] }));
  const put = await who(path_, 'PUT', { state: { ...(cur.state || {}), workouts, _ts: Date.now() }, baseRev: cur.rev ?? cur.state?._rev ?? 0 });
  assert.equal(put.status, 200, JSON.stringify(put.body));
};

test('the pass, the marks and the diary, for both kinds of client', async t => {
  const w = await world(t);
  const { coach, linkId, managed, route, row } = w;
  assert.deepEqual([(await row(linkId)).pass, (await row(linkId)).visits, (await row(linkId)).answers, (await row(linkId)).tell, (await row(linkId)).quiet], [null, {}, {}, false, false]);
  assert.equal((await coach(route(linkId, 'visits'), 'PUT', { date: TODAY, mark: 'burned' })).body.code, 'no-pass');
  for (const [id, kind] of [[linkId, 'own'], [managed, 'managed']]) {
    const write = diary(w, kind);
    await write([TODAY]);
    const started = await coach(route(id, 'pass'), 'PUT', { op: 'start', size: 10, left: 6, tz: 'UTC' });
    assert.deepEqual([started.status, started.body.pass.left, started.body.visits], [200, 6, { [TODAY]: 'auto' }], kind);
    await write([]);
    assert.deepEqual([(await row(id)).visits, (await row(id)).pass.left], [{}, 7], kind);
    await write([TODAY]);
    assert.deepEqual([(await row(id)).visits, (await row(id)).pass.left], [{ [TODAY]: 'auto' }, 6], kind);
    const missed = await coach(route(id, 'visits'), 'PUT', { date: TODAY, mark: 'missed' });
    assert.deepEqual([missed.body.visits[TODAY], missed.body.pass.left], ['missed', 7]);
    await write([]); await write([TODAY]);
    assert.equal((await row(id)).visits[TODAY], 'missed', 'the mark by hand wins');
    const off = await coach(route(id, 'visits'), 'PUT', { date: TODAY, mark: null });
    assert.equal(off.body.visits[TODAY], 'auto');
  }
  assert.equal((await coach(route(linkId, 'visits'), 'PUT', { date: 'x', mark: 'came' })).body.code, 'date-invalid');
  assert.equal((await coach(route(linkId, 'visits'), 'PUT', { date: TODAY, mark: 'auto' })).body.code, 'mark-invalid');
  assert.equal((await coach(route(linkId, 'pass'), 'PUT', { op: 'start', size: 5 })).body.code, 'pass-exists');
  assert.equal((await coach(route(linkId, 'pass'), 'PUT', { op: 'add', size: 0 })).body.code, 'pass-invalid');

  const saved = (await coach(`/api/trainer/managed/${managed}/export`)).body.lessons;
  assert.deepEqual([saved.pass.left, saved.visits], [6, { [TODAY]: 'auto' }]);

  // Today's lesson moved: what was taken for it comes back.
  await coach(route(managed, 'pass'), 'PUT', { op: 'stop' });
  assert.equal((await row(managed)).pass, null);
  await coach(route(linkId, 'pass'), 'PUT', { op: 'left', left: 6 });
  assert.equal((await coach(route(linkId, 'pass'), 'PUT', { op: 'ask', on: false })).body.pass.ask, false);
  const marked = await coach(route(linkId, 'visits'), 'PUT', { date: TODAY, mark: 'burned' });
  const left = marked.body.pass.left;
  const moved = await coach(route(linkId, 'dates'), 'PUT', { changes: [{ date: TODAY, off: true }, { date: addDays(TODAY, 1), time: '10:00' }], tz: 'UTC' });
  assert.equal(moved.body.visits[TODAY], undefined, 'today is off: the mark goes, and nobody is expected, so no auto');
  assert.equal(moved.body.pass.left, left + 1);
  // «Held» is a training day for the plan, with no record of it.
  await coach(route(managed, 'visits'), 'PUT', { date: TODAY, mark: 'came' });
  assert.equal((await row(managed)).compliance.lastWorkout, TODAY);

  const me = (await w.client('/api/trainer/me')).body.asClient;
  assert.deepEqual([me.pass, me.next, me.tell, me.quiet], [{ size: 10, used: 10 - moved.body.pass.left, left: moved.body.pass.left, ahead: 0 }, { date: addDays(TODAY, 1), time: '10:00' }, false, false]);
  const audit = fs.readFileSync(path.join(w.app.dir, 'audit.log'), 'utf8');
  for (const ev of ['trainer.visit', 'trainer.pass']) assert.ok(audit.includes(ev), ev);
});

test('only the two sides of a link, on every route and every button', async t => {
  const w = await world(t);
  const { app, coach, other, client, stranger, linkId, managed, route } = w;
  await coach(route(linkId, 'pass'), 'PUT', { op: 'start', size: 5 });
  const before = app.link(linkId);
  for (const who of [other, client, stranger]) {
    for (const [tail, body] of [['visits', { date: TODAY, mark: 'came' }], ['pass', { op: 'stop' }]]) {
      assert.ok([403, 404].includes((await who(route(linkId, tail), 'PUT', body)).status), tail);
    }
  }
  for (const who of [other, stranger]) assert.equal((await who(route(linkId, 'reminders'), 'PUT', { on: true })).body.code, 'link-gone');
  for (const who of [other, client, stranger]) {
    for (const a of ['y', 'n', 'b', 'k', 'e', 'x']) assert.deepEqual((await app.press(who, linkId, TODAY, a)).body, { toast: 'Это занятие уже недоступно' }, a);
  }
  for (const who of [coach, other, stranger]) {
    for (const a of ['c', 'd']) assert.deepEqual((await app.press(who, linkId, TODAY, a)).body, { toast: 'Это занятие уже недоступно' }, a);
  }
  assert.deepEqual(app.link(linkId), before);

  assert.deepEqual((await coach(route(linkId, 'reminders'), 'PUT', { on: true })).body, { tell: true, quiet: false });
  assert.deepEqual((await client(route(linkId, 'reminders'), 'PUT', { on: false })).body, { tell: true, quiet: true });
  assert.equal((await client(route(linkId, 'reminders'), 'PUT', { on: 'no' })).body.code, 'bad-request');
  assert.equal((await coach(route(managed, 'reminders'), 'PUT', { on: true })).body.code, 'managed-link');
});

test('the signature: wrong, old and repeated ones are refused', async t => {
  const w = await world(t);
  const { app, coach, linkId } = w;
  const data = `v:${linkId}:${TODAY.replaceAll('-', '')}:y`;
  const good = app.signed(coach.tg, data);
  for (const body of [{}, { ...good, sig: '0'.repeat(64) }, { ...good, sig: 'x' }, { ...good, from: '1' }, { ...good, data: data.slice(0, -1) + 'k' },
    app.signed(coach.tg, data, Date.now() - 61_000), app.signed(coach.tg, data, Date.now() + 61_000)]) {
    const r = await app.post(body);
    assert.deepEqual([r.status, r.body.code], [403, 'bad-signature'], JSON.stringify(body));
  }
  assert.equal(app.link(linkId).visits, undefined);
  assert.equal((await app.post(good)).status, 200);
  assert.equal((await app.post(good)).status, 403);
});

test('the buttons of both sides', async t => {
  const w = await world(t);
  const { app, coach, client, linkId, route } = w;
  const press = (who, a, date = TODAY) => app.press(who, linkId, date, a).then(r => r.body);
  // Without a pass: held or not, nothing to take.
  assert.match((await press(coach, 'n')).text, /: занятия не было\.$/);
  assert.equal(app.link(linkId).visits[TODAY], 'missed');
  assert.deepEqual(await press(coach, 'b'), { toast: 'Это занятие уже недоступно' });
  await coach(route(linkId, 'pass'), 'PUT', { op: 'start', size: 2, left: 2, tz: 'UTC' });

  const came = await press(coach, 'y');
  assert.match(came.text, /^Олег, \d+ \S+: занятие было\.\nОсталось последнее занятие, пора продлить абонемент\.$/);
  assert.equal(came.toast, 'Отмечено');
  assert.equal(came.keyboard[0][0].callback_data, `v:${linkId}:${TODAY.replaceAll('-', '')}:e`);
  const again = await press(coach, 'e');
  assert.deepEqual(again.keyboard[0].map(b => b.text), ['Было', 'Не было']);
  assert.equal(app.link(linkId).visits[TODAY], 'came', 'asking again changes nothing');
  assert.deepEqual((await press(coach, 'n')).keyboard[0].map(b => b.text), ['Списать', 'Не списывать']);
  assert.match((await press(coach, 'b')).text, /занятия не было, списано\./);
  assert.match((await press(coach, 'k')).text, /занятия не было, не списано\.\nОсталось 2 из 2\.$/);
  assert.equal(app.link(linkId).visits[TODAY], 'missed');
  assert.deepEqual(await press(coach, 'y', addDays(TODAY, 1)), { toast: 'Это занятие уже недоступно' });
  assert.deepEqual(await press(coach, 'y', addDays(TODAY, -61)), { toast: 'Это занятие уже недоступно' });

  const day = addDays(TODAY, 2), toCoach = () => app.sent().filter(m => String(m.chat_id) === coach.tg);
  const count = toCoach().length;
  const no = await press(client, 'd', day);
  assert.match(no.text, /Ваш ответ: не смогу\. Тренер предупреждён\.$/);
  await press(client, 'd', day);
  assert.equal(toCoach().length, count + 1, 'the trainer hears it once');
  const msg = toCoach().at(-1);
  assert.match(msg.text, /^Олег не сможет прийти \d+ \S+ в 23:59\.$/);
  assert.equal(msg.reply_markup.inline_keyboard[0][0].callback_data, `v:${linkId}:${day.replaceAll('-', '')}:x`);
  assert.match(msg.reply_markup.inline_keyboard[1][0].url, new RegExp(`startapp=d_${day.replaceAll('-', '')}$`));
  assert.equal((await press(client, 'c', day)).toast, 'Ответ передан тренеру');
  assert.match(toCoach().at(-1).text, /^Олег всё-таки придёт /);
  assert.equal(app.link(linkId).answers[day], 'yes');
  for (const far of [addDays(TODAY, -1), addDays(TODAY, 16), '9999-12-30']) assert.deepEqual(await press(client, 'c', far), { toast: 'Это занятие уже недоступно' }, far);

  // Cancelled from the first message after they changed their mind: what they were told and said stays for the check.
  assert.match((await press(coach, 'x', day)).text, /: занятие отменено\.$/);
  const l = app.link(linkId);
  assert.deepEqual([l.dates[day], l.told[day], l.answers[day]], [null, '23:59', 'yes']);
  for (const [who, a] of [[coach, 'x'], [client, 'c']]) assert.deepEqual(await press(who, a, day), { toast: 'Это занятие уже недоступно' });

  // The question of a day cancelled since takes no answer and no lesson.
  await coach(route(linkId, 'dates'), 'PUT', { changes: [{ date: TODAY, off: true }], tz: 'UTC' });
  for (const a of ['y', 'n', 'b', 'k', 'e']) assert.deepEqual(await press(coach, a), { toast: 'Это занятие уже недоступно' }, a);
  assert.equal(app.link(linkId).visits[TODAY], undefined);
});

test('a failed save changes nothing; an ended link keeps nothing; an archived one keeps the journal and the pass', async t => {
  const w = await world(t);
  const { app, coach, client, linkId, managed, route } = w;
  for (const id of [linkId, managed]) await coach(route(id, 'pass'), 'PUT', { op: 'start', size: 5 });
  await coach(route(linkId, 'reminders'), 'PUT', { on: true });
  await app.press(client, linkId, addDays(TODAY, 1), 'd');
  await coach(route(linkId, 'visits'), 'PUT', { date: TODAY, mark: 'came' });
  const before = app.link(linkId);

  fs.mkdirSync(path.join(app.dir, 'db.json.tmp'));
  for (const [who, tail, body] of [[coach, 'visits', { date: TODAY, mark: 'missed' }], [coach, 'pass', { op: 'stop' }], [client, 'reminders', { on: false }],
    [coach, 'dates', { changes: [{ date: TODAY, off: true }] }]]) assert.equal((await who(route(linkId, tail), 'PUT', body)).status, 500, tail);
  assert.equal((await app.press(coach, linkId, TODAY, 'k')).status, 500);
  assert.equal((await coach(`/api/trainer/links/${linkId}`, 'DELETE')).status, 500);
  fs.rmdirSync(path.join(app.dir, 'db.json.tmp'));
  // The next write that goes through saves what is in memory: it must be what was there before.
  await coach(route(linkId, 'pass'), 'PUT', { op: 'ask', on: true });
  assert.deepEqual(app.link(linkId), before);

  await coach(route(managed, 'visits'), 'PUT', { date: TODAY, mark: 'came' });
  assert.equal((await coach(route(managed, 'archive'), 'POST', {})).status, 200);
  assert.equal((await coach(route(linkId, 'archive'), 'POST', {})).status, 200);
  const kept = app.link(linkId);
  assert.ok(kept.pass && kept.visits && kept.tell);
  assert.deepEqual([kept.answers, kept.told, kept.asked], [undefined, undefined, undefined]);
  assert.ok(app.link(managed).pass);
  assert.deepEqual((await app.press(coach, linkId, TODAY, 'y')).body, { toast: 'Это занятие уже недоступно' });
  assert.equal((await coach(route(linkId, 'restore'), 'POST', {})).status, 200);
  assert.equal((await coach(`/api/trainer/links/${linkId}`, 'DELETE')).status, 200);
  const ended = app.link(linkId);
  for (const k of ['pass', 'visits', 'answers', 'told', 'tell', 'quiet', 'asked']) assert.equal(ended[k], undefined, k);
});

test('the running server: asks by itself, says that one is left, keeps what a client deletes from an earlier day', async t => {
  const w = await world(t, { TELEGRAM_WEEKLY_TICK_MS: '1000' });
  const { app, coach, linkId, managed, route } = w;
  // A zone where it is noon now, so that the lesson at nine is over whenever this runs.
  const ahead = 12 - new Date().getUTCHours(), tz = `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;
  await coach(route(managed, 'schedule'), 'PUT', { days: [1, 2, 3, 4, 5, 6, 7], time: '09:00', tz });
  await coach(route(managed, 'pass'), 'PUT', { op: 'start', size: 5, tz });
  const said = async text => { for (let i = 0; i < 60; i++) { if (app.sent().some(m => text.test(m.text))) return true; await new Promise(r => setTimeout(r, 100)); } return false; };
  assert.ok(await said(/^Вася, сегодня в 09:00\. Занятие было\?$/), 'the check runs by itself');

  // The pass begins on the last day of the earliest zone; in the latest one that day is over.
  for (const [id, kind, kept] of [[linkId, 'own', 'auto'], [managed, 'managed', undefined]]) {
    await coach(route(id, 'pass'), 'PUT', { op: 'stop' });
    const { since } = (await coach(route(id, 'pass'), 'PUT', { op: 'start', size: 2, tz: 'Etc/GMT+12' })).body.pass;
    await diary(w, kind)([since]);
    assert.equal(app.link(id).visits[since], 'auto', kind);
    await coach(route(id, 'pass'), 'PUT', { op: 'ask', on: true, tz: 'Pacific/Kiritimati' });
    await diary(w, kind)([]);
    assert.equal(app.link(id).visits[since], kept, kind);
  }
  // Nor by recording it again when that day is not expected any more.
  const { since } = app.link(linkId).pass, weekday = new Date(since + 'T12:00:00Z').getUTCDay() || 7;
  await coach(route(linkId, 'schedule'), 'PUT', { days: [weekday % 7 + 1], time: '09:00', tz: 'Pacific/Kiritimati' });
  await diary(w, 'own')([since]);
  assert.equal(app.link(linkId).visits[since], 'auto');
  assert.ok(await said(/^Олег: осталось последнее занятие, пора продлить абонемент\.$/));
});

test('switching the role off takes it from the archived links', async t => {
  const w = await world(t);
  const { app, coach, linkId, managed, route } = w;
  await coach(route(linkId, 'pass'), 'PUT', { op: 'start', size: 5 });
  await coach(route(linkId, 'archive'), 'POST', {});
  assert.equal((await coach(`/api/trainer/managed/${managed}`, 'DELETE', { confirm: true })).status, 200);
  assert.equal((await coach('/api/trainer/me', 'PUT', { enabled: false })).status, 200);
  assert.equal(app.link(linkId).pass, undefined);
});

/* --- the once-a-minute check and the diary's news, with a clock of the test's own --- */

function bench(more) {
  const now = { date: '2026-12-28', hhmm: '20:30' };   // a Monday
  const coach = { id: 'coach', name: 'Данияр', telegramId: '1', trainer: { enabled: true, tz: 'UTC' } };
  const client = { id: 'client', name: 'Олег', telegramId: '2' };
  const link = { id: 'link12345678', status: 'active', coachUid: 'coach', clientUid: 'client', grants: { history: true }, schedule: { days: [1, 2], time: '18:30' },
    pass: { since: '2026-12-01', packs: [{ id: 'p', size: 2, date: '2026-12-01' }], before: 0, ask: true }, ...more };
  const sent = [], saved = { fail: false };
  const diaries = {};
  const visits = visitMessages({ db: { users: [coach, client], trainerLinks: [{ status: 'active', get pass() { throw new Error('broken'); } }, link] },
    saveDb: () => { if (saved.fail) throw new Error('disk'); }, userNow: () => ({ ...now }), readStateCached: uid => diaries[uid] || null,
    sendTelegramNotification: async (to, text, markup) => { sent.push({ to, text, keys: markup?.inline_keyboard[0].map(b => b.text) }); } });
  return { now, coach, client, link, sent, saved, diaries, visits };
}

test('the question goes once, after the lesson, and not over a mark, a pause or a workout', t => {
  t.mock.method(console, 'error', () => {});   // the broken link beside this one
  const b = bench();
  b.now.hhmm = '20:29'; b.visits.tick(); assert.equal(b.sent.length, 0);
  b.now.hhmm = '20:30'; b.visits.tick(); b.visits.tick();
  assert.deepEqual(b.sent, [{ to: '1', text: 'Олег, сегодня в 18:30. Занятие было?', keys: ['Было', 'Не было'] }]);
  assert.equal(b.link.asked, b.now.date);
  for (const more of [{ visits: { '2026-12-28': 'came' } }, { pauses: [{ from: '2026-12-28', to: null }] }, { pass: undefined }]) {
    const c = bench(more); c.visits.tick(); assert.equal(c.sent.length, 0, JSON.stringify(more));
  }
  const d = bench(); d.diaries.client = { workouts: [{ d: d.now.date }] }; d.visits.tick();
  assert.equal(d.sent.length, 0);
  const closed = bench({ grants: { history: false } }); closed.diaries.client = d.diaries.client; closed.visits.tick();
  assert.equal(closed.sent.length, 1, 'a closed diary is not looked into');
  const off = bench(); off.coach.disabled = true; off.visits.tick(); assert.equal(off.sent.length, 0);
});

test('one message to the client a lesson, then the move and the cancelling; quiet; a failed save sends nothing', t => {
  t.mock.method(console, 'error', () => {});
  const b = bench({ pass: undefined, tell: true });
  b.now.hhmm = '19:00';
  b.saved.fail = true; b.visits.tick();
  assert.deepEqual([b.sent.length, b.link.told], [0, undefined]);
  b.saved.fail = false; b.visits.tick(); b.visits.tick();
  assert.deepEqual(b.sent, [{ to: '2', text: 'Завтра в 18:30 занятие. Тренер: Данияр. Придёте?\nВыключить напоминания: Настройки → Мой тренер.', keys: ['Приду', 'Не смогу'] }]);
  b.link.dates = { '2026-12-29': '19:30' }; b.visits.tick();
  assert.equal(b.sent.at(-1).text, 'Занятие 29 декабря теперь в 19:30, а не в 18:30. Придёте?');
  b.link.dates = { '2026-12-29': null }; b.visits.tick(); b.visits.tick();
  assert.deepEqual([b.sent.length, b.sent.at(-1).text], [3, 'Занятие 29 декабря в 19:30 отменено.\nСледующее: 4 января в 18:30.']);
  for (const more of [{ quiet: true }, { tell: false }, { managed: true }]) {
    const c = bench({ pass: undefined, tell: true, ...more }); c.now.hhmm = '19:00'; c.visits.tick(); assert.equal(c.sent.length, 0, JSON.stringify(more));
  }
});

test('the trainer is told when a workout leaves one lesson or none', () => {
  const b = bench({ visits: { '2026-12-28': 'auto' } });
  b.visits.tellRunOut(b.link, { left: 2 });
  assert.deepEqual(b.sent.map(m => m.text), ['Олег: осталось последнее занятие, пора продлить абонемент.']);
  b.link.visits['2026-12-21'] = 'auto';
  b.visits.tellRunOut(b.link, { left: 1 });
  assert.equal(b.sent.at(-1).text, 'Олег: абонемент закончился, пора продлить.');
  b.visits.tellRunOut(b.link, { left: 0 });
  b.link.pass.ask = false; b.visits.tellRunOut(b.link, { left: 2 });
  assert.equal(b.sent.length, 2);
  // The workout deleted and recorded again: said already. Another pack: a new last one to speak of.
  b.link.pass.ask = true; b.visits.tellRunOut(b.link, { left: 1 });
  delete b.link.visits['2026-12-21']; b.visits.tellRunOut(b.link, { left: 0 });
  b.link.visits['2026-12-21'] = 'auto'; b.visits.tellRunOut(b.link, { left: 1 });
  assert.equal(b.sent.length, 2);
  b.link.pass.packs.push({ id: 'q', size: 1, date: '2026-12-28' }); b.visits.tellRunOut(b.link, { left: 2 });
  assert.equal(b.sent.length, 3);
});

test('there is an end to the presses of one person', () => {
  const b = bench({ schedule: { days: [1, 2], time: '23:00' } });
  let last;
  for (let i = 0; i < 31; i++) last = b.visits.press('2', `v:${b.link.id}:20261229:${i % 2 ? 'c' : 'd'}`);
  assert.deepEqual(last, { toast: 'Слишком много нажатий, попробуйте позже' });
  assert.ok(b.sent.length <= 30);
});
