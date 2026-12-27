// @vitest-environment happy-dom
// The cabinet's first page and the sheets behind a session (TRAINER_MODE.md section 18). Who comes on a date is
// calendar.test.js; here it is what the trainer sees and what a press sends.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'

const mocks = vi.hoisted(() => ({ api: vi.fn(), enter: vi.fn(() => true), enterRo: vi.fn(() => true) }))
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: mocks.api }))
vi.mock('./managed-mode.js', async importOriginal => ({ ...(await importOriginal()), enterManagedMode: mocks.enter, enterReadonlyMode: mocks.enterRo }))

import { useCabinet } from './cabinet.js'
import { answers, button, click, client, flush, labelled, me, noon, open, refusal, row, sheet, sheets, startCabinet, stopCabinet, titles, toasted, week, where } from './cabinet-testing.jsx'

const stopClock = noon()   // Thursday, 5 November 2026
afterAll(stopClock)
beforeEach(() => { startCabinet(); mocks.api.mockReset(); mocks.enter.mockClear(); mocks.enterRo.mockClear() })
afterEach(stopCabinet)

// Мама trains on Mondays and Thursdays at 18:30, Вася (Telegram) on Thursdays at 10:00, Петя on Thursdays but is on pause.
const MAMA = client('link-mama-01', 'Мама', { managed: true, schedule: week([1, 4], '18:30'), trained: ['2026-11-02'], plan: { '2026-11-05': 'Ноги' } })
const VASYA = client('link-vasya-1', 'Вася', { schedule: week([4], '10:00'), trained: [] })
const PETYA = client('link-petya-1', 'Петя', { schedule: week([4], '12:00'), pause: { since: '2026-11-01T00:00:00Z', until: '2026-11-15' }, away: [{ from: '2026-11-01', to: '2026-11-15' }] })
const server = (clients = [MAMA, VASYA, PETYA], more = {}) => mocks.api.mockImplementation(answers({ 'GET /api/trainer/me': me(), 'GET /api/trainer/clients': { limit: 5, clients, archived: [] }, ...more }))
const day = (host, text) => host.querySelector(`.tc-day[aria-label^="${text}"]`)
const marks = (host, text) => [...day(host, text).querySelectorAll('.tc-dots i')].map(i => i.className || 'planned')
const day_ = host => host.querySelector('.tc-h h2').textContent

describe('the day', () => {
  it('lists who comes by the clock, says who is next and who is on pause', async () => {
    server()
    const host = await open()
    expect(host.querySelector('h1').textContent).toBe('Расписание')
    expect(host.querySelector('.hdr .sub').textContent).toBe('Следующее занятие в 18:30: Мама')
    expect(day_(host)).toBe('Сегодня, 5 ноября')
    expect(titles(host)).toEqual(['Вася', 'Мама'])
    expect(row(host, 'Мама').textContent).toContain('18:30'); expect(row(host, 'Мама').textContent).toContain('Ноги')
    expect(host.textContent).toContain('На паузе: Петя')
    expect(host.textContent).toContain('2 занятия')
    // the line of the present minute stands between the one gone by and the next
    const list = [...host.querySelector('.tc-list').children].map(x => (x.className === 'tc-now' ? x.textContent : x.querySelector('.tt').textContent))
    expect(list).toEqual(['Вася', '12:00', 'Мама'])
  })

  it('starts a workout for a client without Telegram, today only; a Telegram client trains on their own', async () => {
    server()
    const host = await open()
    expect(labelled(host, 'Начать тренировку: Вася')).toBeNull()
    click(labelled(host, 'Начать тренировку: Мама'))
    expect(mocks.enter).toHaveBeenCalledWith('link-mama-01', 'Мама', expect.any(String), window, { from: '/trainer', start: true })
    expect(sheets()).toBe(0)   // the row underneath did not take the press
    click(labelled(host, 'Следующая неделя'))
    expect(titles(host)).toContain('Мама')
    expect(labelled(host, 'Начать тренировку: Мама')).toBeNull()
  })

  it('shows any other day, what became of it, and comes back to today', async () => {
    server([MAMA, { ...VASYA, schedule: week([1, 4], '10:00') }])
    const host = await open()
    click(day(host, 'Понедельник, 2 ноября'))
    expect(day_(host)).toBe('Понедельник, 2 ноября')
    expect(row(host, 'Мама').textContent).toContain('Тренировка записана')
    expect(row(host, 'Вася').textContent).toContain('Тренировки не было')
    expect(labelled(host, 'Начать тренировку: Мама')).toBeNull()
    click(button(host, 'Сегодня'))
    expect(day_(host)).toBe('Сегодня, 5 ноября')
  })

  it('a free day says so, and one ahead offers to book a session', async () => {
    server()
    const host = await open()
    click(day(host, 'Суббота, 7 ноября'))
    expect(host.textContent).toContain('Занятий нет')
    click(button(host, 'Записать'))
    expect(sheet().querySelector('h3').textContent).toBe('Разовое занятие')
    click(day(host, 'Среда, 4 ноября'))
    expect(button(host, 'Записать')).toBeUndefined()   // gone by
  })

  it('moves on to the new day when it was left open overnight, unless another day is being looked at', async () => {
    server()
    const host = await open()
    vi.setSystemTime(new Date('2026-11-06T07:00:00'))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) }); await flush()
    expect(day_(host)).toBe('Сегодня, 6 ноября')
    vi.setSystemTime(new Date('2026-11-05T12:00:00'))
  })
})

