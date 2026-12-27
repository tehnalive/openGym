/* The fork's start: the first import of main.jsx, so it runs before anything of openGym's.

   managed-mode.js goes first of all: in a client's diary opened by their trainer it puts the diary's own storage
   names and network rules in place before any other module reads a key or makes a request. */
import { isManagedMode } from './trainer/managed-mode.js'
import { startTelegramAwareMediaSync } from './telegram.js'
import { miniApp } from './mini-app.js'
import { setUnavailableModules } from '../lib/modules.js'
import { STATS_LINKS } from '../lib/page-layout.js'
import { drop } from './drop.js'
import { startKbDebug } from './kb-debug.js'
import { startSheetKeyboard } from './sheet-keyboard.js'

if (miniApp()) {
  // What a Mini App has no use for. openGym's own switches, so its screens, search and layout follow by themselves:
  // the gym check-in with its NFC stickers, and the progress photos (their route: shell.jsx).
  setUnavailableModules(['checkin'])
  drop(STATS_LINKS, l => l.id === 'photos')
  startSheetKeyboard()
}

// Keyboard diagnostics: off unless switched on in Settings → About (seven taps on the version).
if (typeof document !== 'undefined') queueMicrotask(() => startKbDebug())

/** main.jsx: photos and videos of a Telegram profile wait for its sign-in; a client's diary has none to sync. */
export const startOurMediaSync = (store, start) => { if (!isManagedMode()) startTelegramAwareMediaSync(store, start) }
