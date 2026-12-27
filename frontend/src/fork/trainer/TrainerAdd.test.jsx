// @vitest-environment happy-dom
// Adding a client: an invitation link, or a diary for somebody without Telegram; and a program straight from the list.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ api: vi.fn(), enter: vi.fn(() => true) }))
vi.mock('../../lib/api.js', async importOriginal => ({ ...(await importOriginal()), api: mocks.api }))
vi.mock('./managed-mode.js', async importOriginal => ({ ...(await importOriginal()), enterManagedMode: mocks.enter }))

import { answers, button, click, client, flush, labelled, me, noon, open, refusal, row, sent, sheet, sheets, startCabinet, stopCabinet, titles, toasted, type, where } from './cabinet-testing.jsx'
import { templateSheet } from './TrainerGive.jsx'

const stopClock = noon()
afterAll(stopClock)
beforeEach(() => { startCabinet(); mocks.api.mockReset(); mocks.enter.mockClear() })
afterEach(stopCabinet)

const MAMA = client('link-mama-01', 'Мама', { managed: true }), VASYA = client('link-vasya-1', 'Вася')
const server = (more = {}, clients = [MAMA]) => mocks.api.mockImplementation(answers({ 'GET /api/trainer/me': me(), 'GET /api/trainer/clients': { limit: 5, clients, archived: [] }, ...more }))
const add = async () => { const host = await open('/trainer/clients'); click(labelled(host, 'Добавить подопечного')); return { host, s: sheet() } }

describe('somebody with Telegram', () => {
  it('gets a link that is shown, sent and copied', async () => {
    const link = 'https://t.me/Gym_statsbot/zhim?startapp=t_A1b2C3d4E5f6G7h8I9j0K_'
    server({ 'POST /api/trainer/invites': { id: 'inv-2-bbbb', link, expires: '2026-11-12T00:00:00Z' } })
    const copied = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copied } })
    const { s } = await add()
    click(row(s, 'Есть Telegram')); await flush()
    expect(labelled(s, 'Ссылка-приглашение').value).toBe(link)
    expect(s.textContent).toContain('до 12 ноября')
    click(button(s, 'Скопировать')); await flush()
    expect(copied).toHaveBeenCalledWith(link); expect(toasted()).toBe('Ссылка скопирована')
    expect(sent(mocks.api, 'GET', '/api/trainer/me')).toHaveLength(2)   // the list behind shows the invitation
  })

  it('the server\'s refusal is said in the sheet', async () => {
    server({ 'POST /api/trainer/invites': refusal(409, 'Сейчас доступно 5 подопечных', 'client-limit') })
    const { s } = await add()
    click(row(s, 'Есть Telegram')); await flush()
    expect(s.querySelector('[role=alert]').textContent).toBe('Сейчас доступно 5 подопечных')
    expect(titles(s)).toEqual(['Есть Telegram', 'Нет Telegram'])
  })
})

describe('somebody without', () => {
  const form = async (more = {}) => {
    server({ 'POST /api/trainer/managed': { linkId: 'link-ded-001', name: 'Дед', note: '' }, ...more })
    const { host, s } = await add()
    click(row(s, 'Нет Telegram'))
    return { host, s }
  }

  it('needs a name and the 18+ box; then what comes next is one tap away', async () => {
    const { s } = await form()
    expect(button(s, 'Добавить').disabled).toBe(true)
    type(labelled(s, 'Имя подопечного'), 'Дед'); expect(button(s, 'Добавить').disabled).toBe(true)
    click(s.querySelector('[role=checkbox]')); expect(button(s, 'Добавить').disabled).toBe(false)
    type(labelled(s, 'Заметка'), 'спина'); click(button(s, 'Добавить')); await flush()
    expect(sent(mocks.api, 'POST', '/api/trainer/managed')).toEqual([{ name: 'Дед', note: 'спина', unit: 'kg', ageConfirmed: true }])
    expect(s.querySelector('h3').textContent).toBe('Дед: дневник создан')
    expect(titles(s)).toEqual(['Задать дни занятий', 'Дать программу', 'Открыть дневник'])
    click(row(s, 'Открыть дневник'))
    expect(mocks.enter).toHaveBeenCalledWith('link-ded-001', 'Дед', expect.any(String), window, { from: '/trainer/clients' })
  })

  it('the days of the new client are the next sheet, in the place of this one', async () => {
    const { s } = await form()
    type(labelled(s, 'Имя подопечного'), 'Дед'); click(s.querySelector('[role=checkbox]')); click(button(s, 'Добавить')); await flush()
    click(row(s, 'Задать дни занятий'))
    expect(sheets()).toBe(1)
    expect(sheet().querySelector('h3').textContent).toBe('Расписание: Дед')
  })

  it('a refusal stays in the form with what was typed; back leads to the choice', async () => {
    const { host, s } = await form({ 'POST /api/trainer/managed': refusal(409, 'Сейчас доступно 5 подопечных', 'client-limit') })
    type(labelled(s, 'Имя подопечного'), 'Дед'); click(s.querySelector('[role=checkbox]')); click(button(s, 'Добавить')); await flush()
    expect(s.querySelector('[role=alert]').textContent).toBe('Сейчас доступно 5 подопечных')
    expect(labelled(s, 'Имя подопечного').value).toBe('Дед')
    expect(where(host)).toBe('/trainer/clients')
    click(button(s, 'Назад'))
    expect(titles(s)).toEqual(['Есть Telegram', 'Нет Telegram'])
  })
})

