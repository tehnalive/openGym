// @vitest-environment happy-dom
// The bar over a client's diary: whose it is, the way to any other, the way out; and starting a workout from the cabinet.
import React, { act } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ info: null, start: false, leave: vi.fn(), enter: vi.fn(() => true), enterRo: vi.fn(() => true) }))
vi.mock('./managed-mode.js', async importOriginal => ({
  ...(await importOriginal()),
  isManagedMode: () => !!mocks.info, isReadonlyMode: () => mocks.info?.kind === 'readonly', managedInfo: () => mocks.info,
  takeStart: () => { const s = mocks.start; mocks.start = false; return s },
  leaveManagedMode: mocks.leave, enterManagedMode: mocks.enter, enterReadonlyMode: mocks.enterRo,
}))

import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import ManagedBar, { leaveManagedDiary, openManagedDiary } from './ManagedBar.jsx'
import TabBar from '../../components/TabBar.jsx'
import { button, click, client, flush, noon, row, sheet, sheets, stopCabinet, titles, week } from './cabinet-testing.jsx'

const stopClock = noon()   // Thursday, 5 November 2026
afterAll(stopClock)
const MAMA = { id: 'link-mama-01', name: 'Мама', kind: 'managed', lang: 'ru', from: '/trainer/clients' }
const CLIENTS = [
  client('link-anna-01', 'Анна'), client('link-mama-01', 'Мама', { managed: true, schedule: week([4], '18:30') }),
  client('link-oleg-01', 'Олег', { managed: true, schedule: week([4], '10:00') }), client('link-yura-01', 'Юра', { managed: true }),
]
const mounted = []
function mount(node) {
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host); mounted.push(root)
  act(() => root.render(<MemoryRouter>{node}</MemoryRouter>))
  return host
}
let push, owed
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  mocks.info = MAMA; mocks.start = false
  mocks.leave.mockReset(); mocks.enter.mockClear(); mocks.enterRo.mockClear()
  localStorage.clear(); sessionStorage.setItem('gym_as_list', JSON.stringify({ uid: 'coach-1', clients: CLIENTS }))
  useUI.setState({ sheets: [], toastMsg: '' })
  push = vi.fn(async () => {}); owed = false
  useStore.setState(s => ({ pushState: push, unsyncedChanges: () => ({ owed, count: 0 }), user: { id: 'managed-link-mama-01', name: 'Мама' }, ready: false, sync: null, S: { ...s.S, active: null } }))
  document.body.innerHTML = ''
})
afterEach(() => { act(() => { mounted.splice(0).forEach(r => r.unmount()) }); stopCabinet() })

describe('the bar over a client\'s diary', () => {
  it('says whose diary it is, takes the room it needs, and tells the styles', () => {
    const host = mount(<ManagedBar />)
    expect(host.querySelector('.managed-bar strong').textContent).toBe('Мама')
    expect(document.documentElement.style.getPropertyValue('--conn')).not.toBe('')
    expect(document.documentElement.dataset.diary).toBe('managed')
    act(() => { mounted.splice(0).forEach(r => r.unmount()) })
    expect([document.documentElement.dataset.diary, document.documentElement.style.getPropertyValue('--conn')]).toEqual([undefined, ''])
  })

  it('says what is not saved, and that a Telegram client\'s diary is only read', () => {
    const host = mount(<ManagedBar />), status = () => host.querySelector('[role=status]').textContent
    expect(status()).toBe('')
    act(() => useStore.setState({ sync: { status: 'pending' } })); expect(status()).toBe('Сохраняется…')
    act(() => useStore.setState({ sync: { status: 'pending', offline: true } })); expect(status()).toBe('Нет связи, данные на устройстве')
    mocks.info = { ...MAMA, kind: 'readonly' }
    act(() => useStore.setState({ sync: null })); expect(status()).toBe('Только чтение')
  })
})

