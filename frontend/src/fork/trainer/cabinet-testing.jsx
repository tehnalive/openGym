// What the tests of the cabinet share: its pages on a memory router, the server's answers by "METHOD /path", and the open
// sheet drawn into a box of its own. Each test file mocks lib/api.js and managed-mode.js itself: opening a diary loads the
// page again, so in a test it is only recorded.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { expect, vi } from 'vitest'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { setNav } from '../../lib/nav.js'
import { resetCabinet } from './cabinet.js'
import TrainerCalendar from './TrainerCalendar.jsx'
import TrainerClients from './TrainerClients.jsx'
import TrainerTemplates from './TrainerTemplates.jsx'
import TrainerManaged from './TrainerManaged.jsx'
import TrainerClient from './TrainerClient.jsx'

let mounted = []
const draw = node => {
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host); mounted.push(root)
  act(() => root.render(node))
  return host
}

export const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
/** A press. On a row whose name is the button stretched over it (.tap-main), the press lands on that button. */
export const click = el => { expect(el, 'something to press').toBeTruthy(); act(() => { (el.matches('.tap-host') ? el.querySelector('button.tap-main') : el).dispatchEvent(new MouseEvent('click', { bubbles: true })) }) }
export const press = (el, key) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })) })
export const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
export const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text)
export const labelled = (host, text) => host.querySelector(`[aria-label="${text}"]`)
/** A row of a list, of a menu or of Settings by its first line. */
export const row = (host, title) => [...host.querySelectorAll('.item, .lrow')].find(x => x.querySelector('.tt, .lrow-t')?.textContent === title)
export const titles = host => [...host.querySelectorAll('.item .tt')].map(x => x.textContent)

/** Before each test: an empty device, and a trainer signed in. */
export function startCabinet() {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  document.body.innerHTML = ''; localStorage.clear(); sessionStorage.clear()
  useUI.setState({ sheets: [], toastMsg: '' })
  useStore.setState({ user: { id: 'coach-1', name: 'Ирина', trainer: true } })
  resetCabinet()
}
/** And after it. */
export function stopCabinet() { act(() => { mounted.forEach(r => r.unmount()) }); mounted = [] }

function Where() { setNav(useNavigate()); return <i data-testid="where">{useLocation().pathname}</i> }
export const where = host => host.querySelector('[data-testid=where]').textContent
/** A page of the cabinet, once the server has answered. */
export async function open(path = '/trainer') {
  const host = draw(<MemoryRouter initialEntries={[path]}><Where /><Routes>
    <Route path="/trainer" element={<TrainerCalendar />} /><Route path="/trainer/clients" element={<TrainerClients />} />
    <Route path="/trainer/templates" element={<TrainerTemplates />} /><Route path="/trainer/m/:linkId" element={<TrainerManaged />} />
    <Route path="/trainer/:linkId" element={<TrainerClient />} /><Route path="*" element={<b>elsewhere</b>} />
  </Routes></MemoryRouter>)
  await flush()
  return host
}
/** The sheet on top, drawn; closing it takes it off the pile as in the app. */
export function sheet() {
  const s = useUI.getState().sheets.at(-1)
  expect(s, 'a sheet is open').toBeTruthy()
  return draw(s.render(() => useUI.getState().closeSheet(s.id)))
}
export const sheets = () => useUI.getState().sheets.length
export const toasted = () => useUI.getState().toastMsg

export const refusal = (status, error, code = 'x') => Object.assign(new Error(code), { status, data: { code, error } })
/** The server by "METHOD /path" (the longest that fits): a value, an Error, or a function of the body. */
export const answers = table => (path, init) => {
  const key = (init?.method || 'GET') + ' ' + path
  const hit = Object.keys(table).filter(k => key.startsWith(k)).sort((a, b) => b.length - a.length)[0]
  if (!hit) return Promise.reject(refusal(404, 'нет такого адреса: ' + key))
  const v = typeof table[hit] === 'function' ? table[hit](init?.body ? JSON.parse(init.body) : undefined, path) : table[hit]
  return v instanceof Error ? Promise.reject(v) : Promise.resolve(v)
}
/** The bodies sent to "METHOD /path". */
export const sent = (api, method, path) => api.mock.calls.filter(([p, i]) => (i?.method || 'GET') === method && p.startsWith(path)).map(([, i]) => (i?.body ? JSON.parse(i.body) : undefined))

export const OPEN = { history: true, measures: true, stats: true }
export const me = (over = {}) => ({ consentVersion: 1, trainer: { enabled: true, limit: 5, clients: 3, invites: [], ...over }, asClient: null })
export const week = (days, time = '', more = {}) => ({ days, time, remind: false, ...more })
/** A client as the list has them; `managed: true` for one without Telegram. */
export const client = (linkId, name, over = {}) => ({ linkId, name, since: '2026-08-01T08:00:00Z', grants: OPEN, schedule: null, dates: {}, pause: null, trained: [], away: [], ...over })
/** What the count of the plan looks like. */
export const win = (planned, done, workouts = done) => ({ planned, done, workouts, pct: planned ? Math.round(done * 100 / planned) : null })
export const counted = (over = {}) => ({ d7: win(6, 5), d30: win(24, 20), d90: win(70, 50), hasSchedule: true, trained30: 20, lastWorkout: '2026-11-02', daysSinceLast: 3, attention: null, ...over })
/** The clock of these tests stands on Thursday, 5 November 2026, noon. `const stop = noon()` */
export function noon(at = '2026-11-05T12:00:00') { vi.useFakeTimers({ toFake: ['Date'], now: new Date(at) }); return () => vi.useRealTimers() }
