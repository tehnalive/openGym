// @vitest-environment happy-dom
// Pause and archive of a client (TG14): the client's settings screens, and "my trainer" on the client's side. The archive in
// the list is in TrainerClients.test.jsx.
import React, { act } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: mocks.api }))

import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import TrainerManaged from './TrainerManaged.jsx'
import TrainerClient from './TrainerClient.jsx'
import TrainerSettings from './TrainerSettings.jsx'
import { ARCHIVE_CONFIRM } from './TrainerLifecycle.jsx'
import { pauseUntil, pauseText } from './trainer.js'

const mounted = []
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
const click = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
function mount(path, el) {
  const host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host); mounted.push(root)
  const Where = () => <i data-testid="where">{useLocation().pathname}</i>
  act(() => root.render(<MemoryRouter initialEntries={[path]}><Where />
    {el || <Routes><Route path="/trainer/clients" element={<b>the list</b>} /><Route path="/trainer/m/:linkId" element={<TrainerManaged />} />
      <Route path="/trainer/:linkId" element={<TrainerClient />} /></Routes>}</MemoryRouter>))
  return host
}
const where = host => host.querySelector('[data-testid=where]').textContent
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(text))
/** Render the open confirmation and press its button. */
async function answer(confirmText) {
  const sheet = useUI.getState().sheets.at(-1)
  const dialog = document.createElement('div'); document.body.appendChild(dialog)
  const root = createRoot(dialog); mounted.push(root)
  act(() => root.render(sheet.render(() => {})))
  const text = dialog.textContent
  const b = [...dialog.querySelectorAll('button')].find(x => x.textContent.includes(confirmText))
  expect(b).toBeTruthy()
  click(b)
  await flush()
  return text
}

const route = table => (path, init) => {
  const key = (init?.method || 'GET') + ' ' + path
  const hit = Object.entries(table).find(([k]) => key === k || key.startsWith(k))
  if (!hit) return Promise.reject(Object.assign(new Error('nope'), { status: 404 }))
  const v = typeof hit[1] === 'function' ? hit[1](init) : hit[1]
  return v instanceof Error ? Promise.reject(v) : Promise.resolve(v)
}
const calls = (method, prefix) => mocks.api.mock.calls.filter(([p, i]) => (i?.method || 'GET') === method && p.startsWith(prefix))
const G = { history: true, measures: true, stats: true }
// The clock stands inside the pause below (it ends on 15 November 2026): without this the test expires with that date.
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-05T12:00:00') })
afterAll(() => { vi.useRealTimers() })

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  mocks.api.mockReset(); localStorage.clear()
  useUI.setState({ sheets: [], toastMsg: '' })
  document.body.innerHTML = ''
})
afterEach(() => { act(() => { mounted.splice(0).forEach(r => r.unmount()) }) })

