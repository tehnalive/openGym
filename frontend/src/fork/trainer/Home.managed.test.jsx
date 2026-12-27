// @vitest-environment happy-dom
// In a client's diary opened by the trainer (fork/trainer/managed-mode.js) Home must not greet the client's name as if it
// were the reader's: the name stands in the bar above, Home says the day and the trainer's own note about the client.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { useStore } from '../../store/useStore.js'
import Home from '../../views/Home.jsx'
import { isoOf, longDateText } from './calendar.js'

const mode = vi.hoisted(() => ({ on: true }))
vi.mock('./managed-mode.js', async importOriginal => ({ ...(await importOriginal()), isManagedMode: () => mode.on, managedInfo: () => ({ id: 'link-dima-01', name: 'Дима', kind: 'managed' }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('../../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), bwSheet: vi.fn(), goalSheet: vi.fn(), dayOverrideSheet: vi.fn(),
  calendarSheet: vi.fn(), startFlow: vi.fn(), bwDeltaColor: () => '', weighInsSheet: vi.fn(),
}))

let host, root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  useStore.setState({ user: { id: 'managed-x', name: 'Дима' } })
})
afterEach(() => { act(() => root.unmount()); host.remove(); mode.on = true; sessionStorage.clear() })

describe('Home in a client\'s diary', () => {
  const sub = () => [...host.querySelectorAll('.hdr .sub')].map(x => x.textContent)
  it('says the day, with no greeting; the trainer\'s note is under it', () => {
    sessionStorage.setItem('gym_as_list', JSON.stringify({ uid: 'coach-1', clients: [{ linkId: 'link-dima-01', name: 'Дима', note: 'Колено, без прыжков' }, { linkId: 'link-olya-01', name: 'Оля', note: 'чужая' }] }))
    act(() => root.render(<Home />))
    expect(host.querySelector('.hdr h1').textContent).toBe('Сегодня')
    expect(host.querySelector('.hdr').textContent).not.toMatch(/Hi|Привет/)
    expect(sub()).toEqual([longDateText(isoOf(new Date())), 'Колено, без прыжков'])
  })

  it('has no note when the trainer wrote none, or the list is not there', () => {
    sessionStorage.clear()
    act(() => root.render(<Home />))
    expect(sub()).toEqual([longDateText(isoOf(new Date()))])
  })

  it('keeps the ordinary greeting everywhere else', () => {
    mode.on = false
    act(() => root.render(<Home />))
    expect(host.querySelector('.hdr h1').textContent).toBe('Hi Дима')
  })
})
