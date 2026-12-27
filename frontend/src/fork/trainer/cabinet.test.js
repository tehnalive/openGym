// @vitest-environment happy-dom
// The list behind all the screens of the cabinet: whose it is, which answer counts, what of it stays in the tab.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: mocks.api }))

import { useStore } from '../../store/useStore.js'
import { lastList, loadCabinet, patchClient, resetCabinet, useCabinet } from './cabinet.js'

const as = id => useStore.setState({ user: id ? { id, name: 'x', trainer: true } : null })
const names = () => useCabinet.getState().clients?.map(c => c.name) ?? null
const server = (clients, enabled = true) => mocks.api.mockImplementation(path => (path === '/api/trainer/me'
  ? Promise.resolve({ trainer: { enabled, limit: 5, invites: [] } })
  : enabled ? Promise.resolve({ clients, archived: [] }) : Promise.reject(Object.assign(new Error('x'), { status: 403, data: { error: 'нет' } }))))
beforeEach(() => { sessionStorage.clear(); mocks.api.mockReset(); resetCabinet(); as('coach-1') })

describe('the cabinet\'s list', () => {
  it('is kept in the tab, and drawn from there at once after a page load, for the same profile only', async () => {
    server([{ linkId: 'a', name: 'Аня' }])
    await loadCabinet()
    expect([names(), lastList().clients[0].name]).toEqual([['Аня'], 'Аня'])
    resetCabinet(); mocks.api.mockReturnValue(new Promise(() => {}))
    loadCabinet(); expect(names()).toEqual(['Аня'])
    resetCabinet(); as('coach-2')
    loadCabinet(); expect(names()).toBeNull()
  })

  it('takes the newest answer: an older one that comes late is dropped', async () => {
    const waiting = []
    mocks.api.mockImplementation(path => (path === '/api/trainer/me' ? Promise.resolve({ trainer: { enabled: true } }) : new Promise(r => waiting.push(r))))
    const first = loadCabinet(), second = loadCabinet()
    waiting[1]({ clients: [{ linkId: 'a', name: 'новый' }] }); await second
    waiting[0]({ clients: [{ linkId: 'a', name: 'старый' }] }); await first
    expect(names()).toEqual(['новый'])
  })

  it('shows a change of one client at once, and keeps it', async () => {
    server([{ linkId: 'a', name: 'Аня', dates: {} }, { linkId: 'b', name: 'Боря', dates: {} }])
    await loadCabinet()
    patchClient('b', { dates: { '2026-11-05': null } })
    expect(useCabinet.getState().clients.map(c => c.dates)).toEqual([{}, { '2026-11-05': null }])
    expect(lastList().clients[1].dates).toEqual({ '2026-11-05': null })
  })

  it('the copy of a diary leaves the device with the client, never one of another account', async () => {
    const kept = () => Object.keys(localStorage).filter(k => k.startsWith('m:')).sort()
    for (const id of ['a', 'b', 'c', 'other']) localStorage.setItem(`m:${id}:gym_state_v1`, '{}')
    server([{ linkId: 'a' }, { linkId: 'b' }, { linkId: 'c' }]); await loadCabinet()
    expect(kept()).toHaveLength(4)
    mocks.api.mockImplementation(async path => (path === '/api/trainer/me' ? { trainer: { enabled: true } } : { clients: [{ linkId: 'a' }], archived: [{ linkId: 'b', managed: true }, { linkId: 'c', managed: false }] }))
    await loadCabinet()
    expect(kept()).toEqual(['m:a:gym_state_v1', 'm:b:gym_state_v1', 'm:other:gym_state_v1'])
    as('coach-2'); server([]); await loadCabinet()
    expect(kept()).toHaveLength(3)
    localStorage.clear()
  })

  it('goes with the role, and never while nobody is signed in', async () => {
    server([{ linkId: 'a', name: 'Аня' }]); await loadCabinet()
    server([], false); await loadCabinet()
    expect([useCabinet.getState().me, names(), lastList()]).toEqual([{ enabled: false }, null, null])
    mocks.api.mockClear(); as(null); await loadCabinet()
    expect(mocks.api).not.toHaveBeenCalled()
  })

  it('keeps the list when the server is not reached, and says so; a broken copy is no copy', async () => {
    server([{ linkId: 'a', name: 'Аня' }]); await loadCabinet()
    mocks.api.mockRejectedValue(new Error('network')); await loadCabinet()
    expect([names(), useCabinet.getState().error]).toEqual([['Аня'], 'Не получилось. Проверьте соединение и повторите.'])
    for (const bad of ['{', 'null', '{"clients":{}}']) { sessionStorage.setItem('gym_as_list', bad); expect(lastList()).toBeNull() }
  })
})
