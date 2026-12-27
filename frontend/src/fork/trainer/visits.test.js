// @vitest-environment happy-dom
// Sessions held and the season ticket as the screens word them; the counting itself is the server's.
import { describe, expect, it } from 'vitest'
import { awayClients, sessionOn } from './calendar.js'
import { canMark, needsMark, passLeft, passNow, passSignal, unmarked } from './visits.js'
import { clientLine, clientScore, groupClients } from './trainer.js'

const TODAY = '2026-11-05'   // a Thursday
const pass = (left, more = {}) => ({ size: 10, used: Math.min(10, Math.max(0, 10 - left)), left, ahead: 0, since: '2026-10-01', ask: true, ...more })
const client = (over = {}) => ({ linkId: 'l1', name: 'Олег', since: '2026-08-01T08:00:00Z', schedule: { days: [1, 4], time: '18:30' }, dates: {}, pause: null, trained: [], away: [], visits: {}, ...over })
const at = (over, iso = TODAY) => sessionOn(client(over), iso, TODAY)

describe('a marked day', () => {
  it('came and auto stand for a workout, burned and missed for none, also on a day nobody planned', () => {
    expect(at({ visits: { '2026-11-02': 'came' } }, '2026-11-02').state).toBe('done')
    expect(at({ visits: { '2026-11-03': 'auto' } }, '2026-11-03').state).toBe('extra')
    expect(at({ visits: { '2026-11-03': 'burned' } }, '2026-11-03').state).toBe('missed')
    expect(at({ visits: { '2026-11-02': 'missed' }, answers: { '2026-11-02': 'no' } }, '2026-11-02')).toMatchObject({ state: 'missed', mark: 'missed', answer: 'no' })
  })
  it('is known however long ago and through a pause, which then does not list the client apart', () => {
    expect(at({ visits: { '2026-05-04': 'missed' } }, '2026-05-04').state).toBe('missed')
    const away = { visits: { '2026-11-02': 'burned' }, away: [{ from: '2026-11-01', to: '2026-11-04' }] }
    expect(at(away, '2026-11-02').state).toBe('missed')
    expect(awayClients([client(away)], '2026-11-02', TODAY)).toEqual([])
  })
  it('an answer of a server from before has neither field', () => {
    expect(at({ visits: undefined }, '2026-11-02')).toMatchObject({ mark: '', answer: '', state: 'missed' })
  })
})

describe('when the trainer is asked', () => {
  it('today: from the hour on for a Telegram client, an hour later for a diary of the trainer', () => {
    const s = at({})
    expect(needsMark(s, TODAY, '18:29')).toBe(false)
    expect(needsMark(s, TODAY, '18:30')).toBe(true)
    const kept = at({ managed: true })
    expect(needsMark(kept, TODAY, '19:29')).toBe(false)
    expect(needsMark(kept, TODAY, '19:30')).toBe(true)
    expect(needsMark(at({ schedule: { days: [4], time: '' } }), TODAY, '23:00')).toBe(false)
  })
  it('a day gone by: unmarked, without a workout, not older than 60 days', () => {
    expect(needsMark(at({}, '2026-11-02'), TODAY, '')).toBe(true)
    expect(needsMark(at({ trained: ['2026-11-02'] }, '2026-11-02'), TODAY, '')).toBe(false)
    expect(needsMark(at({ visits: { '2026-11-02': 'missed' } }, '2026-11-02'), TODAY, '')).toBe(false)
    expect(needsMark(at({}, '2026-09-07'), TODAY, '')).toBe(true)    // 59 days back, the diary no longer says
    expect(needsMark(at({}, '2026-08-31'), TODAY, '')).toBe(false)
    expect(needsMark(at({ visits: undefined }, '2026-11-02'), TODAY, '')).toBe(false)
  })
  it('the reminder over the calendar: two weeks of those with a ticket, oldest first, from its first day, not today', () => {
    const late = unmarked([client({ pass: pass(4, { since: '2026-10-29' }) }), client({ linkId: 'l2', name: 'Аня' })], TODAY)
    expect(late.map(s => [s.name, s.date])).toEqual([['Олег', '2026-10-29'], ['Олег', '2026-11-02']])
    expect(unmarked(undefined, TODAY)).toEqual([])
  })
  it('which days can be marked', () => {
    expect(canMark(client(), TODAY, TODAY)).toBe(true)
    expect(canMark(client(), '2026-11-06', TODAY)).toBe(false)
    expect(canMark(client(), '2026-09-05', TODAY)).toBe(false)
    expect(canMark(client({ trained: [TODAY] }), TODAY, TODAY)).toBe(false)
    expect(canMark(client({ trained: [TODAY], pass: pass(4) }), TODAY, TODAY)).toBe(true)
    // a cancelled day: nothing to say, unless there was a workout or a mark after all
    const off = { dates: { [TODAY]: null }, pass: pass(4) }
    expect(canMark(client(off), TODAY, TODAY)).toBe(false)
    expect(canMark(client({ ...off, trained: [TODAY] }), TODAY, TODAY)).toBe(true)
    expect(canMark(client({ ...off, visits: { [TODAY]: 'came' } }), TODAY, TODAY)).toBe(true)
  })
})

