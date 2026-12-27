// @vitest-environment happy-dom
// Sessions held and the season ticket on the screens: what the trainer sees and what a press sends (section 19).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

const mocks = vi.hoisted(() => ({ api: vi.fn(), enter: vi.fn(() => true), enterRo: vi.fn(() => true) }))
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: mocks.api }))
vi.mock('./managed-mode.js', async importOriginal => ({ ...(await importOriginal()), enterManagedMode: mocks.enter, enterReadonlyMode: mocks.enterRo }))

import { useStore } from '../../store/useStore.js'
import { capturePendingShare, clearPendingDay, peekPendingDay } from '../plan-link.js'
import TrainerSettings from './TrainerSettings.jsx'
import TrainerDayGate from './TrainerDayGate.jsx'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { answers, button, click, client, flush, labelled, me, noon, open, refusal, row, sent, sheet, sheets, startCabinet, stopCabinet, titles, toasted, week } from './cabinet-testing.jsx'

const stopClock = noon('2026-11-05T19:00:00')   // Thursday evening
afterAll(stopClock)
beforeEach(() => { startCabinet(); mocks.api.mockReset(); clearPendingDay() })
afterEach(stopCabinet)

const PASS = { size: 10, used: 6, left: 4, ahead: 0, since: '2026-10-01', ask: true }
// Олег (Telegram) comes on Mondays and Thursdays at 18:00; Monday the 2nd is not marked.
const OLEG = client('link-oleg-01', 'Олег', { schedule: week([1, 4], '18:00'), visits: {}, pass: PASS, answers: {}, tell: false, quiet: false })
/** The server keeps the clients; a change answers as the API does and the next list has it. */
function server(first = [OLEG], more = {}) {
  let clients = first
  const set = (linkId, change) => { clients = clients.map(c => (c.linkId === linkId ? { ...c, ...change } : c)) }
  mocks.api.mockImplementation(answers({ 'GET /api/trainer/me': me(), 'GET /api/trainer/clients': () => ({ limit: 5, clients, archived: [] }), ...more }))
  return set
}
const marking = (set, pass) => body => { const out = { visits: body.mark ? { [body.date]: body.mark } : {}, pass }; set('link-oleg-01', out); return out }
const VISITS = '/api/trainer/links/link-oleg-01/visits'
const PASSES = '/api/trainer/links/link-oleg-01/pass'

