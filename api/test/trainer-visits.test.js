// Lessons and attendance (TG14, section 19): the rules of the journal, the pass, the question and the client's news.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../fork/trainer.js';
import {
  applyPassOp, askDue, checkMark, checkPassOp, clientNews, datesChanged, nextLesson, passView, prune, setMark, settleDay, visitsShown,
} from '../fork/visits.js';

const TODAY = '2026-12-27', MON = '2026-12-21', MON2 = '2026-12-28', SAT = '2026-12-26';   // TODAY is a Sunday
const link = more => ({ id: 'link12345678', status: 'active', managed: true, grants: { history: true }, schedule: { days: [1, 6], time: '18:30' }, ...more });
const pass = (size = 10, more) => ({ since: '2026-12-01', packs: [{ id: 'p1', size, date: '2026-12-01' }], before: 0, ask: true, ...more });
const start = (l, body, trained = false, today = TODAY) => {
  const made = checkPassOp(l, { op: 'start', ...body });
  assert.equal(made.error, undefined);
  applyPassOp(l, made, today, trained);
  return l;
};
const op = (l, body) => { const made = checkPassOp(l, body); if (!made.error) applyPassOp(l, made, TODAY, false); return made; };

test('the remainder after start is what was said, also with a workout already in today', () => {
  const l = start(link(), { size: 10, left: 7 }, true);
  assert.deepEqual(l.visits, { [TODAY]: 'auto' });
  assert.deepEqual(passView(l), { size: 10, used: 3, left: 7, ahead: 0, since: TODAY, ask: true });
  // Nothing spent yet although today's lesson is over: the pass begins tomorrow, and that workout can come and go.
  const fresh = start(link(), { size: 8 }, true);
  assert.deepEqual([fresh.visits, passView(fresh).left, passView(fresh).since, fresh.pass.before], [{}, 8, MON2, 0]);
  assert.deepEqual([settleDay(fresh, TODAY, false), passView(fresh).left], [false, 8]);
  assert.deepEqual([settleDay(fresh, MON2, true), passView(fresh).left], [true, 7]);
  assert.equal(passView(link()), null);
});

test('two packs, a debt, and a corrected remainder', () => {
  const l = link({ pass: pass(2) });
  op(l, { op: 'add', size: 10 });
  assert.deepEqual([passView(l).size, passView(l).left, passView(l).ahead], [2, 12, 10]);
  setMark(l, MON, 'came', false);
  setMark(l, SAT, 'burned', false);
  setMark(l, TODAY, 'missed', false);
  assert.deepEqual(passView(l), { size: 10, used: 0, left: 10, ahead: 0, since: '2026-12-01', ask: true });
  const debt = link({ pass: pass(1), visits: { [MON]: 'came', [SAT]: 'auto', [TODAY]: 'came' } });
  assert.deepEqual([passView(debt).left, passView(debt).used, passView(debt).size, passView(debt).ahead], [-2, 1, 1, 0]);
  assert.equal(op(debt, { op: 'left', left: 1 }).error, undefined);
  assert.equal(passView(debt).left, 1);
  assert.equal(op(debt, { op: 'left', left: -50 }).error, undefined);
  assert.equal(passView(debt).left, -50);
  for (const left of [2, -51, 0.5, '1']) assert.equal(checkPassOp(debt, { op: 'left', left }).error, 'pass-invalid');
});

test('never more left than was bought', () => {
  const l = link({ pass: pass(), visits: { [MON]: 'auto' } });
  op(l, { op: 'left', left: 10 });
  settleDay(l, MON, false);
  assert.deepEqual([passView(l).left, passView(l).used], [10, 0]);
});

test('the bodies that are refused', () => {
  const none = link(), has = link({ pass: pass() });
  for (const body of [null, {}, { op: 'x' }, { op: 'start', size: 0 }, { op: 'start', size: 101 }, { op: 'start', size: 5, left: 6 }, { op: 'start', size: 5, left: -1 }]) {
    assert.equal(checkPassOp(none, body).error, 'pass-invalid', JSON.stringify(body));
  }
  for (const o of ['add', 'left', 'ask', 'stop']) assert.equal(checkPassOp(none, { op: o, size: 5, left: 1, on: true }).error, 'no-pass');
  assert.equal(checkPassOp(has, { op: 'start', size: 5 }).error, 'pass-exists');
  assert.equal(checkPassOp(has, { op: 'ask', on: 'yes' }).error, 'pass-invalid');
  for (const date of ['x', '2026-02-30', addDays(TODAY, 1), addDays(TODAY, -61)]) assert.equal(checkMark({ date, mark: 'came' }, TODAY).error, 'date-invalid', date);
  for (const mark of ['auto', 'x', undefined]) assert.equal(checkMark({ date: TODAY, mark }, TODAY).error, 'mark-invalid', String(mark));
  assert.equal(checkMark({ date: addDays(TODAY, -60), mark: null }, TODAY).error, undefined);
});

