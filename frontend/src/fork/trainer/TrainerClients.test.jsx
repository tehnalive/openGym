// @vitest-environment happy-dom
// The cabinet's clients: who needs a look, the line and the figure of each, everything behind "⋯", invitations and the archive.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'

const mocks = vi.hoisted(() => ({ api: vi.fn(), enter: vi.fn(() => true), enterRo: vi.fn(() => true) }))
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: mocks.api }))
vi.mock('./managed-mode.js', async importOriginal => ({ ...(await importOriginal()), enterManagedMode: mocks.enter, enterReadonlyMode: mocks.enterRo }))

import { answers, button, click, client, counted, flush, labelled, me, noon, open, refusal, row, sent, sheet, sheets, startCabinet, stopCabinet, titles, toasted, week, where, win } from './cabinet-testing.jsx'

const stopClock = noon()   // Thursday, 5 November 2026
afterAll(stopClock)
beforeEach(() => { startCabinet(); mocks.api.mockReset(); mocks.enter.mockReset().mockReturnValue(true); mocks.enterRo.mockClear() })
afterEach(stopCabinet)

const ANNA = client('link-anna-01', 'Анна', { schedule: week([1, 3], '18:30'), compliance: counted() })
const IVAN = client('link-ivan-01', 'Иван', { compliance: counted({ attention: 'quiet', daysSinceLast: 9, hasSchedule: false, d30: win(0, 0, 6), trained30: 6 }) })
const MARIA = client('link-maria-1', 'Мария', { managed: true, note: 'колено', schedule: week([1, 2, 4], '19:00'), compliance: counted({ attention: 'drop', daysSinceLast: 1, d7: win(5, 2), d30: win(20, 10) }) })
const OLEG = client('link-oleg-01', 'Олег', { pause: { since: '2026-11-01T00:00:00Z', until: '2026-11-15', reason: 'Отпуск' }, compliance: counted() })
const PETYA = client('link-petya-1', 'Петя', { grants: { history: false, measures: true, stats: false }, compliance: null, trained: undefined })
const ARCHIVED = [
  { linkId: 'link-kolya-1', name: 'Коля', managed: false, archivedAt: '2026-11-03T23:30:00Z', archivedOn: '2026-11-04' },
  { linkId: 'link-mama-01', name: 'Мама', managed: true, archivedAt: '2026-11-02T08:00:00Z' },
]
const server = ({ clients = [ANNA, IVAN, MARIA, OLEG, PETYA], archived = [], invites = [], ...more } = {}) => mocks.api.mockImplementation(answers({
  'GET /api/trainer/me': me({ invites }), 'GET /api/trainer/clients': () => ({ limit: 5, clients, archived }), ...more }))
const page = () => open('/trainer/clients')
const menu = (host, name) => { click(labelled(host, 'Действия: ' + name)); return sheet() }

