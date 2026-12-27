/* Sessions held and the season ticket, as the screens word them (TRAINER_MODE.md section 19). Pure. The server keeps the
   journal and counts the ticket (api/fork/visits.js); here are only the questions a screen asks of its answer. A server
   or a stored list from before has no `visits` and no `pass`, and then nothing is asked and nothing is said. */
import { addDays, sessionsOn } from './calendar.js'
import { plural } from '../plan-link.js'

export const MARK_BACK = 60        // how old a day may be marked, as the server
export const UNMARKED_BACK = 14    // and how far back the calendar reminds of one
const START_AFTER_MIN = 60         // a diary the trainer keeps: before this there is «Начать» to press
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1)

const minutes = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const isRec = x => !!x && typeof x === 'object' && !Array.isArray(x)

/** Whether the trainer is still to say if this session (of sessionOn) was held. */
export function needsMark(s, today, clock) {
  if (!isRec(s.client.visits) || s.mark) return false
  if (s.date < today) return (s.state === 'missed' || s.state === 'past') && s.date >= addDays(today, -MARK_BACK)
  if (s.date !== today || s.state !== 'planned' || !s.time || !clock) return false
  return minutes(clock) - minutes(s.time) >= (s.client.managed ? START_AFTER_MIN : 0)
}

/** Whether the day can be given a mark at all. A workout without a ticket has nothing left to say. */
export function canMark(client, iso, today) {
  if (!isRec(client.visits) || iso > today || iso < addDays(today, -MARK_BACK)) return false
  const mark = !!client.visits[iso], trained = trainedOn(client, iso)
  if (client.dates?.[iso] === null && !mark && !trained) return false   // cancelled, and nothing happened
  return !!client.pass || mark || !trained
}
/** Whether a session of that day is counted against the ticket. */
export const billable = (client, iso) => !!client.pass && iso >= client.pass.since

/** Days with sessions still unmarked, for those with a ticket: the oldest first, today not among them. */
export function unmarked(clients, today) {
  const out = []
  for (let n = UNMARKED_BACK; n > 0; n--) {
    const iso = addDays(today, -n)
    out.push(...sessionsOn((clients || []).filter(c => billable(c, iso)), iso, today).filter(s => needsMark(s, today, '')))
  }
  return out
}

/** "осталось 4 из 10", "осталось 2 из 10 и ещё 10", "абонемент закончился", "занятий в долг: 2". */
export function passLeft(pass) {
  if (!pass) return ''
  if (pass.left < 0) return 'занятий в долг: ' + -pass.left
  if (pass.left === 0) return 'абонемент закончился'
  return `осталось ${pass.size - pass.used} из ${pass.size}` + (pass.ahead ? ` и ещё ${pass.ahead}` : '')
}
/** The same for a session still to come today, which is not counted yet: { text, warn? } or null. */
export function passNow(pass) {
  if (!pass) return null
  if (pass.left === 1) return { text: 'последнее занятие', warn: true }
  if (pass.left <= 0) return { text: 'абонемент закончился', warn: true }
  return { text: passLeft(pass) }
}
export const passWarn = pass => !!pass && pass.left <= 1
/** Why the client is under "Нужно внимание", or ''. */
export function passSignal(pass) {
  if (!passWarn(pass)) return ''
  return pass.left === 1 ? 'Осталось последнее занятие' : cap(passLeft(pass))
}

export const MARK_WORDS = { came: 'Было', auto: 'Было', burned: 'Не было, списано', missed: 'Не было' }
export const lessonsWord = n => `${n} ${plural(n, 'занятие', 'занятия', 'занятий')}`
/** Whether the session of that day has a workout in the diary. */
export const trainedOn = (client, iso) => !!client.trained?.includes(iso)
