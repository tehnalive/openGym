/* What the fork adds to the app's shell. App.jsx keeps openGym's code and calls in here with one-line hooks:

     TelegramGate    nothing of the app is mounted before Telegram has said who this is
     useForkShell    whose diary is open, its language, and the screens that come before openGym's own (`view`)
     ForkLayer       the bar over a client's diary, or the offers that wait for a signed-in Telegram profile */
import { useEffect, useRef, useState } from 'react'
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { api } from '../lib/api.js'
import { hideBoot } from '../lib/boot.js'
import { showsDashboard } from '../lib/trainer-api.js'
import { lazyView } from '../components/LazyView.jsx'
import Home from '../views/Home.jsx'
import Plan from '../views/Plan.jsx'
import Workout from '../views/Workout.jsx'
import { isManagedMode, isReadonlyMode, managedInfo, shownLang, cameBack } from './trainer/managed-mode.js'
import ManagedBar, { ManagedEnded } from './trainer/ManagedBar.jsx'
import TrainerConsentGate from './trainer/TrainerConsent.jsx'
import TrainerOfferGate from './trainer/TrainerOffer.jsx'
import TrainerDayGate from './trainer/TrainerDayGate.jsx'
import FirstRunOnboarding, { needsFirstRunOnboarding } from './FirstRunOnboarding.jsx'
import SharedPlanGate from './SharedPlan.jsx'
import { loadTelegram, prepareTelegram } from './telegram.js'
import { APP_NAME } from './brand.js'

const named = (load, name) => lazyView(() => load().then(m => ({ default: m[name] })))
const readonly = () => import('./trainer/ReadonlyDiary.jsx')
const ReadonlyHome = named(readonly, 'ReadonlyHome')
const ReadonlyHistory = named(readonly, 'ReadonlyHistory')
const ReadonlyMeasures = named(readonly, 'ReadonlyMeasures')
const ReadonlyStats = named(readonly, 'ReadonlyStats')
// The cabinet's screens, fetched ahead for a trainer once the app is up, as App.jsx does with openGym's own.
const cabinet = []
const TrainerCalendar = lazyView(() => import('./trainer/TrainerCalendar.jsx'), cabinet)
const TrainerClients = lazyView(() => import('./trainer/TrainerClients.jsx'), cabinet)
const TrainerTemplates = lazyView(() => import('./trainer/TrainerTemplates.jsx'), cabinet)
const TrainerClient = lazyView(() => import('./trainer/TrainerClient.jsx'), cabinet)
const TrainerManaged = lazyView(() => import('./trainer/TrainerManaged.jsx'), cabinet)
const ManagedSettings = lazyView(() => import('./trainer/ManagedSettings.jsx'))
const RoutineEdit = lazyView(() => import('../views/RoutineEdit.jsx'))
const Stats = lazyView(() => import('../views/Stats.jsx'))
const History = lazyView(() => import('../views/History.jsx'))
const Muscles = lazyView(() => import('../views/Muscles.jsx'))
const StructuralBalance = lazyView(() => import('../views/StructuralBalance.jsx'))
const Measurements = lazyView(() => import('../views/Measurements.jsx'))
const Tools = lazyView(() => import('../views/Tools.jsx'))
const Journal = lazyView(() => import('../views/Journal.jsx'))

const home = <Route path="*" element={<Navigate to="/home" replace />} />

// A Telegram client's diary opened read only: only the screens that read. No Start, Plan, workout, exercise library
// or settings route exists here, so nothing can be reached that would write.
const readonlyRoutes = l => <Routes location={l}>
  <Route path="/home" element={<ReadonlyHome />} />
  <Route path="/history" element={<ReadonlyHistory />} />
  <Route path="/measurements" element={<ReadonlyMeasures />} />
  <Route path="/stats" element={<ReadonlyStats />} />
  {home}
</Routes>

// The diary of a client without Telegram, kept by the trainer: a list of what is there rather than of what is not, so
// a screen new in openGym stays out until somebody decided it belongs here. No exercise library, Coach, trainer screens
// or admin: the client's account is not the trainer's to run.
const managedRoutes = l => <Routes location={l}>
  <Route path="/home" element={<Home />} />
  <Route path="/plan" element={<Plan />} />
  <Route path="/plan/r/:id" element={<RoutineEdit />} />
  <Route path="/workout" element={<Workout />} />
  <Route path="/stats" element={<Stats />} />
  <Route path="/history" element={<History />} />
  <Route path="/muscles" element={<Muscles />} />
  <Route path="/structural-balance" element={<StructuralBalance />} />
  <Route path="/measurements" element={<Measurements />} />
  <Route path="/tools" element={<Tools />} />
  <Route path="/journal" element={<Journal />} />
  <Route path="/settings" element={<ManagedSettings />} />
  {home}
</Routes>

const trainerRoutes = l => <Routes location={l}>
  <Route path="/trainer" element={<TrainerCalendar />} />
  <Route path="/trainer/clients" element={<TrainerClients />} />
  <Route path="/trainer/templates" element={<TrainerTemplates />} />
  <Route path="/trainer/m/:linkId" element={<TrainerManaged />} />
  <Route path="/trainer/:linkId" element={<TrainerClient />} />
  {home}
</Routes>

// Screens of openGym a Mini App has no use for, and where their address leads instead.
const ELSEWHERE = { '/progress-photos': '/stats', '/assistants': '/settings' }

