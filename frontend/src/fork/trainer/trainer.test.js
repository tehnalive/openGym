// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  trainerTokenOf, launchOf, shareIdOf, capturePendingShare, peekPendingTrainer, takePendingTrainer, clearPendingTrainer,
  peekPendingShare, clearPendingShare, takePendingShare,
} from '../plan-link.js'
import { normalizeGrants, canConsent, grantsText, clientView, workoutRows, muscleRows, errorText, pctColor, clientLine, clientScore, groupClients, complianceTiles } from './trainer.js'
import { EXDB } from '../../lib/exercises.ts'

const TOKEN = 't_' + 'A1b2C3d4E5f6G7h8I9j0K_'   // 22 characters after the prefix
const exId = EXDB.find(e => e.bp !== 'cardio' && e.tg).id

beforeEach(() => { clearPendingShare(); clearPendingTrainer(); sessionStorage.clear() })
afterEach(() => vi.restoreAllMocks())

describe('start_param prefixes p_ and t_', () => {
  it('reads a trainer token only as t_ plus 22 url-safe characters', () => {
    expect(TOKEN).toHaveLength(24)
    expect(trainerTokenOf(TOKEN)).toBe(TOKEN)
    for (const bad of ['', null, undefined, 7, 't_', 't_short', TOKEN + 'x', 'T_' + TOKEN.slice(2), 'p_' + TOKEN.slice(2), TOKEN + '\n', 't_' + 'a'.repeat(21) + '/'])
      expect(trainerTokenOf(bad)).toBe(null)
  })

  it('keeps the prefixes apart, so a plan id is never a token and the other way round', () => {
    expect(launchOf('p_abcdefgh12')).toEqual({ kind: 'plan', id: 'abcdefgh12' })
    expect(launchOf(TOKEN)).toEqual({ kind: 'trainer', token: TOKEN })
    expect(shareIdOf(TOKEN)).toBe(null)
    expect(launchOf('p_' + 'a'.repeat(22))).toEqual({ kind: 'plan', id: 'a'.repeat(22) })
    expect(launchOf('x_abcdefgh12')).toBe(null)
    expect(launchOf(undefined)).toBe(null)
  })

  it('captures an invitation once and leaves the plan link alone', () => {
    expect(capturePendingShare({ initData: 'start_param=' + TOKEN })).toBe(null)
    expect(peekPendingShare()).toBe(null)
    expect(peekPendingTrainer()).toBe(TOKEN)
    expect(takePendingTrainer()).toBe(TOKEN)
    expect(takePendingTrainer()).toBe(null)
    // shown once in this session: a reload of the same launch does not ask again
    expect(capturePendingShare({ initData: 'start_param=' + TOKEN })).toBe(null)
    expect(peekPendingTrainer()).toBe(null)
    // a plan link still works as before
    expect(capturePendingShare({ initData: 'start_param=p_abcdefgh12' })).toBe('abcdefgh12')
    expect(takePendingShare()).toBe('abcdefgh12')
    expect(peekPendingTrainer()).toBe(null)
  })
})

describe('what the client may open', () => {
  it('holds statistics back until the history is on', () => {
    expect(normalizeGrants({ stats: true })).toEqual({ history: false, measures: false, stats: false })
    expect(normalizeGrants({ history: true, stats: true })).toEqual({ history: true, measures: false, stats: true })
  })
  it('allows consent only with the 18+ box and something to open', () => {
    const g = { history: true }
    expect(canConsent({ age: false, grants: g })).toBe(false)
    expect(canConsent({ age: true, grants: {} })).toBe(false)
    expect(canConsent({ age: true, grants: g })).toBe(true)
  })
  it('names the open sections', () => {
    expect(grantsText({ history: true, measures: true })).toBe('история тренировок, замеры и вес')
    expect(grantsText({})).toBe('ничего')
  })
})