describe('in the calendar', () => {
  it('asks after the hour, and one press marks it', async () => {
    const api = {}
    const set = server([OLEG], api)
    api['PUT ' + VISITS] = marking(set, { ...PASS, used: 7, left: 3 })
    server([OLEG], api)
    const host = await open()
    expect(row(host, 'Олег').textContent).toContain('Занятие было? · осталось 4 из 10')
    const yes = labelled(host, 'Занятие было: Олег')
    click(yes); click(yes)
    await flush(); await flush()
    expect(sent(mocks.api, 'PUT', VISITS)).toEqual([{ date: '2026-11-05', mark: 'came', tz: expect.any(String) }])
    expect(toasted()).toBe('Отмечено, осталось 3 из 10')
    expect(sheets()).toBe(0)   // the row underneath did not take the press
  })

  it('«Не было» with a ticket asks whether it is taken off; without one it is marked at once', async () => {
    server([OLEG], { ['PUT ' + VISITS]: b => ({ visits: { [b.date]: b.mark }, pass: PASS }) })
    let host = await open()
    click(labelled(host, 'Занятия не было: Олег'))
    const s = sheet()
    expect(titles(s)).toEqual(['Списать с абонемента', 'Не списывать'])
    expect(s.textContent).toContain('Осталось 4 из 10')
    expect(sent(mocks.api, 'PUT', VISITS)).toEqual([])
    click(row(s, 'Списать с абонемента')); await flush()
    expect(sent(mocks.api, 'PUT', VISITS)[0]).toMatchObject({ mark: 'burned' })
    expect(toasted()).toBe('Списано, осталось 4 из 10')

    stopCabinet(); startCabinet(); mocks.api.mockClear()
    server([{ ...OLEG, pass: null }], { ['PUT ' + VISITS]: b => ({ visits: { [b.date]: b.mark }, pass: null }) })
    host = await open()
    click(labelled(host, 'Занятия не было: Олег')); await flush()
    expect(sheets()).toBe(0)
    expect(sent(mocks.api, 'PUT', VISITS)[0]).toMatchObject({ mark: 'missed' })
  })

  it('a refusal is said and nothing changes', async () => {
    server([OLEG], { ['PUT ' + VISITS]: refusal(409, 'Абонемента нет, списывать нечего', 'no-pass') })
    const host = await open()
    click(labelled(host, 'Занятие было: Олег')); await flush()
    expect(toasted()).toBe('Абонемента нет, списывать нечего')
    expect(labelled(host, 'Занятие было: Олег').disabled).toBe(false)
  })

  it('words a mark, the client\'s answer and the last session', async () => {
    server([{ ...OLEG, pass: { ...PASS, used: 9, left: 1 }, answers: { '2026-11-09': 'no' }, visits: { '2026-11-02': 'burned' } }])
    const host = await open()
    click(host.querySelector('.tc-day[aria-label^="Понедельник, 2 ноября"]'))
    expect(row(host, 'Олег').textContent).toContain('Занятия не было, списано')
    click(labelled(host, 'Следующая неделя'))
    expect(row(host, 'Олег').textContent).toContain('не сможет')
  })

  it('reminds of unmarked days and leads to one', async () => {
    server()
    const host = await open()
    const late = host.querySelector('.tc-late .item')
    expect(late.textContent).toContain('Не отмечено занятий: 4')
    click(late)
    const s = sheet()
    click(s.querySelector('.item')); await flush()
    expect(host.querySelector('.tc-h h2').textContent).toBe('Четверг, 22 октября')
  })

  it('the sheet of a session marks it, ticks the present mark and leads to the ticket', async () => {
    server([{ ...OLEG, visits: { '2026-11-05': 'came' } }])
    const host = await open()
    click(row(host, 'Олег'))
    const s = sheet()
    expect(titles(s)).toEqual(['Открыть дневник', 'Занятие было', 'Не было, списать', 'Не было, не списывать', 'Абонемент', 'Обычное расписание'])
    expect(row(s, 'Занятие было').querySelector('.menu-on').className).toContain('is-on')
    click(row(s, 'Абонемент'))
    expect(sheet().querySelector('h3').textContent).toBe('Абонемент: Олег')
  })

  it('a day with a workout nobody counted: not ticked as held, and one press counts it', async () => {
    const set = [], api = { ['PUT ' + VISITS]: b => { set.push(b); return { visits: { [b.date]: b.mark }, pass: PASS } } }
    server([{ ...OLEG, trained: ['2026-11-05'] }], api)
    const host = await open()
    click(row(host, 'Олег'))
    const held = row(sheet(), 'Занятие было')
    expect(held.querySelector('.menu-on.is-on')).toBeNull()
    click(held); await flush()
    expect(set.map(b => b.mark)).toEqual(['came'])
  })

  it('says that a charged session comes back when the day is not counted', async () => {
    server([{ ...OLEG, visits: { '2026-11-02': 'burned' } }], { 'PUT /api/trainer/links/link-oleg-01/dates': () => ({ dates: { '2026-11-02': null }, visits: {}, pass: { ...PASS, left: 5, used: 5 } }) })
    const host = await open()
    click(host.querySelector('.tc-day[aria-label^="Понедельник, 2 ноября"]'))
    click(row(host, 'Олег'))
    for (const title of ['Перенести', 'Не считать пропуском']) expect(row(sheet(), title).textContent).toContain('Списанное занятие вернётся в абонемент')
    click(row(sheet(), 'Не считать пропуском')); await flush()
    expect(toasted()).toBe('Занятие вернулось в абонемент')
  })

  it('a server from before: no marks are asked for and nothing is said of a ticket', async () => {
    server([client('link-oleg-01', 'Олег', { schedule: week([1, 4], '18:00') })])
    let host = await open()
    expect(host.querySelector('.tc-mark')).toBeNull(); expect(host.querySelector('.tc-late')).toBeNull()
    click(row(host, 'Олег'))
    expect(titles(sheet())).not.toContain('Занятие было'); expect(titles(sheet())).not.toContain('Абонемент')
    stopCabinet(); startCabinet()
    server([client('link-oleg-01', 'Олег', { schedule: week([1, 4], '18:00') })])
    host = await open('/trainer/clients')
    expect(host.textContent).not.toMatch(/бонемент/)
  })

  it('opens on the day of the bot\'s link, once', async () => {
    capturePendingShare({ initData: 'start_param=d_20261112' })
    expect(peekPendingDay()).toBe('2026-11-12')
    server()
    const host = await open()
    expect(host.querySelector('.tc-h h2').textContent).toBe('Четверг, 12 ноября')
    expect(peekPendingDay()).toBeNull()
    capturePendingShare({ initData: 'start_param=d_20261112' })
    expect(peekPendingDay()).toBeNull()
  })
})

