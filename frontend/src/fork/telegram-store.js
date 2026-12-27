/* Sign-in through Telegram, inside the app's store. store/useStore.js calls telegramStore() first thing, sends its
   requests through the api() that comes back and hands its finished state to extend(); everything else is here.

   The Mini App has one identity: the one Telegram signed for this window. It replaces any old cookie BEFORE /me, the
   sync or the saved user's screens, and nobody else's sign-in is ever followed:
     - until the exchange is through nothing of the diary is read or written (`blocked`);
     - every request for the diary names its owner (X-OpenGym-User, checked by api/fork/index.js), because another
       Telegram window shares this origin and may have replaced the cookie under this one;
     - an answer that comes back after that happened is dropped, and the window asks to sign in again.
   In an ordinary browser none of this runs: api() is openGym's own and the state is as openGym made it. */
import { api as request } from '../lib/api.js'
import { t, setLang, baseLang } from '../lib/i18n.js'
import { effectiveLang } from '../lib/default-lang.js'
import { MOBILE } from '../lib/mobile.js'
import { DEMO } from '../lib/demo.js'
import { isTelegramLaunch, loadTelegram, prepareTelegram, telegramError } from './telegram.js'
import { capturePendingShare } from './plan-link.js'

const ANOTHER = 'В другой вкладке изменился аккаунт. Повторите вход через Telegram.'
const LEFT = 'Вы вышли из дневника. Для продолжения повторите вход через Telegram.'
// The words of the first screen, before it is drawn: on a phone new to the app it opened in English for a moment, and a
// sheet made in that moment (what's new) stayed English. As App.jsx sets it; a slow connection does not wait for it.
const languageOf = ({ S, config }) => {
  const l = effectiveLang(S, config), b = baseLang(l)
  return setLang(l, S.enParens?.[b] ?? true, S.enOnly?.[b] === true)
}
const DIARY = /^\/api\/data(\/rev)?(\?|$)/

const telegram = (status, message = '') => ({ telegram: { status, message } })
// Said as the end of the session, which it is for this window: openGym then keeps the copy and stops, where a 409
// would be merged with an answer that belongs to someone else.
const notOurs = () => Object.assign(new Error('account changed'), { status: 401, code: 'account-changed' })

/** Whether this page is a Telegram window with a sign-in of its own (not a client's diary, not an ordinary browser). */
export const inTelegram = () => !MOBILE && !DEMO && isTelegramLaunch()

/** `inner()`: the store's own functions, asked for when they are needed (they are declared after this runs). */
export function telegramStore(set, get, inner) {
  const on = inTelegram()
  let boot = null
  let uid = null       // whose window this is, once Telegram has said so
  let cleanup = null
  const status = () => get()?.telegram?.status
  const blocked = () => !['ready', 'adopting'].includes(status())
  const stop = message => set({ ready: false, ...telegram('error', message) })

  const diaryApi = async (path, opts) => {
    if (!DIARY.test(path)) return request(path, opts)
    const { currentSession, readOwner } = inner()
    const owner = currentSession().uid
    if (blocked() || !owner) throw notOurs()
    let answer
    try {
      answer = await request(path, { ...opts, headers: { ...opts?.headers, 'X-OpenGym-User': owner } })
    } catch (e) {
      if (e?.data?.code !== 'account-changed') throw e
      stop(ANOTHER)
      throw notOurs()
    }
    // Another window's sign-in shows in the owner on disk before its storage event reaches this one.
    if (readOwner() !== owner) throw notOurs()
    return answer
  }

  // Before openGym's own listener, which drops this window's copy when the owner changes under it: what the copy
  // still owes its account is put aside first, and the window stops instead of following the other sign-in.
  if (on) window.addEventListener('storage', e => {
    if (e.key !== 'gym_owner' || !uid || inner().readOwner() === uid) return
    inner().keepForPrevious(uid)
    uid = null
    stop(ANOTHER)
  })

  const still = () => { if (status() !== 'adopting' || inner().readOwner() !== uid) throw notOurs() }

  const signIn = async inFlight => {
    const store = inner()
    try {
      await Promise.allSettled(inFlight)
      const sdk = await loadTelegram()
      cleanup?.(); cleanup = prepareTelegram(sdk)
      // A link to a friend's plan (startapp=p_<id>) or a trainer's invitation: remembered here, shown once signed in.
      capturePendingShare(sdk)
      const cfg = await get().loadConfig()
      if (cfg?.telegram_login === false) throw Object.assign(new Error('disabled'), { status: 503 })
      const { user } = await request('/api/telegram/login', { method: 'POST', body: JSON.stringify({ initData: sdk.initData }) })
      if (!user?.id || typeof user.id !== 'string') throw new Error('bad-response')
      if (store.readOwner() !== user.id) await store.stopTimers()
      // A guest is not the Telegram identity. Its copy is kept for a manual export or import; even a running
      // workout must not be carried silently into a new, empty profile.
      if (!store.readOwner() && (store.hasData(get().S) || get().S.active)) {
        const all = await store.readStashes()
        const guest = 'device-' + Date.now().toString(36)
        const server = store.serverBase()
        all[store.stashKey(server, guest)] = { server, uid: guest, name: t('This device, before signing in'), at: Date.now(), state: store.clone(get().S) }
        if (!await store.writeStashes(all)) throw new Error('Не удалось сохранить локальные записи. Освободите память устройства и повторите вход.')
        store.forgetSync()
        store.persist(store.restartedState(get().S), false, false)
      }
      uid = user.id
      get().setUser(user, { adopt: { alwaysAsk: true } })
      set(telegram('adopting'))
      // Taking over what a guest logged here is a choice for later, through the ordinary backup tools.
      await get().adoptProfile(async () => false, { alwaysAsk: true })
      still()
      await get().loadConfig()
      await Promise.race([languageOf(get()), new Promise(r => setTimeout(r, 2000))])
      still()
      set(telegram('ready'))
      store.finishBoot()
    } catch (e) {
      get().setUser(null)
      if (status() !== 'error') stop(telegramError(e))
    }
  }

  // One exchange even when React's StrictMode runs the boot effect twice. A failed one is repeated only by the
  // button on the entry screen (shell.jsx); it never falls through to the previous browser login. `again`: the
  // server ended this window's session (the banner's «Sign in», components/ServerSync.jsx). What the copy still owes
  // is kept through it and sent once signed in.
  const bootTelegram = ({ again = false } = {}) => {
    if (boot) return boot
    if (!again && status() === 'ready' && get().user?.id === uid && inner().readOwner() === uid) return Promise.resolve()
    set({ ready: false, ...telegram('pending') })
    // Taken before setUser, which lets go of them: the new cookie waits for the old account's requests.
    const inFlight = inner().letGo().filter(Boolean)
    get().setUser(null)
    boot = signIn(inFlight).finally(() => { boot = null })
    return boot
  }

  return {
    on,
    api: on ? diaryApi : request,
    /** openGym's state with the Telegram part in it; in a Telegram window also its boot() and a guarded setUser(). */
    extend(state) {
      const own = { ...state, ...telegram(on ? 'pending' : 'off'), bootTelegram }
      if (!on) return own
      return {
        ...own,
        // main.jsx starts the media sync at once: a user remembered from the last visit must not authorize uploads.
        user: null,
        boot: bootTelegram,
        setUser(u, opts) {
          if (status() === 'ready') {
            if (u && u.id !== uid) throw new Error('Telegram identity must be verified again')
            if (!u) stop(LEFT)
          }
          return state.setUser(u, opts)
        },
      }
    },
  }
}
