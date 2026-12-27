// @vitest-environment happy-dom
// The role in Settings: switched on in a sheet with the 18+ box, off after a question.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

const mocks = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: mocks.api }))

import { useStore } from '../../store/useStore.js'
import { setNav } from '../../lib/nav.js'
import TrainerSettings from './TrainerSettings.jsx'
import { answers, button, click, flush, labelled, refusal, row, sent, sheet, sheets, startCabinet, stopCabinet, toasted } from './cabinet-testing.jsx'

let root, host
const went = vi.fn()
const open = async () => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => root.render(<TrainerSettings />)); await flush() }
beforeEach(() => { startCabinet(); mocks.api.mockReset(); went.mockReset(); setNav(went); useStore.setState({ user: { id: 'u1', name: 'Ирина' } }) })
afterEach(() => { act(() => root.unmount()); stopCabinet() })
const off = { consentVersion: 1, trainer: { enabled: false, limit: 5, invites: [] }, asClient: null }

describe('the trainer\'s role', () => {
  it('needs the 18+ box, then the cabinet opens and the tab bar knows', async () => {
    mocks.api.mockImplementation(answers({ 'GET /api/trainer/me': off, 'PUT /api/trainer/me': { ok: true } }))
    await open()
    click(row(host, 'Стать тренером'))
    const s = sheet()
    expect(button(s, 'Включить').disabled).toBe(true)
    click(labelled(s, 'Мне есть 18 лет')); click(button(s, 'Включить')); await flush(); await flush()
    expect(sent(mocks.api, 'PUT', '/api/trainer/me')).toEqual([{ enabled: true, ageConfirmed: true }])
    expect(useStore.getState().user.trainer).toBe(true)
    expect([went.mock.calls.at(-1)?.[0], sheets()]).toEqual(['/trainer', 0])
  })

  it('says a refusal in the sheet and changes nothing', async () => {
    mocks.api.mockImplementation(answers({ 'GET /api/trainer/me': off, 'PUT /api/trainer/me': refusal(503, 'Сервер занят') }))
    await open()
    click(row(host, 'Стать тренером'))
    const s = sheet()
    click(labelled(s, 'Мне есть 18 лет')); click(button(s, 'Включить')); await flush()
    expect(s.querySelector('[role=alert]').textContent).toBe('Сервер занят')
    expect(useStore.getState().user.trainer).toBeFalsy(); expect(went).not.toHaveBeenCalled()
  })

  it('leads into the cabinet once on, and goes off only after a question', async () => {
    useStore.setState({ user: { id: 'u1', name: 'Ирина', trainer: true } })
    mocks.api.mockImplementation(answers({ 'GET /api/trainer/me': { ...off, trainer: { enabled: true, limit: 5, clients: 2, invites: [] } }, 'PUT /api/trainer/me': { ok: true } }))
    await open()
    expect(row(host, 'Кабинет тренера').textContent).toContain('Подопечных: 2 из 5')
    click(row(host, 'Кабинет тренера')); expect(went.mock.calls.at(-1)[0]).toBe('/trainer')
    click(row(host, 'Выключить режим тренера'))
    expect(sent(mocks.api, 'PUT', '/')).toEqual([])
    click(button(sheet(), 'Выключить')); await flush()
    expect(sent(mocks.api, 'PUT', '/api/trainer/me')).toEqual([{ enabled: false }])
    expect([useStore.getState().user.trainer, toasted()]).toEqual([false, 'Режим тренера выключен'])
  })
})