describe('from one diary to another', () => {
  const list = () => { click(mount(<ManagedBar />).querySelector('.managed-bar')); return sheet() }

  it('lists who trains now, then today\'s by the clock, then the others by name', () => {
    localStorage.setItem('m:link-yura-01:gym_state_v1', JSON.stringify({ active: { start: Date.now() - 1000, entries: [] } }))
    const s = list()
    expect(titles(s)).toEqual(['Юра', 'Олег', 'Мама', 'Анна', 'Кабинет тренера', 'Мой дневник'])
    expect(row(s, 'Юра').textContent).toContain('Идёт тренировка'); expect(row(s, 'Олег').textContent).toContain('Сегодня в 10:00')
    expect(row(s, 'Анна').textContent).toContain('Только чтение')
  })

  it('opens the chosen one in the same language, to come back to the same page of the cabinet; the open one stays', async () => {
    const s = list()
    click(row(s, 'Мама')); await flush(); expect(mocks.enter).not.toHaveBeenCalled()
    click(row(s, 'Олег')); await flush()
    expect(mocks.enter).toHaveBeenCalledWith('link-oleg-01', 'Олег', 'ru', window, { from: '/trainer/clients' })
    click(row(s, 'Анна')); await flush()
    expect(mocks.enterRo).toHaveBeenCalledWith('link-anna-01', 'Анна', 'ru', CLIENTS[0].grants, window, { from: '/trainer/clients' })
  })

  it('leads to the cabinet and to the own diary, also when the list is gone', async () => {
    sessionStorage.clear()
    const s = list()
    expect(titles(s)).toEqual(['Кабинет тренера', 'Мой дневник'])
    click(row(s, 'Кабинет тренера')); await flush(); expect(mocks.leave).toHaveBeenLastCalledWith()
    click(row(s, 'Мой дневник')); await flush(); expect(mocks.leave).toHaveBeenLastCalledWith('', window, '/home')
  })
})

describe('leaving', () => {
  it('goes at once when nothing is owed, a running workout or not: it stays in this diary', async () => {
    useStore.setState(s => ({ S: { ...s.S, active: { start: Date.now(), entries: [] } } }))
    await act(async () => { await leaveManagedDiary() })
    expect(mocks.leave).toHaveBeenCalledTimes(1); expect(push).not.toHaveBeenCalled(); expect(sheets()).toBe(0)
  })

  it('sends what is owed first', async () => {
    owed = true; push.mockImplementation(async () => { owed = false })
    await act(async () => { await leaveManagedDiary() })
    expect(push).toHaveBeenCalledTimes(1); expect(mocks.leave).toHaveBeenCalledTimes(1); expect(sheets()).toBe(0)
  })

  it('does not leave quietly with changes that did not reach the server', async () => {
    owed = true
    await act(async () => { await leaveManagedDiary() })
    expect(push).toHaveBeenCalledTimes(1); expect(mocks.leave).not.toHaveBeenCalled()
    click(button(sheet(), 'Выйти')); await flush()
    expect(mocks.leave).toHaveBeenCalledTimes(1)
  })

  it('has nothing to send from a diary that is only read', async () => {
    mocks.info = { ...MAMA, kind: 'readonly' }; owed = true
    await act(async () => { await leaveManagedDiary() })
    expect(push).not.toHaveBeenCalled(); expect(mocks.leave).toHaveBeenCalledTimes(1)
  })
})

describe('opened to start a workout', () => {
  it('presses the app\'s own Start once the diary is here, and only once', async () => {
    mocks.start = true
    const pressed = vi.fn()
    const host = mount(<><ManagedBar /><TabBar onStart={() => {}} /></>)
    host.querySelector('#tabbar .start').addEventListener('click', pressed)
    await flush(); expect(pressed).not.toHaveBeenCalled()
    act(() => useStore.setState({ ready: true })); await flush()
    expect(pressed).toHaveBeenCalledTimes(1)
    act(() => useStore.setState({ ready: false })); act(() => useStore.setState({ ready: true })); await flush()
    expect(pressed).toHaveBeenCalledTimes(1)
  })
})

describe('opening a diary from the cabinet', () => {
  it('carries the language the app of the trainer speaks now, not a stored default', () => {
    mocks.info = null
    useStore.setState(s => ({ S: { ...s.S, lang: 'ru', langAuto: false }, config: null }))
    expect(openManagedDiary('link-mama-01', 'Мама', { from: '/trainer' })).toBe(true)
    expect(mocks.enter).toHaveBeenCalledWith('link-mama-01', 'Мама', 'ru', window, { from: '/trainer' })
  })
})

describe('the tab bar in a client\'s diary', () => {
  it('has no exercise library, and ends with the way back', async () => {
    const host = mount(<TabBar onStart={() => {}} />)
    const labels = [...host.querySelectorAll('#tabbar button')].map(b => b.textContent.trim())
    expect(labels.some(l => /Exercises/i.test(l))).toBe(false)
    expect(labels.at(-1)).toBe('Кабинет')
    click(button(host, 'Кабинет')); await flush()
    expect(mocks.leave).toHaveBeenCalledTimes(1)
  })
})