describe('the client view', () => {
  const view = clientView({
    unit: 'lb', workouts: [
      { id: 'a', d: '2026-10-01', name: 'Верх', start: 0, end: 3600000, entries: [{ id: exId, sets: [{ done: true, w: 50, r: 8 }, { done: false, w: 50, r: 8 }] }] },
      { id: 'b', d: '2026-10-20', name: 'Ноги', entries: [{ id: exId, sets: [{ done: true, w: 60, r: 5 }] }] },
      null, 5,
    ],
  })
  it('is safe on anything the server could send', () => {
    expect(clientView(undefined).workouts).toEqual([])
    expect(clientView({ workouts: 'x', unit: 'stone' }).unit).toBe('kg')
    expect(view.unit).toBe('lb')
    expect(view.workouts).toHaveLength(2)
  })
  it('lists workouts newest first with their sets', () => {
    const rows = workoutRows(view)
    expect(rows.map(r => r.name)).toEqual(['Ноги', 'Верх'])
    expect(rows[1]).toMatchObject({ sets: 1, minutes: 60 })
  })
  it('adds the muscle load of a window and tells nothing about an empty one', () => {
    const all = muscleRows(view, 0)
    expect(all.length).toBeGreaterThan(0)
    expect(all[0].share).toBe(1)
    expect(all.every(r => r.load > 0 && r.share <= 1)).toBe(true)
    expect(muscleRows(view, 7, Date.parse('2027-06-01'))).toEqual([])
  })
})

describe('a refusal', () => {
  it('shows the server wording, or ours', () => {
    expect(errorText({ status: 409, data: { error: 'Сейчас доступно 5 подопечных, позже появится возможность добавить больше' } })).toMatch(/^Сейчас доступно 5/)
    expect(errorText({ status: 429 })).toMatch(/Слишком много/)
    expect(errorText(new Error('network'))).toMatch(/Проверьте соединение/)
  })
})

describe('the week of a client in one line', () => {
  it('names the days with their time, a day with a time of its own apart', async () => {
    const { scheduleText } = await import('./trainer.js')
    expect(scheduleText({ days: [1, 3, 5], time: '18:00', remind: true })).toBe('Пн Ср Пт 18:00')
    expect(scheduleText({ days: [1, 3, 6], time: '18:30', times: { 6: '12:00' } })).toBe('Пн Ср 18:30 · Сб 12:00')
    expect(scheduleText({ days: [1, 6], time: '18:30', times: { 1: '' } })).toBe('Пн · Сб 18:30')
    expect(scheduleText({ days: [7], time: '', remind: false })).toBe('Вс')
    expect([scheduleText(null), scheduleText({ days: [], time: '10:00', remind: true })]).toEqual(['', ''])
  })
})