describe('the words of a ticket', () => {
  it('say what is left, the next one and a debt', () => {
    expect(passLeft(pass(4))).toBe('осталось 4 из 10')
    expect(passLeft(pass(12, { used: 8, ahead: 10 }))).toBe('осталось 2 из 10 и ещё 10')
    expect(passLeft(pass(0))).toBe('абонемент закончился')
    expect(passLeft(pass(-2))).toBe('занятий в долг: 2')
    expect(passLeft(null)).toBe('')
    expect(passNow(pass(1))).toEqual({ text: 'последнее занятие', warn: true })
    expect(passNow(pass(-1))).toEqual({ text: 'абонемент закончился', warn: true })
    expect(passNow(pass(4))).toEqual({ text: 'осталось 4 из 10' })
    expect([passSignal(pass(2)), passSignal(pass(1)), passSignal(pass(-2))]).toEqual(['', 'Осталось последнее занятие', 'Занятий в долг: 2'])
  })
})

describe('the list of clients', () => {
  const k = (over = {}) => ({ d7: { pct: 40 }, d30: { pct: 80 }, daysSinceLast: 9, attention: null, trained30: 5, ...over })
  const clients = [
    client({ linkId: 'q', name: 'Иван', compliance: k({ attention: 'quiet' }) }),
    client({ linkId: 'a', name: 'Анна', pass: pass(1), compliance: k() }),
    client({ linkId: 'z', name: 'Яна', pass: pass(0), compliance: k({ attention: 'quiet' }) }),
    client({ linkId: 'p', name: 'Пётр', pass: pass(0), pause: { until: null }, compliance: k() }),
    client({ linkId: 'r', name: 'Рита', pass: pass(6), compliance: k() }),
  ]
  it('takes a finished ticket first, then the last session, then as before; a pause is no signal', () => {
    const { attention, rest } = groupClients(clients)
    expect(attention.map(c => c.name)).toEqual(['Яна', 'Анна', 'Иван'])
    expect(rest.map(c => c.name)).toEqual(['Пётр', 'Рита'])
  })
  it('says both reasons in one line and shows what is left instead of the percentage', () => {
    expect(clientLine(clients[2])).toEqual({ text: 'Абонемент закончился · 9 дней без тренировок', warn: true })
    expect(clientLine(clients[1])).toEqual({ text: 'Осталось последнее занятие', warn: true })
    expect(clientScore({ pass: pass(-2) })).toMatchObject({ value: '2', unit: 'в долг', color: 'var(--red-ink)' })
    expect(clientScore(clients[1])).toEqual({ value: '1', unit: 'из 10', color: 'var(--orange-ink)', label: 'Абонемент: осталось 1 из 10' })
    expect(clientScore(clients[2]).color).toBe('var(--red-ink)')
    expect(clientScore(clients[3]).color).toBe('')
    expect(clientScore(clients[0]).value).toBe('80%')
  })
})