describe('the settings of a client with Telegram', () => {
  const data = (over = {}) => ({ linkId: 'link-aaaa-1', name: 'Вася', since: '2026-10-01T00:00:00Z', grants: G, pause: null, data: { unit: 'kg', workouts: [], customEx: [] }, ...over })

  it('pauses with a reason and a preset, shows it, and lifts it', async () => {
    mocks.api.mockImplementation(route({
      'GET /api/trainer/clients/link-aaaa-1/data': data(),
      'PUT /api/trainer/links/link-aaaa-1/pause': init => ({ pause: { since: 'x', until: JSON.parse(init.body).until, reason: JSON.parse(init.body).reason } }),
      'DELETE /api/trainer/links/link-aaaa-1/pause': { pause: null },
    }))
    const host = mount('/trainer/link-aaaa-1')
    await flush()
    click(host.querySelector('[aria-label="Настройки"]'))
    const card = host.querySelector('[aria-label="Пауза"]')
    expect(card.textContent).not.toContain('Снять паузу')
    click(button(card, 'Травма'))
    click(button(card, '2 недели'))
    await flush()
    const put = calls('PUT', '/api/trainer/links/link-aaaa-1/pause')
    expect(put).toHaveLength(1)
    const body = JSON.parse(put[0][1].body)
    expect(body.until).toBe(pauseUntil(14)); expect(body.reason).toBe('Травма')
    expect(card.textContent).toContain(pauseText({ until: body.until, reason: 'Травма' }))
    click(button(card, 'Снять паузу'))
    await flush()
    expect(calls('DELETE', '/api/trainer/links/link-aaaa-1/pause')).toHaveLength(1)
    expect(card.textContent).not.toContain('Снять паузу')
  })

  it('sends no end for "Без срока" and no reason for "Без причины"', async () => {
    mocks.api.mockImplementation(route({ 'GET /api/trainer/clients/link-aaaa-1/data': data(), 'PUT /api/trainer/links/link-aaaa-1/pause': { pause: { since: 'x', until: null } } }))
    const host = mount('/trainer/link-aaaa-1')
    await flush()
    click(host.querySelector('[aria-label="Настройки"]'))
    click(button(host.querySelector('[aria-label="Пауза"]'), 'Без срока'))
    await flush()
    const body = JSON.parse(calls('PUT', '/api/trainer/links/link-aaaa-1/pause')[0][1].body)
    expect(body.until).toBeNull(); expect('reason' in body).toBe(false)
  })

  it('shows the pause the server already has, and the refusal of a change', async () => {
    mocks.api.mockImplementation(route({
      'GET /api/trainer/clients/link-aaaa-1/data': data({ pause: { since: 'x', until: '2026-12-01', reason: 'Отпуск' } }),
      'PUT /api/trainer/links/link-aaaa-1/pause': Object.assign(new Error('x'), { status: 400, data: { error: 'Пауза не может быть дольше года' } }),
    }))
    const host = mount('/trainer/link-aaaa-1')
    await flush()
    click(host.querySelector('[aria-label="Настройки"]'))
    const card = host.querySelector('[aria-label="Пауза"]')
    expect(card.textContent).toMatch(/Пауза до 1 дек\.? · Отпуск/)
    expect(button(card, 'Снять паузу')).toBeTruthy()
    click(button(card, 'Месяц'))
    await flush()
    expect(card.querySelector('[role=alert]').textContent).toBe('Пауза не может быть дольше года')
  })

  it('archives only after a confirmation that says what happens, then goes back to the list', async () => {
    mocks.api.mockImplementation(route({
      'GET /api/trainer/clients/link-aaaa-1/data': data(),
      'POST /api/trainer/links/link-aaaa-1/archive': { ok: true, archivedAt: '2026-11-03T08:00:00Z' },
    }))
    const host = mount('/trainer/link-aaaa-1')
    await flush()
    click(host.querySelector('[aria-label="Настройки"]'))
    click(button(host, 'В архив'))
    expect(calls('POST', '/api/trainer/links/link-aaaa-1/archive')).toHaveLength(0)
    const text = await answer('В архив')
    expect(text).toContain(ARCHIVE_CONFIRM)
    expect(ARCHIVE_CONFIRM).toBe('Место освободится. Данные подопечного сохранятся, ваш доступ закроется до возврата из архива.')
    expect(calls('POST', '/api/trainer/links/link-aaaa-1/archive')).toHaveLength(1)
    await flush()
    expect(where(host)).toBe('/trainer/clients')
  })
})

describe('the data screen of a client without Telegram', () => {
  it('has the pause and the archive too', async () => {
    mocks.api.mockImplementation(route({
      'GET /api/trainer/managed/link-mmmm-1': { linkId: 'link-mmmm-1', name: 'Мама', note: '', managed: true, rev: 1, pause: { since: 'x', until: null }, data: { unit: 'kg', workouts: [], bodyweight: [], measurements: [] } },
      'POST /api/trainer/links/link-mmmm-1/archive': { ok: true },
    }))
    const host = mount('/trainer/m/link-mmmm-1')
    await flush()
    expect(host.querySelector('[aria-label="Пауза"]').textContent).toContain('Пауза.')
    expect(button(host, 'Снять паузу')).toBeTruthy()
    click(button(host, 'В архив'))
    await answer('В архив')
    expect(calls('POST', '/api/trainer/links/link-mmmm-1/archive')).toHaveLength(1)
    await flush()
    expect(where(host)).toBe('/trainer/clients')
  })
})