describe('pause and archive helpers', () => {
  it('counts the last paused day: a week from today is today plus six', async () => {
    const { pauseUntil, PAUSE_PRESETS } = await import('./trainer.js')
    const now = new Date(2026, 10, 3, 18, 0)
    expect(pauseUntil(7, now)).toBe('2026-11-09')
    expect(pauseUntil(14, now)).toBe('2026-11-16')
    expect(pauseUntil(30, now)).toBe('2026-12-02')
    expect(pauseUntil(null, now)).toBeNull()
    expect(PAUSE_PRESETS.map(p => p.label)).toEqual(['1 неделя', '2 недели', 'Месяц', 'Без срока'])
    expect(pauseUntil(1, new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31')
  })
  it('words the pause for the row', async () => {
    const { pauseText, archivedText } = await import('./trainer.js')
    expect(pauseText(null)).toBe('')
    expect(pauseText({ until: '2026-11-15' })).toMatch(/^Пауза до 15 нояб\.?$/)
    expect(pauseText({ until: '2026-11-15', reason: 'Отпуск' })).toMatch(/^Пауза до 15 нояб\.? · Отпуск$/)
    expect(pauseText({ until: null, reason: 'Травма' })).toBe('Пауза · Травма')
    expect(pauseText({ until: null })).toBe('Пауза')
    expect(archivedText('2026-11-03T08:00:00Z')).toMatch(/^В архиве с 3 нояб\.?$/)
    expect(archivedText(null)).toBe('В архиве')
  })
})

describe('plan compliance wording', () => {
  const win = (planned, done, workouts = done) => ({ planned, done, workouts, pct: planned ? Math.round(done * 100 / planned) : null })
  const comp = (extra = {}) => ({ d7: win(6, 5), d30: win(24, 20), d90: win(70, 50), hasSchedule: true, trained30: 20, lastWorkout: '2026-11-01', daysSinceLast: 3, attention: null, ...extra })

  it('colours by the thresholds: 80 and up green, 50 to 79 amber, under 50 red, none for no plan', () => {
    expect([100, 80, 79, 50, 49, 0].map(pctColor)).toEqual(['var(--green-ink)', 'var(--green-ink)', 'var(--orange-ink)', 'var(--orange-ink)', 'var(--red-ink)', 'var(--red-ink)'])
    expect([pctColor(null), pctColor(undefined)]).toEqual(['', ''])
  })

  it('the line of a client: when they trained last, why they need a look, a pause; what is open when the history is not', () => {
    const line = (extra, c = {}) => clientLine({ ...c, compliance: comp(extra) })
    expect([null, 0, 1, 3, 5, 21].map(n => line({ daysSinceLast: n }).text)).toEqual(['Тренировок ещё нет', 'Тренировка сегодня', 'Тренировка вчера', 'Тренировка 3 дня назад', 'Тренировка 5 дней назад', 'Тренировка 21 день назад'])
    expect(line({ attention: 'quiet', daysSinceLast: 19 })).toEqual({ text: '19 дней без тренировок', warn: true })
    expect(line({ attention: 'quiet', daysSinceLast: null })).toEqual({ text: 'Тренировок ещё нет', warn: true })
    expect(line({ attention: 'drop', d7: win(5, 2) })).toEqual({ text: 'За неделю 40% плана', warn: true })
    expect(line({ attention: 'quiet', daysSinceLast: 19 }, { pause: { until: null } })).toEqual({ text: 'Пауза' })
    expect(clientLine({ grants: { measures: true }, compliance: null })).toEqual({ text: 'Открыто: замеры и вес' })
  })

  it('the figure of a client over 30 days: the plan in its colour, or the workouts; none on pause or without the history', () => {
    expect(clientScore({ compliance: comp() })).toEqual({ value: '83%', unit: '30 дней', color: 'var(--green-ink)', label: 'Соблюдение плана за 30 дней: 83%' })
    expect(clientScore({ compliance: comp({ d30: win(24, 0) }) })).toMatchObject({ value: '0%', color: 'var(--red-ink)' })
    expect(clientScore({ compliance: comp({ hasSchedule: false, d30: win(0, 0, 6), trained30: 6 }) })).toMatchObject({ value: '6', unit: 'за 30 дней', color: '' })
    expect([clientScore({ compliance: comp({ d30: win(0, 0), trained30: 0 }) }), clientScore({ pause: { until: null }, compliance: comp() }), clientScore({ compliance: null }), clientScore({})]).toEqual([null, null, null, null])
  })

  it('who needs a look: the silent first (the longest), then the weeks that fell (the lowest); the others by name', () => {
    const { attention, rest } = groupClients([
      { linkId: 'a', name: 'Юля', compliance: comp() },
      { linkId: 'b', name: 'Иван', compliance: comp({ attention: 'quiet', daysSinceLast: 9 }) },
      { linkId: 'c', name: 'Мария', compliance: comp({ attention: 'drop', d7: win(5, 2) }) },
      { linkId: 'h', name: 'Глеб', compliance: comp({ attention: 'drop', d7: win(5, 1) }) },
      { linkId: 'd', name: 'Олег', compliance: comp({ attention: 'quiet', daysSinceLast: 20 }) },
      { linkId: 'e', name: 'Ира', pause: { until: null }, compliance: comp({ attention: 'quiet', daysSinceLast: 30 }) },
      { linkId: 'f', name: 'Юра', compliance: comp({ attention: 'quiet', daysSinceLast: null }) },
      { linkId: 'g', name: 'Лена', compliance: null },
    ])
    expect(attention.map(c => c.name)).toEqual(['Юра', 'Олег', 'Иван', 'Глеб', 'Мария'])
    expect(rest.map(c => c.name)).toEqual(['Ира', 'Лена', 'Юля'])
    expect(groupClients(null)).toEqual({ attention: [], rest: [] })
  })

  it('three tiles: percent and "выполнено 5 из 6"; the count of workouts without a plan', () => {
    expect(complianceTiles(comp())).toEqual([
      { key: 'd7', label: '7 дней', pct: '83%', color: 'var(--green-ink)', sub: 'выполнено 5 из 6' },
      { key: 'd30', label: '30 дней', pct: '83%', color: 'var(--green-ink)', sub: 'выполнено 20 из 24' },
      { key: 'd90', label: '90 дней', pct: '71%', color: 'var(--orange-ink)', sub: 'выполнено 50 из 70' }])
    const none = complianceTiles(comp({ hasSchedule: false, d7: win(0, 0, 2), d30: win(0, 0, 6), d90: win(0, 0, 9) }))
    expect(none.map(t => [t.pct, t.sub])).toEqual([['2', 'тренировки'], ['6', 'тренировок'], ['9', 'тренировок']])
    expect(complianceTiles(null)).toEqual([])
  })
})