describe('the list', () => {
  it('puts first who needs a look, each with a line that says why, the others by name', async () => {
    server()
    const host = await page()
    expect(host.querySelector('.hdr .sub').textContent).toBe('5 из 5')
    expect(titles(labelled(host, 'Нужно внимание'))).toEqual(['Иван', 'Мария'])
    expect(titles(labelled(host, 'Остальные'))).toEqual(['Анна', 'Олег', 'Петя'])
    const line = name => row(host, name).querySelector('.ss')
    expect(line('Иван').textContent).toBe('9 дней без тренировок'); expect(line('Иван').className).toContain('tc-warn')
    expect(line('Мария').textContent).toBe('За неделю 40% плана')
    expect(line('Анна').textContent).toBe('Тренировка 3 дня назад'); expect(line('Анна').className).not.toContain('tc-warn')
    expect(line('Олег').textContent).toMatch(/^Пауза до 15 нояб\.? · Отпуск$/); expect(row(host, 'Олег').className).toContain('off')
    expect(line('Петя').textContent).toBe('Открыто: замеры и вес')
    expect(row(host, 'Анна').textContent).toContain('Пн Ср 18:30')
  })

  it('has the month\'s figure on the right: the plan, or how many workouts where there are no days to count', async () => {
    server()
    const host = await page()
    const score = name => row(host, name).querySelector('.tc-pct')
    expect([score('Анна').textContent, score('Анна').getAttribute('aria-label')]).toEqual(['83%30 дней', 'Соблюдение плана за 30 дней: 83%'])
    expect(score('Анна').querySelector('b').style.color).toBe('var(--green-ink)')
    expect(score('Мария').querySelector('b').style.color).toBe('var(--orange-ink)')
    expect(score('Иван').textContent).toBe('6за 30 дней')
    expect([score('Олег'), score('Петя')]).toEqual([null, null])   // on pause; the history is closed
  })

  it('has no headings when nobody needs a look', async () => {
    server({ clients: [ANNA] })
    const host = await page()
    expect(labelled(host, 'Нужно внимание')).toBeNull()
    expect(host.querySelector('h2')).toBeNull()
  })

  it('a tap on a row opens the diary: kept by the trainer, or read only', async () => {
    server()
    const host = await page()
    click(row(host, 'Мария'))
    expect(mocks.enter).toHaveBeenCalledWith('link-maria-1', 'Мария', expect.any(String), window, { from: '/trainer/clients' })
    click(row(host, 'Анна'))
    expect(mocks.enterRo).toHaveBeenCalledWith('link-anna-01', 'Анна', expect.any(String), ANNA.grants, window, { from: '/trainer/clients' })
  })

  it('leads to the client\'s page when the diary cannot be opened (the browser keeps no storage)', async () => {
    mocks.enter.mockReturnValue(false)
    server({ 'GET /api/trainer/managed/link-maria-1': refusal(404, 'Подопечный недоступен') })
    const host = await page()
    click(row(host, 'Мария')); await flush()
    expect(where(host)).toBe('/trainer/m/link-maria-1')
  })

  it('shows a workout that is running on this device', async () => {
    localStorage.setItem('m:link-maria-1:gym_state_v1', JSON.stringify({ active: { start: Date.now() - 60000, entries: [] } }))
    server()
    const host = await page()
    expect(row(host, 'Мария').querySelector('.ss').textContent).toBe('Идёт тренировка')
    expect(titles(menu(host, 'Мария'))[0]).toBe('Продолжить тренировку')
  })

  it('shows the Telegram picture, else the initial; also when the picture fails or comes from another host', async () => {
    server({ clients: [
      client('link-tg-0001', 'Мария', { avatarUrl: 'https://t.me/i/userpic/320/m.jpg' }), client('link-tg-0002', 'Олег', { avatarUrl: 'https://evil.example/x.jpg' }),
      client('link-tg-0003', 'Анна'),
    ] })
    const host = await page()
    const avatar = name => row(host, name).querySelector('.sp-avatar')
    expect(avatar('Мария').querySelector('img').getAttribute('src')).toBe('https://t.me/i/userpic/320/m.jpg')
    expect([avatar('Олег').querySelector('img'), avatar('Олег').textContent, avatar('Анна').textContent]).toEqual([null, 'О', 'А'])
    expect(avatar('Анна').className).toContain('neutral')
    await act(async () => { avatar('Мария').querySelector('img').dispatchEvent(new Event('error')) })
    expect([avatar('Мария').querySelector('img'), avatar('Мария').textContent]).toEqual([null, 'М'])
  })

  it('says in words that the server did not answer', async () => {
    mocks.api.mockRejectedValue(new Error('network'))
    expect((await page()).querySelector('[role=alert]').textContent).toContain('Проверьте соединение')
  })

  it('nobody yet: one button to the first client', async () => {
    server({ clients: [] })
    const host = await page()
    expect(host.textContent).toContain('Подопечных пока нет')
    expect(labelled(host, 'Добавить подопечного')).toBeNull()
    click(button(host, 'Добавить подопечного'))
    expect(sheet().querySelector('h3').textContent).toBe('Новый подопечный')
  })
})