describe('the strip', () => {
  it('has a mark per client on each day, unfolds into the month and steps', async () => {
    server([MAMA, { ...VASYA, schedule: week([1, 4], '10:00') }])
    const host = await open()
    expect(marks(host, 'Понедельник, 2 ноября')).toEqual(['missed', 'done'])
    expect(marks(host, 'Четверг, 5 ноября')).toEqual(['planned', 'planned'])
    expect(day(host, 'Четверг, 5 ноября').getAttribute('aria-label')).toBe('Четверг, 5 ноября, 2 занятия')
    expect(host.querySelectorAll('.tc-day')).toHaveLength(7)
    click(host.querySelector('.tc-title'))
    expect(host.querySelector('.tc-title').textContent).toBe('Ноябрь 2026')
    expect(host.querySelector('.tc-legend').textContent).toContain('не было')
    click(labelled(host, 'Следующий месяц'))
    expect(host.querySelector('.tc-title').textContent).toBe('Декабрь 2026')
    expect(day_(host)).toBe('Суббота, 5 декабря')
    click(host.querySelector('.tc-title')); click(labelled(host, 'Предыдущая неделя'))
    expect(day_(host)).toBe('Суббота, 28 ноября')
  })
})

describe('a session', () => {
  it('opens a sheet with what can be done with it', async () => {
    server()
    const host = await open()
    click(row(host, 'Мама'))
    const s = sheet()
    expect(s.querySelector('h3').textContent).toBe('Мама')
    expect(s.textContent).toContain('Сегодня, 5 ноября, 18:30')
    expect(titles(s)).toEqual(['Начать тренировку', 'Открыть дневник', 'Перенести', 'Отменить занятие', 'Обычное расписание'])
    click(row(s, 'Открыть дневник'))
    expect(mocks.enter).toHaveBeenCalledWith('link-mama-01', 'Мама', expect.any(String), window, { from: '/trainer' })
    click(row(host, 'Вася'))
    const v = sheet()
    expect(titles(v)).not.toContain('Начать тренировку')
    click(row(v, 'Открыть дневник'))
    expect(mocks.enterRo).toHaveBeenCalledWith('link-vasya-1', 'Вася', expect.any(String), VASYA.grants, window, { from: '/trainer' })
  })

  it('is cancelled for that date only, and can be brought back', async () => {
    let dates = {}
    const put = vi.fn(body => { dates = body.changes[0].off ? { '2026-11-05': null } : {}; return { dates } })
    server(undefined, { 'PUT /api/trainer/links/link-mama-01/dates': put, 'GET /api/trainer/clients': () => ({ limit: 5, clients: [{ ...MAMA, dates }, VASYA], archived: [] }) })
    const host = await open()
    click(row(host, 'Мама')); click(row(sheet(), 'Отменить занятие')); await flush(); await flush()
    expect(put.mock.calls[0][0]).toMatchObject({ changes: [{ date: '2026-11-05', off: true }], tz: expect.any(String) })
    expect(row(host, 'Мама').textContent).toContain('Отменено'); expect(row(host, 'Мама').className).toContain('off')
    expect(toasted()).toBe('Занятие отменено')
    expect(host.textContent).toContain('1 занятие')
    click(row(host, 'Мама')); click(row(sheet(), 'Вернуть занятие')); await flush(); await flush()
    expect(put.mock.calls[1][0].changes).toEqual([{ date: '2026-11-05', reset: true }])
    expect(row(host, 'Мама').textContent).toContain('Ноги')
  })

  it('a missed one can be taken out of the count', async () => {
    const put = vi.fn(() => ({ dates: { '2026-11-02': null } }))
    server([{ ...VASYA, schedule: week([1], '10:00') }], { 'PUT /api/trainer/links/link-vasya-1/dates': put })
    const host = await open()
    click(day(host, 'Понедельник, 2 ноября')); click(row(host, 'Вася'))
    const s = sheet()
    expect(titles(s)).toEqual(['Открыть дневник', 'Перенести', 'Не считать пропуском'])
    click(row(s, 'Не считать пропуском')); await flush()
    expect(put.mock.calls[0][0].changes).toEqual([{ date: '2026-11-02', off: true }])
  })

  it('moves to another day and time: the old date is freed, the calendar goes there', async () => {
    const put = vi.fn(() => ({ dates: { '2026-11-05': null, '2026-11-10': '20:00' } }))
    server(undefined, { 'PUT /api/trainer/links/link-mama-01/dates': put })
    const host = await open()
    click(row(host, 'Мама')); click(row(sheet(), 'Перенести'))
    const s = sheet()
    expect(s.querySelector('h3').textContent).toBe('Перенести: Мама')
    expect(s.textContent).toContain('Сейчас: сегодня, 5 ноября, 18:30')
    expect(s.querySelectorAll('.tc-day')).toHaveLength(14)   // this week and the next: on a Sunday there is still a choice
    expect(day(s, 'Среда, 4 ноября').disabled).toBe(true)
    expect(button(s, 'Перенести').disabled).toBe(true)      // nothing changed yet
    expect(s.textContent).not.toContain('уже есть занятие')
    click(day(s, 'Вторник, 10 ноября')); click([...s.querySelectorAll('.chip')].find(b => b.textContent === '20:00'))
    click(button(s, 'Перенести')); await flush()
    expect(put.mock.calls[0][0].changes).toEqual([{ date: '2026-11-05', off: true }, { date: '2026-11-10', time: '20:00' }])
    expect(day_(host)).toBe('Вторник, 10 ноября')
    expect(toasted()).toBe('Перенесено: 10 ноября, 20:00')
    expect(sheets()).toBe(0)
  })

  it('only the time of the same day is one change; a refusal stays in the sheet', async () => {
    let full = true
    const put = vi.fn(() => (full ? refusal(409, 'Слишком много отдельных дат', 'dates-full') : { dates: { '2026-11-05': '19:00' } }))
    server(undefined, { 'PUT /api/trainer/links/link-mama-01/dates': put })
    const host = await open()
    click(row(host, 'Мама')); click(row(sheet(), 'Перенести'))
    const s = sheet()
    click([...s.querySelectorAll('.chip')].find(b => b.textContent === '19:00'))
    click(button(s, 'Перенести')); await flush()
    expect(put.mock.calls[0][0].changes).toEqual([{ date: '2026-11-05', time: '19:00' }])
    expect(s.querySelector('[role=alert]').textContent).toBe('Слишком много отдельных дат')
    expect(sheets()).toBe(1)
    full = false
    click(button(s, 'Перенести')); await flush()
    expect(sheets()).toBe(0)
  })

  it('one more is booked for a client chosen in the sheet, which warns of a clash and of a day already taken', async () => {
    const put = vi.fn(() => ({ dates: { '2026-11-07': '10:00' } }))
    server(undefined, { 'PUT /api/trainer/links/link-vasya-1/dates': put })
    const host = await open()
    click(labelled(host, 'Записать разовое занятие'))
    const s = sheet()
    const chip = text => [...s.querySelectorAll('.chip')].find(b => b.textContent === text)
    expect(button(s, 'Записать').disabled).toBe(true)
    click(chip('Вася'))
    expect(s.textContent).toContain('В этот день уже есть занятие в 10:00. Останется одно, новое.')
    click(chip('18:00'))
    expect(s.textContent).toContain('Рядом по времени: Мама, 18:30')
    click(day(s, 'Суббота, 7 ноября')); click(chip('10:00'))
    expect(s.textContent).not.toContain('Рядом по времени')
    click(button(s, 'Записать')); await flush()
    expect(put.mock.calls[0][0].changes).toEqual([{ date: '2026-11-07', time: '10:00' }])
    expect(toasted()).toBe('Записано: 7 ноября, 10:00')
  })
})

