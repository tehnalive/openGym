// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { sheetKeyboardInsets } from '../lib/use-sheet-keyboard.js'
import { NATIVE_KEYBOARD_EVENT } from '../lib/native-keyboard.js'
import { startSheetKeyboard } from './sheet-keyboard.js'

// Telegram's iOS WebView (UI01, seen on an iPhone 02:25): the visual viewport shrinks to what the
// keyboard leaves while the window is still full height, and only a beat later the window shrinks
// to match. The inset measured in between must not stay.
function target() {
  const on = {}
  return {
    on,
    addEventListener: (n, f) => { (on[n] ||= []).push(f) },
    removeEventListener: (n, f) => { on[n] = (on[n] || []).filter(x => x !== f) },
    dispatchEvent: e => (on[e.type] || []).forEach(f => f(e)),
  }
}
/** A window with a sheet open in it, which measures as openGym's do: on the viewport's resize and on the event. */
function fakeWindow({ innerHeight, vvHeight }) {
  const win = {
    ...target(), innerHeight, Event,
    document: { ...target(), documentElement: { style: { getPropertyValue: () => '' } } },
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: id => clearTimeout(id),
    visualViewport: { ...target(), height: vvHeight, offsetTop: 0 },
    seen: [],
  }
  const measure = () => win.seen.push(sheetKeyboardInsets(win).bottomInset)
  win.visualViewport.addEventListener('resize', measure)
  win.addEventListener(NATIVE_KEYBOARD_EVENT, measure)
  return win
}

describe('keyboard inset while the window itself resizes', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('a sheet is lifted by 345 px in between, and by none once the window has caught up', () => {
    const win = fakeWindow({ innerHeight: 824, vvHeight: 479 })
    const stop = startSheetKeyboard(win)
    win.visualViewport.dispatchEvent(new Event('resize'))   // keyboard starts: window still 824
    expect(win.seen.at(-1)).toBe(345)
    win.innerHeight = 479
    win.dispatchEvent(new Event('resize'))                  // Telegram shrinks the window
    expect(win.seen.at(-1)).toBe(0)
    stop()
  })

  it('it is measured once more after the events stop, for a window that settles quietly', () => {
    const win = fakeWindow({ innerHeight: 824, vvHeight: 479 })
    const stop = startSheetKeyboard(win)
    win.visualViewport.dispatchEvent(new Event('resize'))
    win.innerHeight = 479                                   // no event for this
    vi.advanceTimersByTime(200)
    expect(win.seen.at(-1)).toBe(0)
    stop()
  })

  it('follows Telegram\'s own viewport event, whose script comes later, and stops listening', () => {
    const win = fakeWindow({ innerHeight: 479, vvHeight: 479 })
    const handlers = {}
    const stop = startSheetKeyboard(win)
    win.Telegram = { WebApp: { onEvent: (n, f) => { handlers[n] = f }, offEvent: n => { delete handlers[n] } } }
    win.document.dispatchEvent(new Event('focusin'))
    handlers.viewportChanged()
    expect(win.seen).toEqual([0])
    stop()
    expect(handlers.viewportChanged).toBeUndefined()
    expect(win.on.resize).toEqual([])
    expect(win.visualViewport.on.scroll).toEqual([])
    vi.advanceTimersByTime(1000)
    expect(win.seen).toEqual([0])
  })

  it('does nothing where there is no visual viewport', () => {
    expect(startSheetKeyboard({ visualViewport: null })).toBeTypeOf('function')
  })

  it('both kinds of sheet of openGym still listen to the event this fires', () => {
    for (const f of ['lib/use-sheet-keyboard.js', 'components/ui.jsx'])
      expect(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), f).toMatch(/addEventListener\(NATIVE_KEYBOARD_EVENT, \w+\)/)
  })
})