test('old marks go without changing the remainder, and used up packs beyond the limit', () => {
  const old = addDays(TODAY, -401);
  const l = link({ pass: pass(10, { since: '2020-01-01' }), visits: { [old]: 'came', [addDays(TODAY, -402)]: 'missed', [MON]: 'auto' } });
  const before = passView(l).left;
  prune(l, TODAY);
  assert.deepEqual(Object.keys(l.visits), [MON]);
  assert.equal(passView(l).left, before);
  const many = link({ pass: pass(1) });
  many.pass.packs = Array.from({ length: 51 }, (_, i) => ({ id: 'p' + i, size: 2, date: MON }));
  many.pass.before = 5;
  const left = passView(many).left;
  prune(many, TODAY);
  assert.deepEqual([many.pass.packs.length, many.pass.before, passView(many).left], [50, 3, left]);
  assert.deepEqual(Object.keys(visitsShown(link({ visits: { [addDays(TODAY, -101)]: 'came', [MON]: 'came' } }), TODAY)), [MON]);
});

test('a changed week does not rewrite what was spent', () => {
  const l = link({ pass: pass(), visits: { [MON]: 'auto', [SAT]: 'came' } });
  l.schedule = { days: [3], time: '10:00' };
  assert.deepEqual(passView(l).left, 8);
});

test('auto comes and goes with the workout, for both kinds of client; a mark by hand wins', () => {
  for (const managed of [true, false]) {
    const l = link({ managed, pass: pass() });
    assert.equal(settleDay(l, MON, true), true);
    assert.equal(l.visits[MON], 'auto');
    assert.equal(settleDay(l, MON, true), false);
    assert.equal(settleDay(l, MON, false), true);
    assert.equal(l.visits[MON], undefined);
    for (const mark of ['came', 'burned', 'missed']) {
      setMark(l, MON, mark, false);
      assert.equal(settleDay(l, MON, true), false);
      assert.equal(settleDay(l, MON, false), false);
      assert.equal(l.visits[MON], mark);
    }
    setMark(l, MON, null, true);
    assert.equal(l.visits[MON], 'auto', 'the mark taken off lets the diary speak');
  }
  const day = '2026-12-22';   // a Tuesday: nobody is expected
  const tg = link({ managed: false, pass: pass() });
  assert.equal(settleDay(tg, day, true), false);
  assert.equal(settleDay(link({ pass: pass() }), day, true), true);
  assert.equal(settleDay({ ...tg, grants: { history: false } }, MON, true), false);
  assert.equal(settleDay({ ...tg, pauses: [{ from: MON, to: MON }] }, MON, true), false);
  assert.equal(settleDay(link({ pass: pass() }), '2026-11-30', true), false, 'before the pass');
  assert.equal(settleDay(link(), MON, true), false, 'no pass');
});

test('a cancelled or moved lesson gives back what was taken for it', () => {
  for (const mark of ['burned', 'missed']) {
    const l = link({ pass: pass(), visits: { [MON]: mark }, dates: { [MON]: null } });
    datesChanged(l, [{ date: MON, value: null }], () => false);
    assert.equal(l.visits[MON], undefined);
    assert.equal(passView(l).left, 10);
  }
  const l = link({ pass: pass(), visits: { [MON]: 'came' } });
  datesChanged(l, [{ date: MON, value: null }], () => false);
  assert.equal(l.visits[MON], 'came', 'a lesson that was held stays');
});

test('stopping the pass takes the auto marks and leaves the others', () => {
  const l = link({ pass: pass(), visits: { [MON]: 'auto', [SAT]: 'came' } });
  op(l, { op: 'stop' });
  assert.equal(l.pass, undefined);
  assert.deepEqual(l.visits, { [SAT]: 'came' });
});

test('the question: two hours after the start, at nine without a time, once, not on pause, not when marked', () => {
  const at = (more, hhmm, date = MON) => !!askDue(link({ pass: pass(), ...more }), { date, hhmm });
  assert.equal(at({}, '20:29'), false);
  assert.equal(at({}, '20:30'), true);
  const free = { schedule: { days: [1], time: '' } }, late = { schedule: { days: [1], time: '22:30' } };
  assert.deepEqual([at(free, '20:59'), at(free, '21:00')], [false, true]);
  assert.deepEqual([at(late, '23:29'), at(late, '23:30')], [false, true]);
  for (const more of [{ pass: undefined }, { pass: pass(10, { ask: false }) }, { status: 'archived' }, { asked: MON }, { visits: { [MON]: 'missed' } },
    { pauses: [{ from: MON, to: null }] }, { dates: { [MON]: null } }]) assert.equal(at(more, '23:00'), false, JSON.stringify(more));
  assert.equal(at({}, '23:00', '2026-12-22'), false);
});