describe('"my trainer" on the client\'s side', () => {
  const asClient = over => ({ consentVersion: 1, trainer: { enabled: false, limit: 5 }, asClient: { linkId: 'link-zzzz-9', coachName: 'Ирина', grants: G, consentAt: '2026-10-01T00:00:00Z', status: 'active', ...over } })
  beforeEach(() => { useStore.setState({ user: { id: 'u1', name: 'Клиент' } }) })
  afterEach(() => { useStore.setState({ user: null }) })

  it('says the link is in the archive, and lets the client end it', async () => {
    mocks.api.mockImplementation(route({ 'GET /api/trainer/me': asClient({ status: 'archived' }), 'DELETE /api/trainer/links/link-zzzz-9': { ok: true } }))
    const host = mount('/settings', <TrainerSettings />)
    await flush()
    expect(host.textContent).toContain('Ирина')
    expect(host.textContent).toContain('Связь в архиве у тренера')
    expect(host.textContent).not.toContain('Открыто:')
    const end = [...host.querySelectorAll('[role=button], button, .lrow')].find(x => x.textContent.includes('Завершить связь'))
    expect(end).toBeTruthy()
    click(end)
    const text = await answer('Завершить')
    expect(text).toContain('в архив')
    expect(calls('DELETE', '/api/trainer/links/link-zzzz-9')).toHaveLength(1)
  })

  it('says there is a pause, without the reason', async () => {
    mocks.api.mockImplementation(route({ 'GET /api/trainer/me': asClient({ pause: { until: '2026-11-15' } }) }))
    const host = mount('/settings', <TrainerSettings />)
    await flush()
    expect(host.textContent).toMatch(/Пауза до 15 нояб\.? · Открыто:/)
    expect(host.textContent).toContain('Прекратить доступ')
  })

  it('shows nothing extra for an ordinary active link', async () => {
    mocks.api.mockImplementation(route({ 'GET /api/trainer/me': asClient({}) }))
    const host = mount('/settings', <TrainerSettings />)
    await flush()
    expect(host.textContent).not.toContain('Пауза'); expect(host.textContent).not.toContain('архиве')
  })
})

describe('review of the pause and archive screens', () => {
  it('takes the reason of the running pause as the chosen chip', async () => {
    const { default: ClientLifecycle } = await import('./TrainerLifecycle.jsx')
    const host = mount('/x', <ClientLifecycle linkId="link-aaaa-1" name="Вася" pause={{ since: '2026-11-01T00:00:00Z', until: '2026-11-15', reason: 'Травма' }} />)
    const chip = text => [...host.querySelectorAll('[aria-label="Причина паузы"] button')].find(b => b.textContent === text)
    expect(chip('Травма').getAttribute('aria-pressed')).toBe('true')
    expect(chip('Отпуск').getAttribute('aria-pressed')).toBe('false')
  })
})

