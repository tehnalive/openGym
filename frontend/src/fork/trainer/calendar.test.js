import { describe, it, expect } from 'vitest'
import * as server from '../../../../api/fork/trainer.js'
import { TRAINED_BACK as SERVER_BACK } from '../../../../api/fork/trainer-calendar.js'
import { TRAINED_BACK, DATES_AHEAD, addDays, addMonths, anyPlan, awayClients, dayTitle, expectedOn, isoOf, monthOf, monthTitle, nearby, nextUp, sessionOn, sessionsOn, spanTitle, weekOf, weekdayOf, weeksFrom } from './calendar.js'

const TODAY = '2026-12-27'   // a Sunday
const oleg = more => ({ linkId: 'l1', name: 'Олег', since: '2026-11-01T10:00:00Z', managed: true, schedule: { days: [1, 3, 5], time: '18:30', times: { 5: '12:00' } }, dates: {}, trained: ['2026-12-21', '2026-12-26'], plan: { '2026-12-28': 'Верх' }, pause: null, ...more })
const state = (c, iso) => sessionOn(c, iso, TODAY)?.state ?? null

describe('dates', () => {
  it('count over the ends of months and years, and through the change of clocks', () => {
    expect([addDays('2026-12-31', 1), addDays('2027-01-01', -1), addDays('2026-03-28', 2), addDays('2026-10-24', 2)]).toEqual(['2027-01-01', '2026-12-31', '2026-03-30', '2026-10-26'])
    expect([weekdayOf('2026-12-27'), weekdayOf('2026-12-28')]).toEqual([7, 1])
    expect(weekOf(TODAY)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'])
    expect([addMonths('2026-12-31', 2), addMonths('2027-03-31', -1), addMonths('2026-12-05', 1)]).toEqual(['2027-02-28', '2027-02-28', '2027-01-05'])
    expect(isoOf(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
  it('a month is whole weeks around it', () => {
    const dec = monthOf('2026-12-15')
    expect([dec.length, dec[0][0], dec.at(-1)[6]]).toEqual([5, '2026-11-30', '2027-01-03'])
    expect([monthOf('2027-02-10').length, monthOf('2027-05-10').length]).toEqual([4, 6])
  })
  it('two weeks in a row stay where they are while a day of either is chosen, and step by two', () => {
    const first = (from, iso) => weeksFrom(from, iso, 2).map(w => w[0])
    expect(first(TODAY, TODAY)).toEqual(['2026-12-21', '2026-12-28'])
    expect(first(TODAY, '2027-01-03')).toEqual(['2026-12-21', '2026-12-28'])
    expect(first(TODAY, '2027-01-04')).toEqual(['2027-01-04', '2027-01-11'])
    expect(first(TODAY, '2026-12-20')).toEqual(['2026-12-07', '2026-12-14'])
  })
  it('are said in Russian', () => {
    expect([spanTitle('2026-12-21', TODAY), monthTitle(TODAY)]).toEqual(['21–27 декабря', 'Декабрь 2026'])
    expect(spanTitle('2026-12-28', '2027-01-03')).toMatch(/^28 дек.* – 3 янв/)
    expect([dayTitle(TODAY, TODAY), dayTitle('2026-12-28', TODAY), dayTitle('2026-12-26', TODAY), dayTitle('2026-12-25', TODAY)])
      .toEqual(['Сегодня, 27 декабря', 'Завтра, 28 декабря', 'Вчера, 26 декабря', 'Пятница, 25 декабря'])
  })
})

describe('who comes on a date', () => {
  it('is the same answer the server gives', () => {
    expect([TRAINED_BACK, DATES_AHEAD]).toEqual([SERVER_BACK, server.DATES_AHEAD])
    const links = [
      oleg(), oleg({ dates: { '2026-12-28': null, '2026-12-29': '09:15', '2026-12-31': '' } }), oleg({ schedule: null }), oleg({ schedule: { days: [], time: '' } }),
      oleg({ schedule: { days: [1, 6], time: '', since: '2026-12-21', times: { 6: '08:00', 1: '' } } }), oleg({ schedule: undefined, dates: { '2026-12-22': '10:00' } }), {}, null,
    ]
    for (const link of links) {
      for (let iso = '2026-12-10'; iso < '2027-01-12'; iso = addDays(iso, 1)) expect(expectedOn(link, iso), JSON.stringify(link) + iso).toEqual(server.expectedOn(link, iso))
    }
  })
  it('tells what became of a day gone by, and only what is known', () => {
    expect(state(oleg(), '2026-12-21')).toBe('done')
    expect(state(oleg(), '2026-12-23')).toBe('missed')
    expect(state(oleg(), '2026-12-26')).toBe('extra')
    expect(state(oleg(), '2026-12-22')).toBe(null)
    // The client keeps the history closed, the day is older than what the server tells, the first day itself.
    expect(state(oleg({ trained: undefined }), '2026-12-23')).toBe('past')
    expect(state(oleg({ since: '2026-01-01T10:00:00Z' }), '2026-11-04')).toBe('past')
    expect(state(oleg({ since: '2026-12-23T10:00:00Z' }), '2026-12-23')).toBe('past')
    expect(state(oleg({ since: '2026-12-23T10:00:00Z', trained: [] }), '2026-12-21')).toBe(null)
  })
  it('knows the day to come, its time and the routine of the diary', () => {
    expect(sessionOn(oleg(), '2026-12-28', TODAY)).toMatchObject({ state: 'planned', time: '18:30', routine: 'Верх', once: false })
    expect(sessionOn(oleg(), '2027-01-01', TODAY)).toMatchObject({ state: 'planned', time: '12:00', routine: '' })
    expect(sessionOn(oleg({ dates: { [TODAY]: '10:00' } }), TODAY, TODAY)).toMatchObject({ state: 'planned', time: '10:00', once: true })
    expect(state(oleg({ dates: { [TODAY]: '10:00' }, trained: [TODAY] }), TODAY)).toBe('done')
  })
  it('keeps a cancelled day in sight while it is ahead, not after', () => {
    const c = oleg({ dates: { '2026-12-28': null, '2026-12-23': null, '2026-12-29': null } })
    expect(sessionOn(c, '2026-12-28', TODAY)).toMatchObject({ state: 'off', time: '18:30' })
    expect([state(c, '2026-12-23'), state(c, '2026-12-29')]).toEqual([null, null])
  })
  it('a pause takes the days out, on both sides of today', () => {
    const now = oleg({ pause: { since: '2026-12-27T08:00:00Z', until: '2026-12-29' }, away: [{ from: '2026-12-22', to: '2026-12-24' }, { from: TODAY, to: '2026-12-29' }] })
    expect([state(now, '2026-12-28'), state(now, '2026-12-30'), state(now, '2026-12-23'), state(now, '2026-12-25')]).toEqual([null, 'planned', null, 'missed'])
    expect(awayClients([now, oleg()], '2026-12-28', TODAY)).toEqual([now])
    expect(state(oleg({ pause: { until: null } }), '2027-03-01')).toBe(null)
  })
})

describe('a day', () => {
  const anya = { linkId: 'l2', name: 'Аня', schedule: { days: [1], time: '19:00' }, dates: {} }
  const any = { linkId: 'l3', name: 'Вера', schedule: { days: [1], time: '' }, dates: {} }
  const all = [any, anya, oleg()]
  it('goes by the clock, those without a time last', () => {
    expect(sessionsOn(all, '2026-12-28', TODAY).map(s => s.name)).toEqual(['Олег', 'Аня', 'Вера'])
    expect(sessionsOn(null, TODAY, TODAY)).toEqual([])
  })
  it('names who is already there within the hour', () => {
    expect(nearby(all, '2026-12-28', '18:00', 'new', TODAY).map(s => s.name)).toEqual(['Олег'])
    expect(nearby(all, '2026-12-28', '18:30', 'l1', TODAY).map(s => s.name)).toEqual(['Аня'])
    expect(nearby(all, '2026-12-28', '', 'l1', TODAY)).toEqual([])
    expect(nearby(all, '2026-12-28', '20:00', 'l1', TODAY)).toEqual([])
  })
  it('knows who is next', () => {
    const day = sessionsOn(all, '2026-12-28', '2026-12-28')
    expect([nextUp(day, '09:00')?.name, nextUp(day, '18:45')?.name, nextUp(day, '19:01')]).toEqual(['Олег', 'Аня', null])
  })
  it('and whether anybody has days at all', () => {
    expect([anyPlan([]), anyPlan([{ schedule: null, dates: {} }]), anyPlan([{ dates: { [TODAY]: null } }]), anyPlan([{ dates: { [TODAY]: '' } }]), anyPlan(all)]).toEqual([false, false, false, true, true])
  })
})
