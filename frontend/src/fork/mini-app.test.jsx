// @vitest-environment happy-dom
// openGym's own screens as a person sees them in Telegram: what the hooks put in and what they leave out. The store is
// the real one; only the server is not.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', async original => ({ ...await original(), api: vi.fn(async () => ({})), beacon: vi.fn() }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let useStore, useUI, clone, DEF, screens
beforeAll(async () => {
  vi.resetModules()
  vi.stubEnv('VITE_APP_NAME', 'Жимолость')
  window.Telegram = { WebApp: { initData: 'signed', ready() {}, expand() {}, onEvent() {}, offEvent() {} } }
  await import('./setup.js')   // first of all, as in main.jsx
  ;({ useStore, DEF, clone } = await import('../store/useStore.js'))
  ;({ useUI } = await import('../store/useUI.js'))
  screens = {
    Settings: (await import('../views/Settings.jsx')).default,
    Stats: (await import('../views/Stats.jsx')).default,
    Plan: (await import('../views/Plan.jsx')).default,
  }
}, 60000)   // whole screens load here, which takes longer than the usual 10 s beside the other jobs of fork:check
afterAll(() => { vi.unstubAllEnvs(); delete window.Telegram })

let root, host
const copy = x => (clone ? clone(x) : structuredClone(x))
const person = over => ({ id: 'k3v9q0x2mz7a', name: 'texno_liv', admin: false, ...over })
async function show(el, { user = person(), S = {}, config = {} } = {}) {
  useStore.setState({ telegram: { status: 'ready', message: '' }, user, ready: true, config, S: { ...copy(DEF), ...S } })
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  await act(async () => root.render(<MemoryRouter>{el}</MemoryRouter>))
  return host
}
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); root = host = null; localStorage.clear(); vi.restoreAllMocks() })
const rows = () => [...host.querySelectorAll('.lrow-t')].map(r => r.textContent)

describe('Settings', () => {
  it('About names the app, what it is made from, where its source is and whose the pictures are', async () => {
    const page = await show(<screens.Settings page="about" />)
    expect(page.textContent).toContain('Жимолость v' + __APP_VERSION__)
    expect(page.textContent).toContain('Сервис создан на основе openGym')
    expect(page.textContent).toContain('Exercise media © Aliaksandr Makatserchyk')
    expect(page.querySelector('a[href^="https://github.com/tehnalive/openGym"]')).not.toBeNull()
  })

  it('About sends nobody to the APK, the install tips, the donations or the bug form of openGym', async () => {
    const page = await show(<screens.Settings page="about" />)
    expect(rows().length).toBeGreaterThan(3)
    expect(page.textContent).not.toMatch(/Android app|APK|Safari|Home Screen|Report a problem/)
    expect(page.innerHTML).not.toMatch(/buymeacoffee|ko-fi\.com|github\.com\/sponsors|#download|issues\/new/)
  })

  it('seven quick taps on the version switch the keyboard diagnostics', async () => {
    const page = await show(<screens.Settings page="about" />)
    const { kbDebugOn } = await import('./kb-debug.js')
    const version = [...page.querySelectorAll('button')].find(b => b.textContent.includes('v' + __APP_VERSION__))
    for (let i = 0; i < 6; i++) await act(async () => version.click())
    expect(kbDebugOn()).toBe(false)
    await act(async () => version.click())
    expect(kbDebugOn()).toBe(true)
  })

  it('Account has no sign-out, passkey, password or pairing, which a Telegram profile does not have', async () => {
    const page = await show(<screens.Settings page="account" />)
    expect(page.textContent).not.toMatch(/passkey|password|Sign out|Sign in|Pair/i)
  })

  it('the admin dashboard follows the role the server gave, not the name', async () => {
    expect((await show(<screens.Settings page="account" />)).textContent).not.toContain('Admin dashboard')
    await act(async () => root.unmount()); host.remove()
    expect((await show(<screens.Settings page="account" />, { user: person({ admin: true }) })).textContent).toContain('Admin dashboard')
  })

  it('the search leads only to rows that are there', async () => {
    const { searchSettings, SEARCH, PAGES, PAGE_IDS, pageVisible } = await import('../views/settings-pages.js')
    const ctx = { telegram: true, user: person({ admin: true }), S: copy(DEF), wakeOK: true, desktopWeb: true, installTip: true, webauthn: true, synced: true }
    const lost = []
    for (const id of PAGE_IDS.filter(p => pageVisible(PAGES[p].parent || p, ctx) && pageVisible(p, ctx))) {
      const page = await show(<screens.Settings page={id} />, { user: ctx.user })
      for (const e of SEARCH) if (e.page === id && (!e.when || e.when(ctx)) && !page.textContent.includes(e.title)) lost.push(id + ': ' + e.title)
      await act(async () => root.unmount()); host.remove(); root = null
    }
    // Red after an update of openGym: a new row of its own that a Telegram profile does not get. Name it in NOT_HERE
    // (settings.jsx), or let the page show it.
    expect(lost).toEqual([])
    expect(searchSettings('swipe', ctx, s => s)[0].title).toBe('Swipe actions')
    for (const q of ['home screen', 'install', 'subscription', 'report a problem', 'passkey', 'sign out'])
      expect(searchSettings(q, ctx, s => s).map(h => h.title), q).toEqual([])
  }, 20000)
})

describe('the other screens', () => {
  it('Stats has body measurements and no progress photos', async () => {
    await show(<screens.Stats />)
    expect(rows()).toContain('Body measurements')
    expect(rows()).not.toContain('Progress photos')
  })

  it('the check-in reminder asks for no photos', async () => {
    const { reminderKeys } = await import('../components/CheckinReminder.jsx')
    expect(reminderKeys(copy(DEF))).toContain('weight')
    expect(reminderKeys(copy(DEF))).not.toContain('photos')
  })

  it('the Plan menu can send the plan to a Telegram chat', async () => {
    const page = await show(<screens.Plan />, { S: { routines: [{ id: 'a', name: 'A', ex: [{ id: '0025' }] }] } })
    const open = vi.spyOn(useUI.getState(), 'openSheet').mockImplementation(render => { const el = render(() => {}); sheet = el })
    let sheet = null
    await act(async () => page.querySelector('button[aria-label="Plan options"]').click())
    expect(open).toHaveBeenCalled()
    const box = document.createElement('div'); const r = createRoot(box)
    await act(async () => r.render(<MemoryRouter>{sheet}</MemoryRouter>))
    expect(box.textContent).toContain('Поделиться в Telegram')
    await act(async () => r.unmount())
  })

  it('signing in again after the session ended goes through Telegram, with no sheet that asks for a password', async () => {
    const { signInAgain } = await import('../components/ServerSync.jsx')
    const openSheet = vi.spyOn(useUI.getState(), 'openSheet')
    const bootTelegram = vi.fn()
    useStore.setState({ bootTelegram })
    signInAgain()
    expect(bootTelegram).toHaveBeenCalledWith({ again: true })
    expect(openSheet).not.toHaveBeenCalled()
  })
})