describe('what can be done with a client', () => {
  it('is the same list for both kinds, but nobody starts a workout for a Telegram client', async () => {
    server()
    const host = await page()
    expect(titles(menu(host, 'Мария'))).toEqual(['Начать тренировку', 'Открыть дневник', 'Расписание', 'Дать программу', 'Пауза и архив', 'Данные и удаление'])
    expect(titles(menu(host, 'Анна'))).toEqual(['Открыть дневник', 'Расписание', 'Дать программу', 'Пауза и архив', 'Сводка'])
    expect(mocks.enter).not.toHaveBeenCalled(); expect(mocks.enterRo).not.toHaveBeenCalled()   // "⋯" does not open the diary under it
  })

  it('starts a workout, opens the client\'s page, gives a program', async () => {
    server({ 'GET /api/trainer/clients/link-anna-01/data': refusal(404, 'Подопечный недоступен'), 'GET /api/trainer/templates': { templates: [], limit: 50 } })
    const host = await page()
    click(row(menu(host, 'Мария'), 'Начать тренировку'))
    expect(mocks.enter).toHaveBeenCalledWith('link-maria-1', 'Мария', expect.any(String), window, { from: '/trainer/clients', start: true })
    click(row(menu(host, 'Мария'), 'Дать программу')); await flush()
    expect(sheet().querySelector('h3').textContent).toBe('Программа: Мария')
    click(row(menu(host, 'Анна'), 'Сводка')); await flush()
    expect(where(host)).toBe('/trainer/link-anna-01')
  })

  it('sets the usual days, and the row takes the answer', async () => {
    let clients = [IVAN]
    const put = vi.fn(b => { const schedule = { days: b.days, time: b.time, remind: b.remind, since: '2026-11-05' }; clients = [{ ...IVAN, schedule }]; return { schedule } })
    server({ 'GET /api/trainer/clients': () => ({ limit: 5, clients, archived: [] }), 'PUT /api/trainer/links/link-ivan-01/schedule': put })
    const host = await page()
    click(row(menu(host, 'Иван'), 'Расписание'))
    const s = sheet()
    click(labelled(s, 'Вторник')); click(labelled(s, 'Четверг')); click([...s.querySelectorAll('.chip')].find(b => b.textContent === '19:00'))
    for (let i = 0; i < 3; i++) click(labelled(s, 'Больше: минуты'))
    click(labelled(s, 'Напоминать')); click(button(s, 'Сохранить')); await flush()
    expect(put.mock.calls[0][0]).toMatchObject({ days: [2, 4], time: '19:15', remind: true, tz: expect.any(String) })
    expect(row(host, 'Иван').textContent).toContain('Вт Чт 19:15')
    expect(sheets()).toBe(0)
  })

  it('pauses from a sheet, and the row says so at once', async () => {
    server({ 'PUT /api/trainer/links/link-anna-01/pause': b => ({ pause: { since: 'x', until: b.until, reason: b.reason } }) })
    const host = await page()
    click(row(menu(host, 'Анна'), 'Пауза и архив'))
    const s = sheet()
    click(button(s, 'Травма')); click(button(s, '1 неделя')); await flush()
    expect(sent(mocks.api, 'PUT', '/api/trainer/links/link-anna-01/pause')).toEqual([{ until: '2026-11-11', reason: 'Травма', tz: expect.any(String) }])
    expect(s.textContent).toMatch(/Пауза до 11 нояб\.? · Травма/)
  })
})