describe('the sheet of the ticket', () => {
  const opened = async (first, more) => {
    server([first], more)
    const host = await open('/trainer/clients')
    click(labelled(host, 'Действия: Олег'))
    click(row(sheet(), 'Абонемент'))
    return { host, s: sheet() }
  }

  it('starts one: the size, what is left of it', async () => {
    const { s } = await opened({ ...OLEG, pass: null }, { ['PUT ' + PASSES]: b => ({ visits: {}, pass: { ...PASS, size: b.size, used: b.size - b.left, left: b.left } }) })
    expect(button(s, 'Завести на 10 занятий')).toBeTruthy()
    click(button(s, '8')); click(labelled(s, 'Меньше: осталось'))
    click(button(s, 'Завести на 8 занятий')); await flush()
    expect(sent(mocks.api, 'PUT', PASSES)).toEqual([{ op: 'start', size: 8, left: 7, tz: expect.any(String) }])
    expect(toasted()).toBe('Абонемент заведён')
  })

  it('shows what is left, extends it once for a double press, and fixes the number', async () => {
    const { s } = await opened(OLEG, { ['PUT ' + PASSES]: b => ({ visits: {}, pass: b.op === 'add' ? { ...PASS, left: 14, ahead: 10 } : { ...PASS, left: b.left, used: 10 - b.left } }) })
    expect(s.querySelector('.pass-left').textContent).toBe('4из 10 осталось')
    expect(s.querySelectorAll('.pass-bar i')).toHaveLength(10)
    expect(s.querySelectorAll('.pass-bar i.on')).toHaveLength(4)
    click(button(s, 'Продлить'))
    expect(sent(mocks.api, 'PUT', PASSES)).toEqual([])   // the first press only asks how many
    click(button(s, '8')); click(button(s, 'Отмена')); click(button(s, 'Продлить'))
    const more = button(s, 'Продлить на 10 занятий')
    click(more); click(more); await flush()
    expect(sent(mocks.api, 'PUT', PASSES)).toEqual([{ op: 'add', size: 10, tz: expect.any(String) }])
    expect(button(s, 'Продлить на 10 занятий')).toBeUndefined()
  })

  it('drops a correction begun before the ticket changed', async () => {
    const longer = { ...PASS, used: 9, left: 11, ahead: 10 }
    const set = server([{ ...OLEG, pass: { ...PASS, used: 9, left: 1 } }], { ['PUT ' + PASSES]: () => { set('link-oleg-01', { pass: longer }); return { visits: {}, pass: longer } } })
    const host = await open('/trainer/clients')
    click(labelled(host, 'Действия: Олег')); click(row(sheet(), 'Абонемент'))
    const s = sheet()
    click(button(s, 'Исправить остаток')); expect(button(s, 'Сохранить')).toBeTruthy()
    click(button(s, 'Продлить')); click(button(s, 'Продлить на 10 занятий')); await flush()
    expect(button(s, 'Сохранить')).toBeUndefined()   // it would have written the old 1 over the 11
  })

  it('fixes the number, sets the question after a session, and says a refusal', async () => {
    let fail = true
    const { s } = await opened(OLEG, { ['PUT ' + PASSES]: b => (fail ? refusal(400, 'Неверное число', 'pass-invalid') : { visits: {}, pass: { ...PASS, ask: b.on ?? true } }) })
    click(button(s, 'Исправить остаток')); click(labelled(s, 'Больше: остаток')); click(labelled(s, 'Меньше: остаток')); click(labelled(s, 'Меньше: остаток'))
    click(button(s, 'Сохранить')); await flush()
    expect(toasted()).toBe('Неверное число')
    expect(button(s, 'Сохранить')).toBeTruthy()
    fail = false
    click(labelled(s, 'Спрашивать после занятия')); await flush()
    expect(sent(mocks.api, 'PUT', PASSES).map(b => b.left ?? b.on)).toEqual([3, false])
  })

  it('closes only after a question', async () => {
    const { s } = await opened(OLEG, { ['PUT ' + PASSES]: () => ({ visits: {}, pass: null }) })
    click(button(s, 'Закрыть абонемент'))
    const ask = sheet()
    expect(ask.textContent).toContain('Счёт занятий прекратится. Отметки останутся.')
    expect(sent(mocks.api, 'PUT', PASSES)).toEqual([])
    click(button(ask, 'Закрыть')); await flush()
    expect(sent(mocks.api, 'PUT', PASSES)).toEqual([{ op: 'stop', tz: expect.any(String) }])
  })

  it('lists the marks, five at first, and changes one', async () => {
    const visits = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['2026-10-' + String(10 + i), i % 2 ? 'burned' : 'came']))
    const { s } = await opened({ ...OLEG, visits }, { ['PUT ' + VISITS]: () => ({ visits, pass: PASS }) })
    expect(s.querySelectorAll('.pass-visits .item')).toHaveLength(5)
    expect(s.querySelector('.pass-visits .item').textContent).toBe('21 октябряНе было, списано')
    click(button(s, 'Показать ещё'))
    expect(s.querySelectorAll('.pass-visits .item')).toHaveLength(12)
    click(s.querySelector('.pass-visits .item'))
    click(row(sheet(), 'Занятие было')); await flush()
    expect(sent(mocks.api, 'PUT', VISITS)[0]).toMatchObject({ date: '2026-10-21', mark: 'came' })
  })

  it('has a card on the client\'s page', async () => {
    server([{ ...OLEG, managed: true }], { 'GET /api/trainer/managed/link-oleg-01': { linkId: 'link-oleg-01', name: 'Олег', data: {} } })
    const host = await open('/trainer/m/link-oleg-01')
    await flush()
    const card = labelled(host, 'Абонемент')
    expect(card.textContent).toContain('Осталось 4 из 10')
    click(labelled(card, 'Открыть абонемент: Олег'))
    expect(sheet().querySelector('h3').textContent).toBe('Абонемент: Олег')
  })
})

