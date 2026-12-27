// @vitest-environment happy-dom
// A client's diary the trainer opened keeps its own storage, so the update notes would come up once per client.
import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ openSheet: null }))
vi.mock('../../store/useUI.js', () => ({ useUI: { getState: () => ({ openSheet: mocks.openSheet, toast: () => {} }) } }))
vi.stubGlobal('__APP_VERSION__', '1.4.7')

const { lookOnStart, _resetLookForTests } = await import('../../components/WhatsNew.jsx')
const { installManagedGuards } = await import('./managed-mode.js')
const S = { workouts: [{ id: 'w1' }] }

beforeEach(() => {
  localStorage.clear()
  _resetLookForTests()
  mocks.openSheet = vi.fn()
})

it('the update notes stay out of a client diary, and the trainer still gets them at home', async () => {
  await lookOnStart(S, () => {})
  expect(mocks.openSheet).toHaveBeenCalledTimes(1)
  _resetLookForTests()
  installManagedGuards(window, { id: 'gDzEuZgmpoBd', name: 'Олег', kind: 'managed', lang: 'ru' })
  await lookOnStart(S, () => {})
  expect(mocks.openSheet).toHaveBeenCalledTimes(1)
})