describe('review: the tiles follow the pause, the chips read as written', () => {
  const WIN = (done, planned) => ({ pct: planned ? Math.round(100 * done / planned) : null, done, planned, workouts: done })
  const COMP = (n, extra = {}) => ({ hasSchedule: true, d7: WIN(n, 4), d30: WIN(n, 8), d90: WIN(n, 12), ...extra })
  const managed = comp => ({ linkId: 'link-mmmm-1', name: 'Мама', note: '', managed: true, rev: 1, pause: null, compliance: comp, data: { unit: 'kg', workouts: [], bodyweight: [], measurements: [] } })
  const tiles = host => [...host.querySelectorAll('[aria-label="Соблюдение плана"] [role=group]')].map(g => g.getAttribute('aria-label'))

  it('reads the numbers again after a pause and after lifting it, and the last answer wins over a late old one', async () => {
    const gets = []   // each read of the client waits for the test to answer it
    mocks.api.mockImplementation((path, init) => {
      const key = (init?.method || 'GET') + ' ' + path
      if (key === 'GET /api/trainer/managed/link-mmmm-1') return new Promise(r => gets.push(r))
      if (key.startsWith('PUT /api/trainer/links/link-mmmm-1/pause')) return Promise.resolve({ pause: { since: 'x', until: null, reason: 'Отпуск' } })
      if (key.startsWith('DELETE /api/trainer/links/link-mmmm-1/pause')) return Promise.resolve({ pause: null })
      return Promise.reject(Object.assign(new Error('nope'), { status: 404 }))
    })
    const host = mount('/trainer/m/link-mmmm-1')
    await flush()
    await act(async () => { gets[0](managed(COMP(1))); await new Promise(r => setTimeout(r, 0)) })
    expect(tiles(host)[0]).toContain('выполнено 1 из 4')
    // a pause: its own read is slow
    const card = () => host.querySelector('[aria-label="Пауза"]')
    click(button(card(), 'Отпуск')); click(button(card(), 'Без срока'))
    await flush()
    expect(gets).toHaveLength(2)
    // the pause is lifted while that read is still in flight; this read is quick
    click(button(card(), 'Снять паузу'))
    await flush()
    expect(gets).toHaveLength(3)
    await act(async () => { gets[2](managed(COMP(3))); await new Promise(r => setTimeout(r, 0)) })
    expect(tiles(host)[0]).toContain('выполнено 3 из 4')
    // the old answer comes late and is ignored
    await act(async () => { gets[1](managed(COMP(2, { }))); await new Promise(r => setTimeout(r, 0)) })
    expect(tiles(host)[0]).toContain('выполнено 3 из 4')
    expect(tiles(host)[1]).toContain('выполнено 3 из 8')
  })

  it('does the same on the screen of a client with Telegram', async () => {
    let n = 1
    mocks.api.mockImplementation(route({
      'GET /api/trainer/clients/link-aaaa-1/data': () => ({ linkId: 'link-aaaa-1', name: 'Вася', since: '2026-10-01T00:00:00Z', grants: G, pause: n === 2 ? { since: 'x', until: null } : null, compliance: COMP(n), data: { unit: 'kg', workouts: [], customEx: [] } }),
      'PUT /api/trainer/links/link-aaaa-1/pause': () => { n = 2; return { pause: { since: 'x', until: null } } },
      'DELETE /api/trainer/links/link-aaaa-1/pause': () => { n = 3; return { pause: null } },
    }))
    const host = mount('/trainer/link-aaaa-1')
    await flush()
    expect(tiles(host)[0]).toContain('выполнено 1 из 4')
    click(host.querySelector('[aria-label="Настройки"]'))
    click(button(host.querySelector('[aria-label="Пауза"]'), 'Без срока'))
    await flush()
    click(host.querySelector('[aria-label="Назад"]'))
    expect(tiles(host)[0]).toContain('выполнено 2 из 4')
    click(host.querySelector('[aria-label="Настройки"]'))
    click(button(host.querySelector('[aria-label="Пауза"]'), 'Снять паузу'))
    await flush()
    click(host.querySelector('[aria-label="Назад"]'))
    expect(tiles(host)[0]).toContain('выполнено 3 из 4')
  })

  it('wraps the chips, keeps the text as written, and forgets the reason after lifting the pause', async () => {
    mocks.api.mockImplementation(route({
      'GET /api/trainer/managed/link-mmmm-1': managed(COMP(1)),
      'PUT /api/trainer/links/link-mmmm-1/pause': { pause: { since: 'x', until: null, reason: 'Травма' } },
      'DELETE /api/trainer/links/link-mmmm-1/pause': { pause: null },
    }))
    const host = mount('/trainer/m/link-mmmm-1')
    await flush()
    const card = host.querySelector('[aria-label="Пауза"]')
    for (const g of card.querySelectorAll('.chips')) expect(g.classList.contains('wrap')).toBe(true)
    for (const c of card.querySelectorAll('.chip')) expect(c.classList.contains('nocap')).toBe(true)
    expect(button(card, 'Без причины')).toBeTruthy(); expect(button(card, '1 неделя')).toBeTruthy()
    click(button(card, 'Травма')); click(button(card, 'Без срока'))
    await flush()
    click(button(card, 'Снять паузу'))
    await flush()
    expect(button(card, 'Травма').getAttribute('aria-pressed')).toBe('false')
    expect(button(card, 'Без причины').getAttribute('aria-pressed')).toBe('true')
  })
})
