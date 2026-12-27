// @vitest-environment happy-dom
// The page of one Telegram client in the cabinet: what they opened, the plan, the settings.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: mocks.api }))

import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import TrainerClient from './TrainerClient.jsx'
import { EXDB } from '../../lib/exercises.ts'

const exId = EXDB.find(e => e.bp !== 'cardio' && e.tg).id
const mounted = []
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
const click = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
function mount(el, path) {
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host); mounted.push(root)
  act(() => root.render(<MemoryRouter initialEntries={[path]}>{el}</MemoryRouter>))
  return host
}
const routes = <Routes><Route path="/trainer/:linkId" element={<TrainerClient />} /><Route path="*" element={<b>elsewhere</b>} /></Routes>

const DATA = (grants, extra = {}) => ({ linkId: 'link-aaaa-1', name: 'Вася', since: '2026-10-01T00:00:00Z', grants, data: {
  unit: 'kg',
  ...(grants.history ? { workouts: [{ id: 'w1', d: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10), name: 'Верх', start: Date.now() - 2 * 86400000, end: Date.now() - 2 * 86400000 + 3600000, entries: [{ id: exId, sets: [{ done: true, w: 60, r: 8 }] }] }], customEx: [] } : {}),
  ...(grants.measures ? { bodyweight: [{ d: '2026-10-19', w: 80.5 }], measurements: [{ d: '2026-10-19', waist: 82 }], customMeasurements: [] } : {}),
  ...extra } })

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  mocks.api.mockReset()
  localStorage.clear()
  useUI.setState({ sheets: [], toastMsg: '' })
  document.body.innerHTML = ''
})
afterEach(() => { act(() => { mounted.splice(0).forEach(r => r.unmount()) }) })

const apiFor = table => path => {
  const hit = Object.entries(table).find(([p]) => path.startsWith(p))
  return hit ? (hit[1] instanceof Error ? Promise.reject(hit[1]) : Promise.resolve(hit[1])) : Promise.reject(Object.assign(new Error('nope'), { status: 404 }))
}

const WIN = (planned, done, workouts = done) => ({ planned, done, workouts, pct: planned ? Math.round(done * 100 / planned) : null })
const COMP = (extra = {}) => ({ d7: WIN(6, 5), d30: WIN(24, 20), d90: WIN(70, 50), hasSchedule: true, lastWorkout: '2026-11-01', daysSinceLast: 3, attention: null, ...extra })
const GR = { history: true, measures: true, stats: true }

describe('TrainerClient: plan compliance', () => {
  it('shows three tiles with the percent and "выполнено 5 из 6", and the note', async () => {
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': { ...DATA(GR), schedule: { days: [1, 3], time: '', remind: false }, compliance: COMP() } }))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    const block = host.querySelector('[aria-label="Соблюдение плана"]')
    expect(block.textContent).toContain('7 дней'); expect(block.textContent).toContain('30 дней'); expect(block.textContent).toContain('90 дней')
    expect(block.textContent).toContain('83%'); expect(block.textContent).toContain('выполнено 5 из 6')
    expect(block.textContent).toContain('Считаются дни из расписания, кроме пауз. Сегодня не входит, пока нет тренировки.')
    expect(block.querySelectorAll('button')).toHaveLength(0)   // a schedule is set: nothing to offer
  })

  it('without a schedule asks for one and opens the schedule sheet', async () => {
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': { ...DATA(GR), schedule: null, compliance: COMP({ hasSchedule: false, d7: WIN(0, 0, 2), d30: WIN(0, 0, 6), d90: WIN(0, 0, 9) }) } }))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    const block = host.querySelector('[aria-label="Соблюдение плана"]')
    expect(block.textContent).toContain('Задайте расписание, чтобы видеть соблюдение плана')
    expect(block.querySelector('[aria-label="30 дней: 6 тренировок"]')).toBeTruthy()
    click([...block.querySelectorAll('button')].find(b => b.textContent === 'Задать расписание'))
    expect(useUI.getState().sheets.length).toBe(1)
  })

  it('with days set but none gone by yet shows the workouts and says when the percentage comes', async () => {
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': { ...DATA(GR), schedule: { days: [1, 3], time: '', remind: false }, compliance: COMP({ d7: WIN(0, 0, 1), d30: WIN(0, 0, 6), d90: WIN(0, 0, 9) }) } }))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    const block = host.querySelector('[aria-label="Соблюдение плана"]')
    expect([...block.querySelectorAll('[role=group]')].map(g => g.getAttribute('aria-label'))).toEqual(['7 дней: 1 тренировка', '30 дней: 6 тренировок', '90 дней: 9 тренировок'])
    expect(block.textContent).toContain('Процент появится после первого дня из расписания.')
    expect(block.querySelector('button')).toBeNull()
  })

  it('shows nothing when the history is closed', async () => {
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': { ...DATA({ history: false, measures: true, stats: false }), compliance: null } }))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    expect(host.querySelector('[aria-label="Соблюдение плана"]')).toBe(null)
  })
})