it('with every place taken it says so instead of offering a link that would be refused', async () => {
  server({}, Array.from({ length: 5 }, (_, i) => client('link-full-00' + i, 'Клиент ' + i)))
  const { s } = await add()
  expect(s.querySelector('h3').textContent).toBe('Свободных мест нет')
  expect(s.textContent).toContain('Сейчас доступно 5 подопечных'); expect(s.textContent).toContain('архив')
  click(button(s, 'Понятно'))
  expect(sheets()).toBe(0)
})

describe('a program from the list', () => {
  const TPL = [{ id: 'tpl-aaaa-1', name: 'Верх-низ', routineCount: 2, routineNames: ['Верх', 'Низ'], exerciseCount: 9 }, { id: 'tpl-bbbb-2', name: 'Дом', routineCount: 1, routineNames: ['Дом'], exerciseCount: 4 }]
  const give = async (c, more = {}) => { server({ 'GET /api/trainer/templates': { templates: TPL, limit: 50 }, ...more }); templateSheet({ client: c }); const s = sheet(); await flush(); return s }

  it('is one tap on a template; the answer says what happened', async () => {
    const s = await give(MAMA, { 'POST /api/trainer/templates/tpl-aaaa-1/assign': { results: [{ linkId: 'link-mama-01', result: 'added' }], dropped: 0 } })
    expect(titles(s)).toEqual(['Верх-низ', 'Дом'])
    expect(s.textContent).toContain('Рутины сразу появятся в дневнике')
    click(row(s, 'Верх-низ')); click(row(s, 'Дом')); await flush()   // the second tap comes while the first is on its way
    expect(sent(mocks.api, 'POST', '/api/trainer/templates/')).toEqual([{ linkIds: ['link-mama-01'], requestId: expect.any(String) }])
    expect(s.querySelector('[role=status]').textContent).toBe('Добавлено: Мама.')
    click(button(s, 'Готово')); expect(sheets()).toBe(0)
  })

  it('a repeat after a lost answer is the same request, not a second program', async () => {
    let lost = true
    const s = await give(VASYA, { 'POST /api/trainer/templates/tpl-bbbb-2/assign': () => (lost ? new Error('network') : { results: [{ linkId: 'link-vasya-1', result: 'offered' }], dropped: 0 }) })
    expect(s.textContent).toContain('подопечный примет его сам')
    click(row(s, 'Дом')); await flush()
    expect(s.querySelector('[role=alert]').textContent).toContain('Проверьте соединение')
    lost = false
    click(row(s, 'Дом')); await flush()
    const [first, second] = sent(mocks.api, 'POST', '/api/trainer/templates/tpl-bbbb-2/assign')
    expect(second.requestId).toBe(first.requestId)
    expect(s.querySelector('[role=status]').textContent).toBe('Отправлено предложение: Вася.')
  })

  it('without templates leads to where they are made', async () => {
    const host = await (async () => { server({ 'GET /api/trainer/templates': { templates: [], limit: 50 } }); return open('/trainer/clients') })()
    templateSheet({ client: MAMA }); const s = sheet(); await flush()
    click(button(s, 'К шаблонам')); await flush()
    expect(where(host)).toBe('/trainer/templates')
  })
})
