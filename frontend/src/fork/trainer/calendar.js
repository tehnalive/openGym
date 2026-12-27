/* The trainer's calendar (docs/telegram/TRAINER_MODE.md section 18): who comes on a date, what became of it, and the
   words for it. Pure. A date is 'YYYY-MM-DD' in the trainer's own zone. The rule of who is expected is the server's
   (api/fork/trainer.js expectedOn), copied by hand because the two images cannot import each other: calendar.test.js
   compares them. */

const pad = n => String(n).padStart(2, '0')
export const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
export const clockOf = d => pad(d.getHours()) + ':' + pad(d.getMinutes())
const at = iso => new Date(iso + 'T12:00:00')
export const addDays = (iso, n) => { const d = at(iso); d.setDate(d.getDate() + n); return isoOf(d) }
/** 1 = Monday .. 7 = Sunday. */
export const weekdayOf = iso => at(iso).getDay() || 7
export const weekOf = iso => { const mon = addDays(iso, 1 - weekdayOf(iso)); return Array.from({ length: 7 }, (_, i) => addDays(mon, i)) }
/** `n` weeks in a row with `iso` among them, counted from the week of `from`: choosing a day in the second one does not
 *  move the strip under the finger. */
export function weeksFrom(from, iso, n) {
  const start = weekOf(from)[0], days = Math.round((at(iso) - at(start)) / 864e5)
  const first = addDays(start, Math.floor(days / (7 * n)) * 7 * n)
  return Array.from({ length: n }, (_, i) => weekOf(addDays(first, 7 * i)))
}
/** The weeks that show the month of `iso`, each Monday to Sunday. */
export function monthOf(iso) {
  const month = iso.slice(0, 7), weeks = []
  for (let week = weekOf(month + '-01'); week[0].slice(0, 7) <= month; week = weekOf(addDays(week[0], 7))) weeks.push(week)
  return weeks
}
/** The same day of the month `n` months on, or that month's last day. */
export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number)
  const last = new Date(y, m + n, 0).getDate()
  return isoOf(new Date(y, m - 1 + n, Math.min(d, last), 12))
}

const isRec = x => !!x && typeof x === 'object' && !Array.isArray(x)
/** Whether the client comes on that date: { time, once? } (`once`: a change for this date only), or null. */
export function expectedOn(client, iso) {
  const own = isRec(client && client.dates) ? client.dates[iso] : undefined
  if (own === null) return null
  if (typeof own === 'string') return { time: own, once: true }
  const s = client && client.schedule, day = weekdayOf(iso)
  if (!s || !Array.isArray(s.days) || !s.days.includes(day) || (s.since && iso < s.since)) return null
  return { time: (isRec(s.times) ? s.times[day] : undefined) ?? s.time ?? '' }
}

export const TRAINED_BACK = 45    // how far back the server tells the days trained
export const DATES_AHEAD = 366    // and how far ahead a date may be changed

/** On pause that day. From today on it is the pause that is set now, before that the ones the server told about. */
export function awayOn(client, iso, today) {
  if (iso >= today) return !!client.pause && (client.pause.until == null || client.pause.until >= iso)
  return (Array.isArray(client.away) ? client.away : []).some(p => p.from <= iso && (p.to == null || iso <= p.to))
}

const joinedOn = client => { const d = new Date(client.since); return client.since && !Number.isNaN(+d) ? isoOf(d) : '' }

/** One client on one date, or null when there is nothing to show:
 *    planned   still to come            done      a workout is there
 *    missed    expected, gone by, none  extra     a workout on a day nobody planned
 *    past      gone by, and the trainer cannot see whether they trained
 *    off       cancelled for this date */
export function sessionOn(client, iso, today) {
  const comes = expectedOn(client, iso), away = awayOn(client, iso, today)
  const trained = Array.isArray(client.trained) && client.trained.includes(iso)
  const base = { client, linkId: client.linkId, name: client.name, date: iso, time: comes?.time || '', once: !!comes?.once, routine: (client.plan && client.plan[iso]) || '',
    mark: client.visits?.[iso] || '', answer: client.answers?.[iso] || '' }
  // A marked day is known whatever the plan or a pause say; `came` and `auto` stand for a workout.
  if (trained || base.mark === 'came' || base.mark === 'auto') return { ...base, state: comes && !away ? 'done' : 'extra' }
  if (base.mark) return { ...base, state: 'missed' }
  if (away) return null
  if (!comes) {
    const usual = client.dates?.[iso] === null && iso >= today ? expectedOn({ schedule: client.schedule }, iso) : null
    return usual ? { ...base, time: usual.time, state: 'off' } : null
  }
  if (iso >= today) return { ...base, state: 'planned' }
  const joined = joinedOn(client)
  if (iso < joined) return null
  const known = Array.isArray(client.trained) && iso > joined && iso >= addDays(today, -TRAINED_BACK)
  return { ...base, state: known ? 'missed' : 'past' }
}

const byTime = (a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.name.localeCompare(b.name, 'ru')
export const sessionsOn = (clients, iso, today) => (clients || []).map(c => sessionOn(c, iso, today)).filter(Boolean).sort(byTime)
/** Who would have come that day but is on pause. */
export const awayClients = (clients, iso, today) => (clients || []).filter(c => awayOn(c, iso, today) && expectedOn(c, iso) && !c.trained?.includes(iso) && !c.visits?.[iso])
/** Whether anybody has a day at all: the calendar explains itself while nobody has. */
export const anyPlan = clients => (clients || []).some(c => c.schedule?.days?.length || Object.values(c.dates || {}).some(v => typeof v === 'string'))

const minutes = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
/** The other clients of that date whose hour overlaps this one. */
export const nearby = (clients, iso, time, exceptId, today) => (!time ? [] : sessionsOn(clients, iso, today)
  .filter(s => s.linkId !== exceptId && s.time && s.state !== 'off' && Math.abs(minutes(s.time) - minutes(time)) < 60))
/** The next one today from this minute on. */
export const nextUp = (sessions, hhmm) => sessions.find(s => s.state === 'planned' && s.time && s.time >= hhmm) || null

/* ---- the words ---- */

const cap = s => s.charAt(0).toUpperCase() + s.slice(1)
const words = (iso, opts) => at(iso).toLocaleDateString('ru-RU', opts)
export const dateText = iso => words(iso, { day: 'numeric', month: 'long' })
export const shortDateText = iso => words(iso, { day: 'numeric', month: 'short' })
export const longDateText = iso => cap(words(iso, { weekday: 'long', day: 'numeric', month: 'long' }))
export const monthTitle = iso => cap(words(iso, { month: 'long' })) + ' ' + iso.slice(0, 4)
/** "21–27 декабря", "28 дек. – 3 янв." */
export const spanTitle = (a, b) => (a.slice(0, 7) === b.slice(0, 7) ? Number(a.slice(8)) + '–' + dateText(b) : shortDateText(a) + ' – ' + shortDateText(b))
/** "Сегодня, 27 декабря", "Завтра, …", "Вчера, …", else the weekday. */
export function dayTitle(iso, today) {
  const near = iso === today ? 'Сегодня' : iso === addDays(today, 1) ? 'Завтра' : iso === addDays(today, -1) ? 'Вчера' : ''
  return near ? near + ', ' + dateText(iso) : longDateText(iso)
}