describe('invitations nobody answered', () => {
  it('are listed until when they work, and can be taken back', async () => {
    let invites = [{ id: 'inv-1-aaaa', label: 'Вася', expires: '2026-11-12T00:00:00Z' }]
    server({ 'GET /api/trainer/me': () => me({ invites }), 'DELETE /api/trainer/invites/inv-1-aaaa': () => { invites = []; return { ok: true } } })
    const host = await page()
    expect(row(host, 'Вася').textContent).toContain('до 12 ноября')
    click(labelled(host, 'Отозвать приглашение')); await flush(); await flush()
    expect(row(host, 'Вася')).toBeUndefined(); expect(host.textContent).not.toContain('Ждут ответа')
    expect(toasted()).toBe('Приглашение отозвано')
  })
})

describe('the archive', () => {
  const opened = async (more = {}) => { server({ clients: [ANNA], archived: ARCHIVED, ...more }); const host = await page(); click(button(host, 'Архив, 2')); return host }

  it('is closed until opened, and then names only: nothing about them is read', async () => {
    server({ clients: [ANNA], archived: ARCHIVED })
    const host = await page()
    expect(host.textContent).not.toContain('Коля')
    click(button(host, 'Архив, 2'))
    expect(row(host, 'Коля').textContent).toMatch(/В архиве с 4 нояб/)   // the trainer's own day, not the date in UTC
    expect(titles(menu(host, 'Коля'))).toEqual(['Вернуть из архива', 'Завершить связь'])
    expect(titles(menu(host, 'Мама'))).toEqual(['Вернуть из архива', 'Скачать данные', 'Удалить навсегда'])
    expect(mocks.api.mock.calls.every(([p]) => !/link-(kolya|mama)/.test(p))).toBe(true)
  })

  it('is not there when it is empty', async () => {
    server()
    expect((await page()).textContent).not.toContain('Архив')
  })

  it('gives a client back, once for a double tap; a refusal is said in words', async () => {
    let answer
    const host = await opened({ 'POST /api/trainer/links/link-kolya-1/restore': () => new Promise((ok, no) => { answer = { ok, no } }) })
    const back = labelled(host, 'Вернуть: Коля')
    click(back); click(back)
    expect(sent(mocks.api, 'POST', '/api/trainer/links/link-kolya-1/restore')).toEqual([{ tz: expect.any(String) }])
    expect([labelled(host, 'Вернуть: Коля').disabled, labelled(host, 'Вернуть: Мама').disabled]).toEqual([true, true])   // no other meanwhile
    await act(async () => { answer.no(refusal(409, 'Свободных мест нет', 'client-limit')); await new Promise(r => setTimeout(r, 0)) })
    expect(toasted()).toBe('Свободных мест нет')
    click(labelled(host, 'Вернуть: Коля'))
    await act(async () => { answer.ok({ ok: true }); await new Promise(r => setTimeout(r, 0)) })
    expect(toasted()).toBe('Подопечный вернулся из архива')
  })

  it('downloads a diary, deletes it or ends the link only after a question', async () => {
    const host = await opened({
      'GET /api/trainer/managed/link-mama-01/export': { app: 'zhimolost', kind: 'managed-client-export', name: 'Мама', data: { workouts: [] } },
      'DELETE /api/trainer/managed/link-mama-01': { ok: true }, 'DELETE /api/trainer/links/link-kolya-1': { ok: true },
    })
    click(row(menu(host, 'Мама'), 'Скачать данные')); await flush()
    expect(sent(mocks.api, 'GET', '/api/trainer/managed/link-mama-01/export')).toHaveLength(1)
    click(row(menu(host, 'Мама'), 'Удалить навсегда'))
    expect(sent(mocks.api, 'DELETE', '/')).toHaveLength(0)
    click(button(sheet(), 'Удалить навсегда')); await flush()
    expect(sent(mocks.api, 'DELETE', '/api/trainer/managed/link-mama-01')).toHaveLength(1)
    click(row(menu(host, 'Коля'), 'Завершить связь'))
    click(button(sheet(), 'Завершить')); await flush()
    expect(sent(mocks.api, 'DELETE', '/api/trainer/links/link-kolya-1')).toHaveLength(1)
  })
})
