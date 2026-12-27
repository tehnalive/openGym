// @vitest-environment happy-dom
// The honest line about a free model reaches both places where a person says yes to the Coach, in the app's language.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import CoachNotice from './CoachNotice.jsx'
import { useStore } from '../store/useStore.js'
import { setLang } from '../lib/i18n.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root, host
const show = async () => { await act(async () => root.render(<CoachNotice />)); return host.textContent }
beforeEach(() => { host = document.createElement('div'); root = createRoot(host) })
afterEach(async () => { await act(async () => root.unmount()); await setLang('en') })

describe('the Coach notice', () => {
  it('is Russian in the Russian app, English in any other, and absent when the server has none', async () => {
    useStore.setState({ config: { coach_notice: { ru: 'Это бесплатная модель.', en: 'This is a free model.' } } })
    await setLang('ru')
    expect(await show()).toBe('Это бесплатная модель.')
    await setLang('en')
    await act(async () => root.render(null))
    expect(await show()).toBe('This is a free model.')
    await act(async () => useStore.setState({ config: {} }))
    expect(host.textContent).toBe('')
  })

  it('stands in the intake and in the question before the first request', () => {
    for (const file of ['views/CoachIntake.jsx', 'components/CoachConsentSheet.jsx']) {
      expect(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), file).toMatch(/<CoachNotice \/>/)
    }
  })
})