// The side a trainer was on last, the cabinet or the own diary: the app opens there again (TRAINER_MODE.md 5.0).
const SIDE = 'gym_trainer_side'
const START = /^\/(home)?$|^\/tgWebApp/   // where a start lands by itself: Telegram's own launch parameters are in the address too
function useSide(trainer) {
  const { pathname } = useLocation(), navigate = useNavigate()
  const started = useRef(false)
  const inCabinet = /^\/trainer(\/|$)/.test(pathname)
  useEffect(() => {
    if (!trainer) return
    try {
      if (!started.current && !cameBack() && START.test(pathname) && localStorage.getItem(SIDE) === 'cabinet') navigate('/trainer', { replace: true })
      else localStorage.setItem(SIDE, inCabinet ? 'cabinet' : 'diary')
    } catch { /* storage blocked: the app opens on Home */ }
    started.current = true
  }, [trainer, inCabinet])   // eslint-disable-line react-hooks/exhaustive-deps -- a move between the two sides, not every page
}

export function useForkShell() {
  const managed = isManagedMode()
  const config = useStore(s => s.config)
  const authed = useStore(s => !!(s.user || s.isGuest()))
  const inTelegram = useStore(s => s.telegram?.status === 'ready')
  const trainer = useStore(s => !managed && !!s.user?.trainer) && inTelegram
  useSide(trainer)
  useEffect(() => {
    if (!trainer) return
    const id = setTimeout(() => cabinet.forEach(load => load().catch(() => {})), 800)
    return () => clearTimeout(id)
  }, [trainer])
  const [preview, setPreview] = useState(() => import.meta.env.DEV && new URLSearchParams(window.location.search).get('firstRunPreview') === '1')
  const firstRun = useStore(s => !managed && s.ready && !!(s.user || s.isGuest()) && !s.needsMobileOnboarding && !s.permSteps
    && (preview || (inTelegram && needsFirstRunOnboarding(s.S))))
  return {
    managed, inTelegram, firstRun,
    // A client's diary speaks the trainer's language (the flag from the cabinet), never the client's document's.
    lang: managed ? shownLang(managedInfo(), null) : null,
    /** The fork's screen for this address, or null for openGym's. */
    view(l) {
      if (managed) return !authed ? <ManagedEnded /> : isReadonlyMode() ? readonlyRoutes(l) : managedRoutes(l)
      if (firstRun) return <FirstRunOnboarding onFinish={() => setPreview(false)} />
      if (!inTelegram) return null
      if (ELSEWHERE[l.pathname]) return <Navigate to={ELSEWHERE[l.pathname]} replace />
      // openGym's own trainer dashboard answers at the same addresses where the server runs with TRAINERS=on
      // (never together with TELEGRAM_ONLY), for someone who trains there.
      return /^\/trainer(\/|$)/.test(l.pathname) && !showsDashboard(config) ? trainerRoutes(l) : null
    },
  }
}

/** Over the pages. `children`: openGym's own connection banner. `blocked`: the first screens are not through yet. */
export function ForkLayer({ fork, blocked, children }) {
  if (fork.managed) return <ManagedBar />
  return <>
    {children}
    {/* A plan a friend sent, a trainer's invitation, a program the trainer handed over (TRAINER_MODE.md section 17):
        each opens by itself once the app is past sign-in and the first screens. */}
    {fork.inTelegram && <>
      <SharedPlanGate blocked={blocked} />
      <TrainerConsentGate blocked={blocked} />
      <TrainerOfferGate blocked={blocked} />
      <TrainerDayGate blocked={blocked} />
    </>}
  </>
}

// How long the entry waits behind the boot picture before it says in words what it is doing: well before the boot
// watchdog in index.html (10 s) calls the start too slow.
const SAY_AFTER_MS = 4000

/** Keeps the app unmounted (its effects, stored user and history belong to the old browser session) until the Mini App
 *  has established the current Telegram identity. Everything passes straight through outside Telegram. */
export function TelegramGate({ children }) {
  const telegram = useStore(s => s.telegram)
  const retry = useStore(s => s.bootTelegram)
  const waiting = !!telegram && !['off', 'ready'].includes(telegram.status)
  const failed = telegram?.status === 'error'
  // The boot picture covers the whole screen until the app draws. This screen is one to see too: the reason a sign-in
  // failed and its button used to stay underneath, and the watchdog told people to reload instead.
  useEffect(() => {
    if (!waiting) return
    if (failed) { hideBoot(); return }
    const id = setTimeout(hideBoot, SAY_AFTER_MS)
    return () => clearTimeout(id)
  }, [waiting, failed])
  // A client's diary opened by their trainer: still inside Telegram, so the window's size and safe area follow it as in
  // the rest of the app; and the diary must still be the trainer's to open: asked at once, managed-mode.js acts on it.
  useEffect(() => {
    if (!isManagedMode()) return
    loadTelegram().then(prepareTelegram).catch(() => { /* a plain browser: nothing to follow */ })
    api('/api/data/rev').catch(() => { /* gone: the page is on its way back; no connection: the bar says so */ })
  }, [])
  if (!waiting) return children
  return <main lang="ru" className="telegram-entry" aria-busy={!failed}>
    <h1>{APP_NAME}</h1>
    {failed ? <>
      <p role="alert">{telegram.message}</p>
      <button className="btn primary" onClick={() => retry()}>Повторить вход</button>
    </> : <p role="status">Подключаем ваш дневник через Telegram…</p>}
  </main>
}
