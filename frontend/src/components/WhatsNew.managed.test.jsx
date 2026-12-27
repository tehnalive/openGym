// @vitest-environment happy-dom
// The fork: a client's diary the trainer opened keeps its own storage, so the update notes would come up once per client.
import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ managed: false, openSheet: null }))
vi.mock('../lib/managed-mode.js', async load => ({ ...(await load()), isManagedMode: () => mocks.managed }))
vi.mock('../store/useUI.js', () => ({ useUI: { getState: () => ({ openSheet: mocks.openSheet, toast: () => {} }) } }))
vi.stubGlobal('__APP_VERSION__', '1.4.7')

const { lookOnStart, _resetLookForTests } = await import('./WhatsNew.jsx')
const S = { workouts: [{ id: 'w1' }] }

beforeEach(() => {
  localStorage.clear()
  _resetLookForTests()
  mocks.openSheet = vi.fn()
})

it('the update notes stay out of a client diary, and the trainer still gets them at home', async () => {
  mocks.managed = true
  await lookOnStart(S, () => {})
  expect(mocks.openSheet).not.toHaveBeenCalled()
  mocks.managed = false
  _resetLookForTests()
  await lookOnStart(S, () => {})
  expect(mocks.openSheet).toHaveBeenCalledTimes(1)
})