test('the client hears of a lesson once, and then only of what changed', () => {
  const l = link({ managed: false, tell: true });
  const at = (hhmm, date = TODAY) => clientNews(l, { date, hhmm }, true).news;
  assert.deepEqual(at('18:59'), []);
  assert.deepEqual(at('22:00'), []);
  assert.deepEqual(at('19:00'), [{ kind: 'tomorrow', date: MON2, time: '18:30', first: true }]);
  assert.deepEqual(at('19:01'), []);
  l.answers = { [MON2]: 'yes' };
  l.dates = { [MON2]: '19:30' };
  assert.deepEqual(at('07:59'), [], 'nobody is woken');
  assert.deepEqual(at('08:00'), [{ kind: 'moved', date: MON2, time: '19:30', was: '18:30' }]);
  assert.deepEqual([l.answers, l.told], [{}, { [MON2]: '19:30' }]);
  l.pauses = [{ from: MON2, to: MON2 }];
  assert.deepEqual(at('09:00'), [{ kind: 'cancelled', date: MON2, time: '19:30' }]);
  assert.deepEqual([at('09:01'), l.told], [[], { [MON2]: null }]);
  delete l.pauses;
  assert.deepEqual(at('20:00'), [{ kind: 'back', date: MON2, time: '19:30' }], 'a cancelling taken back is said, and only once');
  assert.deepEqual(at('20:01'), []);
  assert.equal(at('20:00', '2027-01-01')[0].first, false, 'the hint is for the very first message');
  // A lesson of today that has begun is not written about; past days are forgotten and `told` stays.
  l.dates = { [MON2]: null };
  assert.deepEqual(at('20:00', MON2), []);
  l.told = { [MON]: '18:30' };
  l.answers = { [MON]: 'no' };
  at('12:00');
  assert.deepEqual([l.told, l.answers], [{}, {}]);
});

test('who said no is not told that it is cancelled, but hears when it is moved or back', () => {
  const said = more => link({ managed: false, tell: true, told: { [MON2]: '18:30' }, answers: { [MON2]: 'no' }, ...more });
  const l = said({ dates: { [MON2]: null } }), at = x => clientNews(x, { date: TODAY, hhmm: '12:00' }, true).news;
  assert.deepEqual([at(l), l.told, l.answers], [[], { [MON2]: null }, {}]);
  delete l.dates;
  assert.deepEqual(at(l).map(n => n.kind), ['back']);
  assert.deepEqual(at(said({ dates: { [MON2]: '19:30' } })).map(n => n.kind), ['moved']);
});

test('a change of an early lesson does not wait for the morning', () => {
  const EVE = SAT, early = { managed: false, tell: true, schedule: { days: [7], time: '07:00' } };
  for (const [hhmm, date] of [['23:10', EVE], ['05:30', TODAY]]) {
    const l = link({ ...early, told: { [TODAY]: '07:00' }, dates: { [TODAY]: null } });
    assert.deepEqual(clientNews(l, { date, hhmm }, true).news, [{ kind: 'cancelled', date: TODAY, time: '07:00' }], hhmm);
    const moved = link({ ...early, told: { [TODAY]: '19:00' } });
    assert.deepEqual(clientNews(moved, { date, hhmm }, true).news.map(n => n.kind), ['moved'], 'moved to the morning, ' + hhmm);
  }
  const later = link({ ...early, schedule: { days: [7], time: '10:00' }, told: { [TODAY]: '11:00' } });
  assert.deepEqual(clientNews(later, { date: EVE, hhmm: '23:10' }, true), { changed: false, news: [] }, 'the rest waits');
});

test('a client who is not to be written to is told nothing, and the next evening starts anew', () => {
  const l = link({ managed: false, told: { [MON2]: '18:30' }, answers: { [MON2]: 'yes' }, dates: { [MON2]: '20:00' } });
  assert.deepEqual(clientNews(l, { date: TODAY, hhmm: '19:00' }, false), { changed: true, news: [] });
  assert.deepEqual([l.told, l.answers], [{}, {}]);
});

test('the next lesson skips a day that began and a pause', () => {
  assert.deepEqual(nextLesson(link(), { date: MON, hhmm: '18:29' }), { date: MON, time: '18:30' });
  assert.deepEqual(nextLesson(link(), { date: MON, hhmm: '18:30' }), { date: SAT, time: '18:30' });
  assert.deepEqual(nextLesson(link({ pauses: [{ from: MON, to: SAT }] }), { date: MON, hhmm: '10:00' }), { date: MON2, time: '18:30' });
  assert.equal(nextLesson(link({ schedule: null }), { date: MON, hhmm: '10:00' }), null);
});
