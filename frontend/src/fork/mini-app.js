// Whether this page is the Telegram Mini App (or a client's diary the trainer opened in it), known before anything
// is drawn. What a Mini App has no use for (the gym check-in with its NFC stickers, progress photos, install tips)
// is left out there and nowhere else.
import { isManagedMode } from './trainer/managed-mode.js'
import { isTelegramLaunch } from './telegram.js'

export const miniApp = () => isManagedMode() || isTelegramLaunch()
