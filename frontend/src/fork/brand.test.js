// The name in a sentence. That every t() goes through this: skin/skin.test.js.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => vi.resetModules())
afterEach(() => vi.unstubAllEnvs())

it('leaves names that only contain the word alone, and brands every other place it stands', async () => {
  vi.stubEnv('VITE_APP_NAME', 'Жимолость')
  const { brandText } = await import('./brand.js')
  expect(brandText('openGym openGym, (openGym) „openGym“')).toBe('Жимолость Жимолость, (Жимолость) „Жимолость“')
  expect(brandText('an openGym server')).toBe('a Жимолость server')
  for (const same of ['myopenGym', 'x-openGym', 'v.openGym', 'https://opengym.ch', 'openGym-backup.json', 'github.com/DuarteSantos8/openGym'])
    expect(brandText(same)).toBe(same)
  expect(brandText(undefined)).toBe(undefined)
})

it('declines the name after a Russian preposition', async () => {
  vi.stubEnv('VITE_APP_NAME', 'Жимолость')
  const { brandText } = await import('./brand.js')
  expect(brandText('Твой {0} в openGym готов')).toBe('Твой {0} в Жимолости готов')
  expect(brandText('Уведомления для openGym, вопрос из openGym')).toBe('Уведомления для Жимолости, вопрос из Жимолости')
  expect(brandText('Что читает openGym')).toBe('Что читает Жимолость')
  expect(brandText('Тренировка с openGym')).toBe('Тренировка с Жимолостью')
  expect(brandText('Приложение «openGym»')).toBe('Приложение «Жимолость»')
})

it('without the name of the fork the app is openGym, word for word', async () => {
  vi.stubEnv('VITE_APP_NAME', '')
  const { APP_NAME, brandText } = await import('./brand.js')
  expect(APP_NAME).toBe('openGym')
  expect(brandText('an openGym server')).toBe('an openGym server')
})