describe('the evening before', () => {
  it('the trainer turns it on in the schedule, sent only when changed', async () => {
    server([{ ...OLEG, quiet: true }], {
      'PUT /api/trainer/links/link-oleg-01/schedule': b => ({ schedule: { days: b.days, time: b.time, remind: b.remind } }),
      'PUT /api/trainer/links/link-oleg-01/reminders': b => ({ tell: b.on, quiet: true }),
    })
    const host = await open('/trainer/clients')
    const week_ = () => { click(labelled(host, 'Действия: Олег')); click(row(sheet(), 'Расписание')); return sheet() }
    let s = week_()
    expect(s.textContent).toContain('У подопечного эти сообщения выключены.')
    click(button(s, 'Сохранить')); await flush(); await flush()
    expect(sent(mocks.api, 'PUT', '/api/trainer/links/link-oleg-01/reminders')).toEqual([])
    s = week_()
    click(labelled(s, 'Спрашивать подопечного накануне')); click(button(s, 'Сохранить')); await flush(); await flush()
    expect(sent(mocks.api, 'PUT', '/api/trainer/links/link-oleg-01/reminders')).toEqual([{ on: true, tz: expect.any(String) }])
  })

  it('the client reads the ticket as the trainer does, a next one included', async () => {
    const asClient = { linkId: 'link-x', coachName: 'Данияр', grants: {}, pass: { size: 10, used: 8, left: 7, ahead: 5 }, next: null, tell: false, quiet: false }
    mocks.api.mockImplementation(answers({ 'GET /api/trainer/me': { ...me(), asClient } }))
    useStore.setState({ user: { id: 'u1', name: 'Олег' } })
    const host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<TrainerSettings />)); await flush()
    expect(row(host, 'Абонемент').textContent).toContain('Осталось 2 из 10 и ещё 5')
    expect(row(host, 'Следующее занятие')).toBeUndefined()
    act(() => root.unmount())
  })

  it('the client sees the next session and the ticket, and can switch the messages off', async () => {
    const asClient = { linkId: 'link-x', coachName: 'Данияр', grants: {}, pause: null, pass: { size: 10, left: -2 }, next: { date: '2026-12-28', time: '18:30' }, tell: true, quiet: false }
    mocks.api.mockImplementation(answers({ 'GET /api/trainer/me': { ...me(), asClient }, 'PUT /api/trainer/links/link-x/reminders': b => ({ tell: true, quiet: !b.on }) }))
    useStore.setState({ user: { id: 'u1', name: 'Олег' } })
    const host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<TrainerSettings />)); await flush()
    expect(row(host, 'Следующее занятие').textContent).toContain('28 декабря в 18:30')
    expect(row(host, 'Абонемент').textContent).toContain('Занятий в долг: 2')
    const sw = labelled(host, 'Спрашивать меня накануне')
    expect(sw.getAttribute('aria-checked')).toBe('true')
    click(sw); await flush()
    expect(sent(mocks.api, 'PUT', '/api/trainer/links/link-x/reminders')).toEqual([{ on: false, tz: expect.any(String) }])
    expect(sw.getAttribute('aria-checked')).toBe('false')
    act(() => root.unmount())
  })
})

describe('the bot\'s link to a day', () => {
  const at = async (user, blocked = false) => {
    useStore.setState({ user })
    capturePendingShare({ initData: 'start_param=d_202611' + (user.trainer ? 13 : 14) })
    let path
    const Where = () => { path = useLocation().pathname; return null }
    const host = document.createElement('div'), root = createRoot(host)
    const draw = b => act(() => root.render(<MemoryRouter><TrainerDayGate blocked={b} /><Where /></MemoryRouter>))
    draw(blocked)
    return { path: () => path, draw, end: () => act(() => root.unmount()) }
  }
  it('leads a trainer into the calendar once nothing stands in the way, and is dropped for anybody else', async () => {
    let g = await at({ id: 'u1', name: 'Данияр', trainer: true }, true)
    expect(g.path()).toBe('/')
    g.draw(false); expect(g.path()).toBe('/trainer'); expect(peekPendingDay()).toBeTruthy()   // the calendar takes the day
    g.end(); clearPendingDay()
    g = await at({ id: 'u2', name: 'Олег' })
    expect(g.path()).toBe('/'); expect(peekPendingDay()).toBeNull()
    g.end()
  })
})
