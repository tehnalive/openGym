/* Sheets with a text field, in Telegram on iPhone (UI01). Telegram's WebView shrinks the window itself when the
   keyboard opens, a beat after the visual viewport already shrank: for that beat the two disagree by the keyboard's
   height, a sheet measured then is lifted by it, and openGym does not measure again, because the visual viewport has
   nothing more to report. So the window's own resize and Telegram's viewportChanged count too, and two late looks
   catch a window that settles quietly.

   openGym's sheets measure whenever NATIVE_KEYBOARD_EVENT is fired (lib/use-sheet-keyboard.js, components/ui.jsx):
   firing it is all this does, so those files stay as they are. */
import { NATIVE_KEYBOARD_EVENT } from '../lib/native-keyboard.js'

export const SETTLE_MS = [120, 450]

/** Starts listening; returns the function that stops. Nothing in a browser without a visual viewport. */
export function startSheetKeyboard(win = typeof window !== 'undefined' ? window : null) {
  const viewport = win?.visualViewport
  if (!win || !viewport) return () => {}
  let timers = []
  let tg = null
  const clear = () => { timers.forEach(id => win.clearTimeout(id)); timers = [] }
  const measure = () => win.dispatchEvent(new win.Event(NATIVE_KEYBOARD_EVENT))
  const settle = () => { clear(); timers = SETTLE_MS.map(ms => win.setTimeout(measure, ms)) }
  const moved = () => { measure(); settle() }
  viewport.addEventListener('resize', settle)
  viewport.addEventListener('scroll', settle)
  win.addEventListener('resize', moved)
  // Telegram's script loads after the app starts: bound when a field first gets the focus.
  const bind = () => { if (!tg && win.Telegram?.WebApp?.onEvent) { tg = win.Telegram.WebApp; tg.onEvent('viewportChanged', moved) } }
  bind()
  win.document.addEventListener('focusin', bind)
  return () => {
    clear()
    viewport.removeEventListener('resize', settle)
    viewport.removeEventListener('scroll', settle)
    win.removeEventListener('resize', moved)
    win.document.removeEventListener('focusin', bind)
    tg?.offEvent?.('viewportChanged', moved)
  }
}