describe('before there is anything to show', () => {
  it('nobody yet: the way to the first client', async () => {
    server([])
    const host = await open()
    expect(host.querySelector('.tc-cal')).toBeNull()
    expect(labelled(host, 'Записать разовое занятие')).toBeNull()
    click(button(host, 'Добавить подопечного'))
    expect(sheet().querySelector('h3').textContent).toBe('Новый подопечный')
  })

  it('nobody has days: asks whose to set, and the week shows in the calendar once saved', async () => {
    const put = vi.fn(body => ({ schedule: { days: body.days, time: body.time, remind: body.remind, since: '2026-11-05' } }))
    let clients = [{ ...MAMA, schedule: null }, { ...VASYA, schedule: null }]
    server(undefined, { 'GET /api/trainer/clients': () => ({ limit: 5, clients, archived: [] }), 'PUT /api/trainer/links/link-mama-01/schedule': put })
    const host = await open()
    expect(host.textContent).toContain('Дни занятий не заданы')
    click(button(host, 'Задать расписание'))
    const who = sheet()
    expect(titles(who)).toEqual(['Мама', 'Вася'])
    click(row(who, 'Мама'))
    const s = sheet()
    expect(s.querySelector('h3').textContent).toBe('Расписание: Мама')
    click(labelled(s, 'Четверг')); click([...s.querySelectorAll('.chip')].find(b => b.textContent === '18:00'))
    clients = [{ ...MAMA, schedule: week([4], '18:00', { since: '2026-11-05' }) }, clients[1]]
    click(button(s, 'Сохранить')); await flush(); await flush()
    expect(put.mock.calls[0][0]).toMatchObject({ days: [4], time: '18:00', remind: false })
    expect(titles(host)).toEqual(['Мама'])
  })

  it('leaves the cabinet of somebody who is no trainer', async () => {
    mocks.api.mockImplementation(answers({ 'GET /api/trainer/me': { trainer: { enabled: false } }, 'GET /api/trainer/clients': refusal(403, 'Режим тренера выключен', 'not-trainer') }))
    expect(where(await open())).toBe('/settings')
  })

  it('says when the server cannot be reached, over the last list this tab has seen', async () => {
    server()
    await open(); stopCabinet()
    useCabinet.setState({ uid: null, me: null, clients: null, archived: [], error: '' })   // a page load: only the tab's storage is left
    let fail
    mocks.api.mockImplementation(() => new Promise((_, no) => { fail = () => no(new Error('network')) }))
    const host = await open()
    expect(titles(host)).toEqual(['Вася', 'Мама'])   // drawn at once, before any answer
    await act(async () => { fail(); await new Promise(r => setTimeout(r, 0)) })
    expect(host.querySelector('[role=alert]')).toBeNull()   // the other call is still on its way
    expect(JSON.stringify(sessionStorage)).not.toMatch(/workouts|entries|bodyweight/)   // the list, never a client's document
  })
})

describe('a workout that is running', () => {
  const run = (id, active) => localStorage.setItem(`m:${id}:gym_state_v1`, JSON.stringify({ active }))
  it('is on top, whatever day is shown, and goes on with one press', async () => {
    run('link-mama-01', { start: Date.now() - 65000, name: 'Ноги', entries: [] })
    server()
    const host = await open()
    const card = labelled(host, 'Сейчас тренируются')
    expect(card.textContent).toContain('Мама'); expect(card.textContent).toContain('1:05')
    expect(labelled(host, 'Начать тренировку: Мама')).toBeNull()
    expect([...host.querySelectorAll('.tc-list .item')].find(x => x.textContent.includes('Мама')).textContent).toContain('Идёт тренировка')
    click(card.querySelector('.item'))
    expect(mocks.enter).toHaveBeenCalledWith('link-mama-01', 'Мама', expect.any(String), window, { from: '/trainer', start: true })
  })

  it('is not there when nobody trains', async () => {
    run('link-mama-01', null)
    server()
    expect(labelled(await open(), 'Сейчас тренируются')).toBeNull()
  })
})
