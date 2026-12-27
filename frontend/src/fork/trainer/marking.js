// Saying whether a session was held: the request, the list taking the answer, the words. Used by the calendar, the sheet
// of a session and the sheet of the season ticket. One request per client at a time, so a double press sends one.
import { create } from 'zustand'
import { useUI } from '../../store/useUI.js'
import { trainerApi, errorText } from './trainer.js'
import { loadCabinet, patchClient } from './cabinet.js'
import { billable, cap, passLeft } from './visits.js'
import { menuSheet } from '../../sheets.jsx'

const toast = m => useUI.getState().toast(m)

/** linkId → true while something of theirs is on its way. */
export const useSending = create(() => ({}))
export async function once(linkId, job) {
  if (useSending.getState()[linkId]) return
  useSending.setState({ [linkId]: true })
  try { return await job() } finally { useSending.setState({ [linkId]: false }) }
}

const DONE = { burned: 'Списано', missed: 'Не списано' }
export const markVisit = (linkId, date, mark) => once(linkId, async () => {
  try {
    const { visits, pass } = await trainerApi.mark(linkId, date, mark)
    patchClient(linkId, { visits, pass })
    toast(pass ? (DONE[mark] || 'Отмечено') + ', ' + passLeft(pass) : 'Отмечено')
    loadCabinet()   // the percentages follow, and an older read still on its way is dropped
  } catch (e) { toast(errorText(e)) }
})

/** «Не было»: with a ticket, whether it is taken off is asked first. */
export function notHeld(client, date) {
  const mark = value => markVisit(client.linkId, date, value)
  if (!billable(client, date)) return mark('missed')
  menuSheet({
    title: client.name, subtitle: cap(passLeft(client.pass)),
    items: [
      { icon: 'minus', label: 'Списать с абонемента', onClick: () => mark('burned') },
      { icon: 'xmark', label: 'Не списывать', onClick: () => mark('missed') },
    ],
  })
}

/** The choices for one day as menu items, the present one ticked: `auto` is a day the server counted by its workout. */
export function markItems(client, date) {
  const now = client.visits?.[date] || ''
  const item = (icon, label, on, value) => ({ icon, label, on, onClick: () => markVisit(client.linkId, date, value) })
  return [
    item('check', 'Занятие было', now === 'came' || now === 'auto', 'came'),
    billable(client, date) && item('minus', 'Не было, списать', now === 'burned', 'burned'),
    item('xmark', client.pass ? 'Не было, не списывать' : 'Занятия не было', now === 'missed', 'missed'),
  ].filter(Boolean)
}
