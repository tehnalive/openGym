// @vitest-environment happy-dom
// Which side of the app a trainer sees when it opens: the cabinet or the own diary, whichever was used last (shell.jsx).
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: vi.fn(() => new Promise(() => {})) }))
import { DEF, useStore } from '../../store/useStore.js'
import { useForkShell } from '../shell.jsx'
import { needsFirstRunOnboarding } from '../FirstRunOnboarding.jsx'

let host, root, go
function App() { useForkShell(); go = useNavigate(); return <i>{useLocation().pathname}</i> }
const start = at => { host = document.createElement('div'); root = createRoot(host); act(() => root.render(<MemoryRouter initialEntries={[at]}><App /></MemoryRouter>)) }
const close = () => act(() => root.unmount())
const at = () => host.querySelector('i').textContent
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear(); window.history.replaceState(null, '', '/')
  useStore.setState({ user: { id: 'coach-1', name: 'Ирина', trainer: true }, telegram: { status: 'ready' }, ready: true, S: { ...structuredClone(DEF), firstRunVersion: 1 } })
})
afterEach(close)

describe('the side the app opens on', () => {
  it('is the one used last', () => {
    expect(needsFirstRunOnboarding(useStore.getState().S)).toBe(false)
    start('/home'); expect(at()).toBe('/home')
    act(() => go('/trainer/clients')); close()
    start('/home'); expect(at()).toBe('/trainer')
    act(() => go('/home')); expect(at()).toBe('/home'); close()
    start('/'); expect(at()).toBe('/')
  })
  it('gives way to an address that names a page, and to coming back from a client\'s diary to the own one', () => {
    localStorage.setItem('gym_trainer_side', 'cabinet')
    start('/stats'); expect(at()).toBe('/stats'); close()
    localStorage.setItem('gym_trainer_side', 'cabinet')
    window.history.replaceState(null, '', '/?m=out')
    start('/home'); expect(at()).toBe('/home')
  })
  it('knows Telegram\'s own launch address for a start', () => {
    localStorage.setItem('gym_trainer_side', 'cabinet')
    start('/tgWebAppData=x'); expect(at()).toBe('/trainer')
  })
  it('is nobody\'s business who is not a trainer', () => {
    localStorage.setItem('gym_trainer_side', 'cabinet')
    useStore.setState({ user: { id: 'u1', name: 'Аня' } })
    start('/home'); expect(at()).toBe('/home')
  })
})
