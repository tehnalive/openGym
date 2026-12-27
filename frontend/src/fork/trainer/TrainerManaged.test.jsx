// @vitest-environment happy-dom
// The data screen of a client without Telegram: what the diary holds, the plan, deleting it.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ api: vi.fn(), enter: vi.fn(() => true) }))
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: mocks.api }))
// Entering the diary reloads the page; here it is only recorded.
vi.mock('./managed-mode.js', async importOriginal => ({ ...(await importOriginal()), enterManagedMode: mocks.enter }))

import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import TrainerManaged from './TrainerManaged.jsx'
import { EXDB } from '../../lib/exercises.ts'

const exId = EXDB.find(e => e.bp !== 'cardio' && e.tg && !e.hd).id
const mounted = []
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
const click = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
function mount(path) {
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host); mounted.push(root)
  act(() => root.render(<MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/trainer/m/:linkId" element={<TrainerManaged />} /><Route path="*" element={<b>elsewhere</b>} /></Routes></MemoryRouter>))
  return host
}
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(text))

const DIARY = (over = {}) => ({ linkId: 'link-mmmm-1', name: 'Мама', note: 'колено', managed: true, rev: 4, data: {
  unit: 'kg', weekStart: 1, customEx: [], customMeasurements: [], measurementEnabled: null,
  workouts: [{ id: 'w1', d: '2026-10-20', name: 'Ноги', start: 1, end: 3600001, entries: [{ id: exId, sets: [{ done: true, w: 40, r: 10 }] }] }],
  bodyweight: [{ d: '2026-10-19', w: 70 }], measurements: [{ d: '2026-10-19', waist: 80 }], ...over } })

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  mocks.api.mockReset(); mocks.enter.mockClear(); mocks.enter.mockImplementation(() => true); localStorage.clear()
  useUI.setState({ sheets: [], toastMsg: '' })
  document.body.innerHTML = ''
})
afterEach(() => { act(() => { mounted.splice(0).forEach(r => r.unmount()) }) })

const route = table => (path, init) => {
  const key = (init?.method || 'GET') + ' ' + path
  const hit = Object.entries(table).find(([k]) => key === k || key.startsWith(k))
  if (!hit) return Promise.reject(Object.assign(new Error('nope'), { status: 404 }))
  const v = typeof hit[1] === 'function' ? hit[1](init) : hit[1]
  return v instanceof Error ? Promise.reject(v) : Promise.resolve(v)
}

describe('the data of a managed client', () => {
  const table = extra => ({ 'GET /api/trainer/managed/link-mmmm-1': DIARY(), ...extra })

  it('shows the note and what the diary holds, opens it in the app, and keeps it out of the own store and storage of the trainer', async () => {
    const before = JSON.stringify(useStore.getState().S)
    mocks.api.mockImplementation(route(table()))
    const host = mount('/trainer/m/link-mmmm-1')
    await flush()
    expect(host.textContent).toContain('Мама')
    expect(host.textContent).toContain('колено')
    expect(host.textContent).toContain('1 трен., 1 взвеш., 1 замеров')
    // Nothing is recorded on this screen: the forms of the compact version are gone.
    expect(button(host, 'Записать тренировку')).toBeFalsy()
    expect(host.querySelector('input')).toBeNull()
    click(button(host, 'Открыть дневник'))
    expect(mocks.enter).toHaveBeenCalledWith('link-mmmm-1', 'Мама', expect.any(String), window, { from: '/trainer/clients' })
    expect(JSON.stringify(useStore.getState().S)).toBe(before)
    expect(localStorage.length).toBe(0)
  })

  it('asks before deleting the client, and deletes only after the answer', async () => {
    const del = vi.fn(() => ({ ok: true }))
    mocks.api.mockImplementation(route(table({ 'DELETE /api/trainer/managed/link-mmmm-1': del })))
    const host = mount('/trainer/m/link-mmmm-1')
    await flush()
    click(button(host, 'Удалить подопечного'))
    expect(useUI.getState().sheets.length).toBe(1)
    expect(del).not.toHaveBeenCalled()
  })

  it('says so when the client is not the one of this trainer', async () => {
    mocks.api.mockImplementation(route({ 'GET /api/trainer/managed/link-mmmm-1': Object.assign(new Error('x'), { status: 404, data: { code: 'client-gone', error: 'Подопечный недоступен' } }) }))
    const host = mount('/trainer/m/link-mmmm-1')
    await flush()
    expect(host.querySelector('[role=alert]').textContent).toContain('недоступен')
    expect(host.textContent).not.toContain('Ноги')
  })
})

describe('plan compliance on the data screen of a client without Telegram', () => {
  const w = (planned, done) => ({ planned, done, workouts: done, pct: planned ? Math.round(done * 100 / planned) : null })
  it('shows the three tiles, and the schedule button when there is none, then reads the numbers again after it is saved', async () => {
    const none = { d7: w(0, 0), d30: w(0, 0), d90: w(0, 0), hasSchedule: false, lastWorkout: null, daysSinceLast: null, attention: null }
    const set = { d7: w(6, 5), d30: w(24, 12), d90: w(70, 50), hasSchedule: true, lastWorkout: '2026-11-01', daysSinceLast: 3, attention: null }
    let answer = { ...DIARY(), schedule: null, compliance: none }
    mocks.api.mockImplementation(route({ 'GET /api/trainer/managed/link-mmmm-1': () => answer }))
    const host = mount('/trainer/m/link-mmmm-1')
    await flush()
    const block = host.querySelector('[aria-label="Соблюдение плана"]')
    expect(block.textContent).toContain('Задайте расписание, чтобы видеть соблюдение плана')
    click([...block.querySelectorAll('button')].find(b => b.textContent === 'Задать расписание'))
    expect(useUI.getState().sheets.length).toBe(1)
    // Save a schedule in the sheet itself: the screen reads the numbers again.
    answer = { ...DIARY(), schedule: { days: [1, 3], time: '', remind: false }, compliance: set }
    mocks.api.mockImplementation(route({
      'PUT /api/trainer/links/link-mmmm-1/schedule': { schedule: { days: [1, 3], time: '', remind: false } },
      'GET /api/trainer/managed/link-mmmm-1': () => answer }))
    const sheetHost = document.createElement('div'); document.body.appendChild(sheetHost)
    const sheetRoot = createRoot(sheetHost); mounted.push(sheetRoot)
    act(() => sheetRoot.render(useUI.getState().sheets.at(-1).render(() => {})))
    click(sheetHost.querySelector('[aria-label="Понедельник"]'))
    click([...sheetHost.querySelectorAll('button')].find(b => b.textContent === 'Сохранить'))
    await flush(); await flush()
    const after = host.querySelector('[aria-label="Соблюдение плана"]')
    expect(after.textContent).toContain('83%'); expect(after.textContent).toContain('выполнено 12 из 24')
    expect(after.querySelectorAll('button')).toHaveLength(0)
  })
})
