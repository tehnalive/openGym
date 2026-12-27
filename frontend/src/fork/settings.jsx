/* The fork's part of Settings, for a profile that signed in through Telegram. views/Settings.jsx keeps openGym's pages
   and puts these in with one-line hooks. */
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { t } from '../lib/i18n.js'
import { localTZ } from '../lib/format.ts'
import { startTour, TUTORIALS, TUTORIAL_COPY, tutorialDone } from '../lib/tour.js'
import { openWhatsNew } from '../components/WhatsNew.jsx'
import { Row, Section, Switch } from '../components/ui.jsx'
import { SEARCH } from '../views/settings-pages.js'
import { drop } from './drop.js'
import { miniApp } from './mini-app.js'
import { ft } from './i18n.js'
import { APP_NAME, SOURCE_URL } from './brand.js'
import { toggleKbDebug, startKbDebug } from './kb-debug.js'

const toast = m => useUI.getState().toast(m)

// Rows the search must not lead to, because a Telegram profile has none of them: openGym's ways to sign in, its APK, its
// bug form, the browser's install tips, the gym check-in. mini-app.test.jsx compares the search with the pages.
const NOT_HERE = {
  account: ['Passkeys', 'Password', 'Add another device', 'Pair the mobile app', 'Sign out', 'Sign out everywhere', 'Account ID'],
  about: ['Get the Android app', 'Report a problem', 'In Chrome: ⋮ menu → Add to Home screen',
    'In Safari: Share → Add to Home Screen', 'In Chrome or Edge: the install icon in the address bar'],
  modules: ['Gym check-in'],
}
if (miniApp()) drop(SEARCH, r => NOT_HERE[r.page]?.includes(r.title))

const TUTORIAL_ICON = { plan: 'calendar', custom: 'plusCircle', edit: 'pencil', backup: 'folder' }

export { default as TrainerSettings } from './trainer/TrainerSettings.jsx'

/** Settings → About. The server updates the Mini App, and openGym's author neither ships nor supports it: no APK, no
 *  donation links, no bug form of theirs. What the licences ask for stays: the source of the running version (AGPL-3.0),
 *  what it is based on, and the media's attribution word for word (NOTICE.md). */
export function AboutPage() {
  const taps = useRef({ n: 0, at: 0 })
  const tour = flow => (useStore.getState().S.active ? toast(t('Finish your workout first, then the tour is all yours.')) : startTour(null, flow))
  // Seven quick taps on the version: keyboard diagnostics (kb-debug.js).
  const tapVersion = () => {
    const k = taps.current, now = Date.now()
    k.n = now - k.at < 1500 ? k.n + 1 : 1; k.at = now
    if (k.n < 7) return
    k.n = 0
    const on = toggleKbDebug()
    startKbDebug()
    toast(on ? 'Диагностика клавиатуры включена' : 'Диагностика клавиатуры выключена')
  }
  return <>
    <Section>
      <Row icon="info" iconTint="var(--grey)" title={t('Version')} value={'v' + __APP_VERSION__} onClick={tapVersion} />
      <Row icon="sparkles" iconTint="var(--orange)" title={t('What’s new in this version')} accessory="chevron" onClick={() => openWhatsNew()} />
    </Section>
    <Section title={t('Tutorials')}>
      <Row icon="lightbulb" iconTint="var(--yellow)" title={t('Show the tour again')} subtitle={t('A one-minute walk around the app')} accessory="chevron" onClick={() => tour()} />
      {TUTORIALS.map(f => {
        const [title, sub] = TUTORIAL_COPY[f]()
        return <Row key={f} icon={TUTORIAL_ICON[f]} iconTint="var(--yellow)" title={title} subtitle={sub} accessory="chevron"
          value={tutorialDone(f) ? t('Done') : null} onClick={() => tour(f)} />
      })}
    </Section>
    <div className="dim small sp-version">
      {APP_NAME} v{__APP_VERSION__} · {t('free & open source (AGPL v3)')}<br />
      <a href={SOURCE_URL} target="_blank" rel="noopener"><span>{t('Source code')}</span></a><br />
      Сервис создан на основе openGym.<br />
      {/* Attribution the media licence asks for word for word (agreement §8c), so it is not translated. */}
      Exercise media © Aliaksandr Makatserchyk, <a href="https://gymvisual.com/" target="_blank" rel="noopener"><span>Gym visual</span></a>, gymvisual.com.
      Media licensed for use in openGym only; see <a href="https://github.com/DuarteSantos8/openGym/blob/main/NOTICE.md" target="_blank" rel="noopener"><span>NOTICE.md</span></a>
    </div>
  </>
}

/** Settings → Account, below the server's block. No passkeys, passwords, pairing or sign-out: Telegram is the way in. */
export function AccountRows({ user, community }) {
  const nav = useNavigate()
  if (!user?.admin && !community) return null
  return <Section title={t('Account')}>
    {community && <Row icon="globe" iconTint="var(--blue)" title={t('Community')} subtitle={t('What people on this server shared')} accessory="chevron" onClick={() => nav('/community')} />}
    {user?.admin && <Row icon="crown" iconTint="var(--indigo)" title={t('Admin dashboard')} accessory="chevron" onClick={() => nav('/admin')} />}
  </Section>
}

/** Settings → Notifications: what the bot sends to the chat. */
export function TelegramMessages({ user }) {
  const [prefs, setPrefs] = useState({ workoutUpdates: false, weeklySummary: false })
  const [busy, setBusy] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const headers = { 'X-OpenGym-User': user.id }
  const save = body => api('/api/telegram/notifications', { method: 'PUT', headers, body: JSON.stringify(body) })

  useEffect(() => {
    let gone = false
    api('/api/telegram/notifications', { headers })
      .then(async result => {
        let current = result.preferences
        if (current.timezone !== localTZ()) {
          try { current = (await save({ ...current, timezone: localTZ() })).preferences }
          catch { /* Keep the saved timezone; a later settings save can update it. */ }
        }
        if (!gone) { setPrefs(current); setUnavailable(false) }
      })
      .catch(() => { if (!gone) setUnavailable(true) })
      .finally(() => { if (!gone) setBusy(false) })
    return () => { gone = true }
  }, [user.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const setPreference = async (key, value) => {
    setBusy(true)
    try {
      const result = await save({ ...prefs, [key]: value, timezone: localTZ() })
      setPrefs(result.preferences)
      setUnavailable(false)
    } catch { toast(t('Could not change notification settings')) }
    finally { setBusy(false) }
  }

  return <Section title={ft('Telegram bot messages')} footer={unavailable
    ? ft('Telegram bot notifications are unavailable on this server.')
    : ft('The weekly recap arrives on Monday morning in your local timezone.')}>
    <Row icon="chat" iconTint="var(--blue)" title={ft('Open the bot chat and press Start first')}
      subtitle={<a href="https://t.me/Gym_statsbot">{ft('Open the bot chat')}</a>} />
    <Row icon="dumbbell" iconTint="var(--orange)" title={ft('Workout updates')} subtitle={ft('A short summary after a newly saved workout.')}>
      <Switch checked={!!prefs.workoutUpdates} disabled={busy || unavailable} onChange={value => setPreference('workoutUpdates', value)} />
    </Row>
    <Row icon="chartLine" iconTint="var(--green)" title={ft('Weekly progress recap')} subtitle={ft('Workouts, working sets, volume and trained muscle groups.')}>
      <Switch checked={!!prefs.weeklySummary} disabled={busy || unavailable} onChange={value => setPreference('weeklySummary', value)} />
    </Row>
  </Section>
}
