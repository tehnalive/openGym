// The bar over a client's diary opened by their trainer (managed-mode.js): whose diary this is, whether it has reached the
// server, and with a tap the way to any other one. Also the ways in and out of a diary. Russian only, like the other
// trainer screens.
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { managedInfo, leaveManagedMode, enterManagedMode, enterReadonlyMode, isManagedMode, isReadonlyMode, runningWorkout, takeStart } from './managed-mode.js'
import { lastList } from './cabinet.js'
import { isoOf, longDateText, sessionOn } from './calendar.js'
import { effectiveLang } from '../../lib/default-lang.js'
import { confirmSheet, menuSheet } from '../../sheets.jsx'
import ProfileAvatar from '../ProfileAvatar.jsx'
import Icon from '../../components/Icon.jsx'

// The language the trainer's own app speaks: from one client's diary to the next it is the one the first was opened in.
const lang = () => {
  if (isManagedMode()) return managedInfo().lang
  const { S, config } = useStore.getState()
  return effectiveLang(S, config)
}

/** Open the diary of a client without Telegram. `more`: `from`, the page of the cabinet to come back to, and `start`. */
export const openManagedDiary = (id, name, more) => enterManagedMode(id, name, lang(), window, more)
/** Open a Telegram client's diary, read only. */
export const openReadonlyDiary = (id, name, grants, more) => enterReadonlyMode(id, name, lang(), grants, window, more)
/** Either, for a row of the cabinet's list. */
export const openDiary = (c, more) => (c.managed ? openManagedDiary(c.linkId, c.name, more) : openReadonlyDiary(c.linkId, c.name, c.grants, more))

/** Leave this diary without losing anything quietly: what it still owes the server goes first. A workout that is running
 *  stays on this device, in this diary; the cabinet and the list below show it, so nobody has to be asked about it. */
async function leaving(go) {
  const owed = () => !isReadonlyMode() && useStore.getState().unsyncedChanges().owed
  if (owed()) {
    useUI.getState().toast('Сохраняем дневник…')
    try { await useStore.getState().pushState() } catch { /* asked again below */ }
    if (owed()) {
      confirmSheet({
        title: 'Не всё сохранилось',
        message: 'Часть изменений пока только на этом устройстве. Они уйдут в дневник, когда вы откроете его снова при связи. Выйти?',
        confirmText: 'Выйти', cancelText: 'Остаться', onConfirm: go,
      })
      return
    }
  }
  go()
}
/** Back to the cabinet. */
export const leaveManagedDiary = () => leaving(() => leaveManagedMode())

/** "Whose diary?": every client, the ones training now first, then today's by the clock; the cabinet and the trainer's own. */
export function diariesSheet() {
  const here = managedInfo()?.id, today = isoOf(new Date())
  const rows = (lastList()?.clients || []).map(c => ({ c, running: !!runningWorkout(c.linkId), session: sessionOn(c, today, today) }))
  const at = r => (r.running ? '0' : r.session?.state === 'planned' ? '1' + (r.session.time || '99:99') : '2')
  rows.sort((a, b) => at(a).localeCompare(at(b)) || a.c.name.localeCompare(b.c.name, 'ru'))
  const sub = r => [
    r.running ? 'Идёт тренировка' : r.session?.state === 'planned' ? (r.session.time ? 'Сегодня в ' + r.session.time : 'Сегодня') : '',
    r.c.managed ? '' : 'Только чтение',
  ].filter(Boolean).join(' · ')
  menuSheet({
    title: 'Чей дневник открыть',
    sections: [
      { items: rows.map(r => ({
        lead: <ProfileAvatar user={{ id: r.c.linkId, name: r.c.name, avatarUrl: r.c.avatarUrl }} size={32} neutral />,
        label: r.c.name, sub: sub(r), on: r.c.linkId === here,
        onClick: () => { if (r.c.linkId !== here) leaving(() => openDiary(r.c, { from: managedInfo()?.from })) },
      })) },
      { items: [
        { icon: 'person', label: 'Кабинет тренера', onClick: leaveManagedDiary },
        { icon: 'house', label: 'Мой дневник', sub: runningWorkout() ? 'Идёт тренировка' : '', onClick: () => leaving(() => leaveManagedMode('', window, '/home')) },
      ] },
    ],
  })
}

export default function ManagedBar() {
  const info = managedInfo()
  const sync = useStore(s => s.sync)
  const ready = useStore(s => s.ready)
  const [face] = useState(() => lastList()?.clients.find(c => c.linkId === info?.id)?.avatarUrl)
  const ref = useRef(null)
  // What a client's diary has no use for is hidden by the styles (fork.css).
  useEffect(() => {
    const root = document.documentElement.dataset
    root.diary = info?.kind || 'managed'
    return () => { delete root.diary }
  }, [info])
  // Its height goes into --conn, as the connection banner's does, so the page starts below it.
  useEffect(() => {
    const el = ref.current
    const root = document.documentElement.style
    if (!el) return
    const fit = () => root.setProperty('--conn', el.offsetHeight + 'px')
    fit()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    ro?.observe(el)
    return () => { ro?.disconnect(); root.removeProperty('--conn') }
  }, [])
  // Opened from the cabinet to start a workout: the app's own Start is pressed once the diary is here. It knows today's
  // plan and a workout that is already running, and asks what to train when there is neither.
  useEffect(() => { if (ready && takeStart()) setTimeout(() => document.querySelector('#tabbar .start')?.click(), 0) }, [ready])
  const trouble = !!sync && (sync.offline || sync.status === 'error' || sync.status === 'auth' || !!sync.lastError)
  const saving = !!sync && !trouble && (sync.status === 'pending' || sync.pending)
  const name = info?.name || 'Подопечный'
  return <button ref={ref} type="button" className="managed-bar" aria-haspopup="dialog" aria-label={`Дневник: ${name}. Открыть другой`} onClick={diariesSheet}>
    <ProfileAvatar user={{ id: info?.id, name, avatarUrl: face }} size={26} neutral />
    <strong>{name}</strong>
    <Icon name="chevronDown" />
    <span className="managed-bar-sub" role="status">{trouble ? 'Нет связи, данные на устройстве' : saving ? 'Сохраняется…' : isReadonlyMode() ? 'Только чтение' : ''}</span>
  </button>
}

/** The trainer's own session ended while the diary was open: the way out is the cabinet, which signs in again. */
export function ManagedEnded() {
  return <main className="telegram-entry" lang="ru">
    <h1>Сессия закончилась</h1>
    <p role="alert">Вход тренера больше не действует. Вернитесь в кабинет: изменения, которые не успели уйти, останутся в этом дневнике на устройстве.</p>
    <button className="btn primary" onClick={() => leaveManagedMode()}>В кабинет</button>
  </main>
}

/** Home's title in a client's diary: no greeting, the name is the client's and stands in the bar above. The trainer's own
 *  note about them is the first thing to see. Null elsewhere. */
export function managedTitle() {
  if (!isManagedMode()) return null
  const note = lastList()?.clients.find(c => c.linkId === managedInfo().id)?.note
  return <><h1>Сегодня</h1><div className="sub">{longDateText(isoOf(new Date()))}</div>{note && <div className="sub managed-note">{note}</div>}</>
}
