/* What the cabinet's screens share: the trainer's own numbers, the clients as the server lists them, and the archive.
   Read once for all of them and read again whenever a screen opens or the app comes back to the front; until the answer is
   there, the last list this tab has seen is shown, so coming back from a client's diary (a page load) draws at once.

   That copy is the list only (names, days, marks), in sessionStorage, and it goes when the server says the profile is not a
   trainer's. A client's document is never kept here (docs/telegram/TRAINER_MODE.md 5.2). */
import { useEffect } from 'react'
import { create } from 'zustand'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { LIST, takeManagedNotice } from './managed-mode.js'
import { trainerApi, errorText } from './trainer.js'

const EMPTY = { uid: null, me: null, clients: null, archived: [], error: '' }
export const useCabinet = create(() => ({ ...EMPTY }))
export const resetCabinet = () => useCabinet.setState({ ...EMPTY })

/** The last list this tab has seen, or null. In a client's diary this is what there is to switch to. */
export function lastList() {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(LIST))
    return v && Array.isArray(v.clients) ? v : null
  } catch { return null }
}
function keepList() {
  const { uid, me, clients, archived } = useCabinet.getState()
  try {
    if (me?.enabled && clients) window.sessionStorage.setItem(LIST, JSON.stringify({ uid, me, clients, archived }))
    else window.sessionStorage.removeItem(LIST)
  } catch { /* full or blocked: the next visit waits for the answer */ }
}

const KNOWN = 'gym_trainer_links'
/** The client was deleted, or closed the access: the copy of the diary on this device goes too (TRAINER_MODE.md 5.2). Only
 *  of those this very trainer had in the list before, because another Telegram account may keep its own on this phone. */
function dropGone(uid, ids) {
  try {
    const all = JSON.parse(localStorage.getItem(KNOWN)) || {}
    const gone = (all[uid] || []).filter(id => !ids.includes(id)).map(id => 'm:' + id + ':')
    const names = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    for (const name of names) if (gone.some(prefix => name.startsWith(prefix))) localStorage.removeItem(name)
    localStorage.setItem(KNOWN, JSON.stringify({ ...all, [uid]: ids }))
  } catch { /* no storage here: no copy either */ }
}

let reading = 0
/** Read it all again. Only the newest answer counts. */
export async function loadCabinet() {
  const uid = useStore.getState().user?.id, n = ++reading
  if (!uid) return
  if (useCabinet.getState().uid !== uid) {
    const last = lastList()
    useCabinet.setState({ ...EMPTY, uid, ...(last?.uid === uid ? { me: last.me, clients: last.clients, archived: last.archived || [] } : {}) })
  }
  const [me, list] = await Promise.allSettled([trainerApi.me(), trainerApi.clients()])
  if (n !== reading) return
  if (me.status === 'fulfilled' && !me.value.trainer?.enabled) {
    useCabinet.setState({ ...EMPTY, uid, me: { enabled: false } })
    keepList()
  } else if (me.status === 'fulfilled' && list.status === 'fulfilled') {
    const clients = list.value.clients || [], archived = list.value.archived || []
    useCabinet.setState({ me: me.value.trainer, clients, archived, error: '' })
    keepList()
    // An archived diary the trainer keeps may hold entries not sent yet; a Telegram client's is only for reading.
    dropGone(uid, [...clients, ...archived.filter(c => c.managed)].map(c => c.linkId))
  } else useCabinet.setState({ error: errorText((me.reason || list.reason)) })
}

/** What a screen changed on one client shows at once; the server's list follows. */
export function patchClient(linkId, change) {
  useCabinet.setState(s => ({ clients: (s.clients || []).map(c => (c.linkId === linkId ? { ...c, ...change } : c)) }))
  keepList()
}

/** The cabinet for a screen: reads it when the screen opens and when the app comes back to the front. */
export function useCabinetData() {
  useEffect(() => {
    // Sent back from a client's diary that could not be opened (managed-mode.js): said once.
    const notice = takeManagedNotice()
    if (notice) useUI.getState().toast(notice)
    loadCabinet()
    const back = () => { if (!document.hidden) loadCabinet() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [])
  return useCabinet()
}