describe('TrainerClient', () => {
  it('shows only the sections the client opened', async () => {
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': DATA({ history: true, measures: false, stats: false }) }))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    expect(host.textContent).toContain('Вася')
    expect(host.textContent).toContain('Только просмотр')
    expect(host.textContent).toContain('Верх')
    expect(host.querySelector('.seg')).toBe(null)   // one section: no switcher, nothing else to pick
    expect(host.textContent).not.toContain('Вес')
  })

  it('switches between history, measurements and muscles', async () => {
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': DATA({ history: true, measures: true, stats: true }) }))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    const tab = label => [...host.querySelectorAll('.seg button')].find(b => b.textContent === label)
    click(tab('Замеры'))
    expect(host.textContent).toContain('80.5')
    click(tab('Мышцы'))
    expect(host.textContent).toMatch(/усл\. подходов/)
    click(tab('История'))
    expect(host.textContent).toContain('Верх')
  })

  it('has nothing to type into and no way to save: reading only', async () => {
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': DATA({ history: true, measures: true, stats: true }) }))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    for (const label of ['Замеры', 'Мышцы', 'История']) click([...host.querySelectorAll('.seg button')].find(b => b.textContent === label))
    click(host.querySelector('.item [role=button]'))   // open a workout
    expect(host.querySelectorAll('input, textarea, select, [contenteditable]').length).toBe(0)
    // the main screen has nothing that changes anything: ending the link moved to the settings screen
    const labels = [...host.querySelectorAll('button')].map(b => b.textContent).filter(Boolean)
    expect(labels.some(l => /Завершить связь/.test(l))).toBe(false)
    expect(labels.some(l => /Сохранить|Добавить|Записать|Изменить|Удалить/.test(l))).toBe(false)
    expect(mocks.api.mock.calls.every(([p, init]) => p.startsWith('/api/trainer/clients/') && (!init || !init.method || init.method === 'GET'))).toBe(true)
  })

  it('keeps the client\'s data out of the trainer\'s own store and storage', async () => {
    const before = JSON.stringify(useStore.getState().S.workouts)
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': DATA({ history: true, measures: true, stats: true }) }))
    mount(routes, '/trainer/link-aaaa-1')
    await flush()
    expect(JSON.stringify(useStore.getState().S.workouts)).toBe(before)
    expect(JSON.stringify(useStore.getState().S)).not.toContain('"w1"')
    expect(localStorage.length).toBe(0)
  })

  it('says so when the access was closed', async () => {
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': Object.assign(new Error('x'), { status: 404, data: { code: 'client-gone', error: 'Подопечный недоступен: доступ закрыт или не открыт' } }) }))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    expect(host.querySelector('[role=alert]').textContent).toContain('доступ закрыт')
    expect(host.textContent).not.toContain('Верх')
  })

  it('ends the link after a confirmation', async () => {
    mocks.api.mockImplementation((path, init) => init?.method === 'DELETE' ? Promise.resolve({ ok: true })
      : apiFor({ '/api/trainer/clients/link-aaaa-1/data': DATA({ history: true, measures: false, stats: false }) })(path))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    click(host.querySelector('[aria-label="Настройки"]'))
    click([...host.querySelectorAll('button')].find(b => b.textContent === 'Завершить связь'))
    const sheet = useUI.getState().sheets.at(-1)
    expect(sheet).toBeTruthy()
    expect(mocks.api.mock.calls.some(([, i]) => i?.method === 'DELETE')).toBe(false)
  })

  it('has the settings: what is open, since when, and the one place to end the link', async () => {
    const data = DATA({ history: true, measures: false, stats: false })
    mocks.api.mockImplementation(apiFor({ '/api/trainer/clients/link-aaaa-1/data': { ...data, avatarUrl: 'https://t.me/i/userpic/320/a.jpg', since: '2026-10-31T10:00:00Z' } }))
    const host = mount(routes, '/trainer/link-aaaa-1')
    await flush()
    expect(host.textContent).not.toContain('Что открыто вам')
    click(host.querySelector('[aria-label="Настройки"]'))
    expect(host.textContent).toContain('Что открыто вам')
    expect(host.textContent).toMatch(/Связь с 31 октября 2026/)
    expect(host.textContent).toMatch(/История тренировок.{0,2}открыто/)
    expect(host.textContent).toMatch(/Замеры и вес.{0,2}закрыто/)
    expect(host.querySelector('.sp-avatar img').getAttribute('src')).toBe('https://t.me/i/userpic/320/a.jpg')
    expect([...host.querySelectorAll('button')].filter(b => b.textContent === 'Завершить связь')).toHaveLength(1)
  })
})
