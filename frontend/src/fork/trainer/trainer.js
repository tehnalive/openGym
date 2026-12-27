// Trainer mode, stage 1 (TG14): the client side of /api/trainer/* and the pure helpers its screens use.
// Text is Russian only, like the other Telegram-only screens (SharedPlan.jsx, the entry gate).
//
// A trainer's view of a client is held in memory by the screen and never put in the store, in
// localStorage or in a backup: the client's data must not end up in the trainer's own profile.
import { api } from '../../lib/api.js'
import { useStore } from '../../store/useStore.js'
import { loadOfWorkouts, muscleBalanceWindow, MUSCLE_NAME, inMuscleOrder } from '../../lib/muscles.ts'
import { setsDone } from '../../lib/history.ts'
import { t } from '../../lib/i18n.js'
import { isoOf } from './calendar.js'
import { plural } from '../plan-link.js'
import { passLeft, passSignal } from './visits.js'

export const SECTIONS = [
  { key: 'history', label: 'История тренировок', short: 'История' },
  { key: 'measures', label: 'Замеры и вес', short: 'Замеры' },
  { key: 'stats', label: 'Статистика по мышцам', short: 'Мышцы' },
]

/** What the consent screen offers. `stats` is held back until `history` is on: the muscle numbers are
 *  counted from the workouts, so the server does not open one without the other. */
export const normalizeGrants = g => {
  const out = { history: !!g?.history, measures: !!g?.measures, stats: !!g?.stats }
  if (out.stats && !out.history) out.stats = false
  return out
}
export const anyGrant = g => !!(g && (g.history || g.measures || g.stats))
export const grantsText = g => {
  const list = SECTIONS.filter(s => g?.[s.key]).map(s => s.label.toLowerCase())
  return list.length ? list.join(', ') : 'ничего'
}

/** Whether the consent button may be pressed: the 18+ box and at least one section. */
export const canConsent = ({ age, grants }) => !!age && anyGrant(grants)

// One header for every call: a tab that captured another profile is refused by the server.
const headers = () => {
  const id = useStore.getState().user?.id
  return id ? { 'X-OpenGym-User': id } : {}
}
const call = (path, method = 'GET', body) =>
  api(path, { method, headers: headers(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

export const trainerApi = {
  me: () => call('/api/trainer/me'),
  setRole: (enabled, ageConfirmed) => call('/api/trainer/me', 'PUT', { enabled, ...(enabled ? { ageConfirmed: !!ageConfirmed } : {}) }),
  invite: (body = {}) => call('/api/trainer/invites', 'POST', body),
  invites: () => call('/api/trainer/invites'),
  revokeInvite: id => call('/api/trainer/invites/' + encodeURIComponent(id), 'DELETE'),
  preview: token => call('/api/trainer/invites/preview?t=' + encodeURIComponent(token)),
  accept: (token, ageConfirmed, grants) => call('/api/trainer/invites/accept', 'POST', { token, ageConfirmed, grants }),
  clients: () => call('/api/trainer/clients'),
  clientData: linkId => call('/api/trainer/clients/' + encodeURIComponent(linkId) + '/data'),
  setSchedule: (linkId, schedule) => call('/api/trainer/links/' + encodeURIComponent(linkId) + '/schedule', 'PUT', { ...schedule, tz: localTz() }),
  // Single dates: [{ date, time } | { date, off: true } | { date, reset: true }]. A moved session is one of each.
  setDates: (linkId, changes) => call('/api/trainer/links/' + encodeURIComponent(linkId) + '/dates', 'PUT', { changes, tz: localTz() }),
  // Sessions held, the season ticket and the bot's questions (section 19).
  mark: (linkId, date, mark) => call('/api/trainer/links/' + encodeURIComponent(linkId) + '/visits', 'PUT', { date, mark, tz: localTz() }),
  pass: (linkId, body) => call('/api/trainer/links/' + encodeURIComponent(linkId) + '/pass', 'PUT', { ...body, tz: localTz() }),
  reminders: (linkId, on) => call('/api/trainer/links/' + encodeURIComponent(linkId) + '/reminders', 'PUT', { on, tz: localTz() }),
  endLink: linkId => call('/api/trainer/links/' + encodeURIComponent(linkId), 'DELETE'),
  // Pause and archive of a client: the trainer's time zone goes with them, the days are counted in it.
  pause: (linkId, { until = null, reason = '' } = {}) => call('/api/trainer/links/' + encodeURIComponent(linkId) + '/pause', 'PUT', { until, ...(reason ? { reason } : {}), tz: localTz() }),
  resume: linkId => call('/api/trainer/links/' + encodeURIComponent(linkId) + '/pause', 'DELETE', { tz: localTz() }),
  archive: linkId => call('/api/trainer/links/' + encodeURIComponent(linkId) + '/archive', 'POST', { tz: localTz() }),
  restore: linkId => call('/api/trainer/links/' + encodeURIComponent(linkId) + '/restore', 'POST', { tz: localTz() }),
  // Managed clients: a diary the trainer keeps for someone without Telegram.
  addManaged: body => call('/api/trainer/managed', 'POST', body),
  managed: linkId => call('/api/trainer/managed/' + encodeURIComponent(linkId)),
  managedOps: (linkId, ops, baseRev) => call('/api/trainer/managed/' + encodeURIComponent(linkId) + '/ops', 'POST', { ops, ...(baseRev == null ? {} : { baseRev }) }),
  managedExport: linkId => call('/api/trainer/managed/' + encodeURIComponent(linkId) + '/export'),
  deleteManaged: linkId => call('/api/trainer/managed/' + encodeURIComponent(linkId), 'DELETE', { confirm: true }),
  // Templates and copying routines (section 17 of docs/telegram/TRAINER_MODE.md).
  templates: () => call('/api/trainer/templates'),
  template: id => call('/api/trainer/templates/' + encodeURIComponent(id)),
  createTemplate: body => call('/api/trainer/templates', 'POST', body),
  changeTemplate: (id, body) => call('/api/trainer/templates/' + encodeURIComponent(id), 'PUT', body),
  deleteTemplate: id => call('/api/trainer/templates/' + encodeURIComponent(id), 'DELETE'),
  templateFromClient: (linkId, body) => call('/api/trainer/templates/from-client/' + encodeURIComponent(linkId), 'POST', body),
  assignTemplate: (id, linkIds, requestId) => call('/api/trainer/templates/' + encodeURIComponent(id) + '/assign', 'POST', { linkIds, ...(requestId ? { requestId } : {}) }),
  managedRoutines: linkId => call('/api/trainer/managed/' + encodeURIComponent(linkId) + '/routines'),
  copyRoutines: (linkId, routineIds, toLinkIds, requestId) => call('/api/trainer/managed/' + encodeURIComponent(linkId) + '/routines/copy', 'POST', { routineIds, toLinkIds, ...(requestId ? { requestId } : {}) }),
  // A client who signed in with Telegram answers an offer of the trainer.
  offer: id => call('/api/trainer/offers/' + encodeURIComponent(id)),
  acceptOffer: id => call('/api/trainer/offers/' + encodeURIComponent(id) + '/accept', 'POST', {}),
  declineOffer: id => call('/api/trainer/offers/' + encodeURIComponent(id) + '/decline', 'POST', {}),
}

/** The server's Russian text for a refusal, or ours when the network failed first. */
export function errorText(e, fallback = 'Не получилось. Проверьте соединение и повторите.') {
  if (e?.status === 429) return 'Слишком много запросов. Попробуйте чуть позже.'
  return e?.data?.error || (e?.status ? e.message : '') || fallback
}

const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])

/** The client's document as the screens read it: lists are lists, the unit is one of two. */
export function clientView(data) {
  const d = data && typeof data === 'object' ? data : {}
  return {
    unit: d.unit === 'lb' ? 'lb' : 'kg', weekStart: d.weekStart === 0 ? 0 : 1,
    workouts: list(d.workouts), customEx: list(d.customEx),
    bodyweight: list(d.bodyweight), measurements: list(d.measurements), customMeasurements: list(d.customMeasurements),
    measurementEnabled: Array.isArray(d.measurementEnabled) ? d.measurementEnabled : null,
  }
}

/** Newest first. */
export function workoutRows(view) {
  return view.workouts.map((w, i) => ({ w, i })).sort((a, b) => (a.w.d < b.w.d ? 1 : a.w.d > b.w.d ? -1 : b.i - a.i)).map(x => x.w)
    .map(w => ({ id: String(w.id ?? w.d), d: w.d, name: w.name || 'Тренировка', sets: Array.isArray(w.entries) ? setsDone(w) : 0, minutes: w.end > w.start ? Math.round((w.end - w.start) / 60000) : 0, w }))
}

export const RANGES = [{ days: 7, label: 'Неделя' }, { days: 30, label: '30 дней' }, { days: 90, label: '90 дней' }, { days: 0, label: 'Всё время' }]

/** Training load per muscle over a window, biggest first, with each muscle's share of the top one. */
export function muscleRows(view, days, now = Date.now()) {
  const inRange = muscleBalanceWindow(view.workouts, days, now)
  const load = loadOfWorkouts(inRange)
  const slugs = inMuscleOrder(Object.keys(load).filter(k => load[k] > 0 && MUSCLE_NAME[k]))
  const top = Math.max(0, ...slugs.map(s => load[s]))
  return slugs.map(slug => ({ slug, name: t(MUSCLE_NAME[slug]), load: Math.round(load[slug] * 10) / 10, share: top ? load[slug] / top : 0 }))
    .sort((a, b) => b.load - a.load)
}

// ---- the trainer's week: which days a client comes ----
export const WEEKDAYS = [
  { iso: 1, short: 'Пн', long: 'Понедельник' }, { iso: 2, short: 'Вт', long: 'Вторник' }, { iso: 3, short: 'Ср', long: 'Среда' },
  { iso: 4, short: 'Чт', long: 'Четверг' }, { iso: 5, short: 'Пт', long: 'Пятница' }, { iso: 6, short: 'Сб', long: 'Суббота' },
  { iso: 7, short: 'Вс', long: 'Воскресенье' },
]
function localTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined } catch { return undefined } }

/** "Пн Ср Пт 18:30", "Пн Ср 18:30 · Сб 12:00" when a day has a time of its own, '' for a client with no days. */
export function scheduleText(s) {
  const groups = []
  for (const day of Array.isArray(s?.days) ? s.days : []) {
    const short = WEEKDAYS.find(w => w.iso === day)?.short, time = s.times?.[day] ?? s.time ?? ''
    if (!short) continue
    const same = groups.find(g => g.time === time)
    if (same) same.days.push(short)
    else groups.push({ time, days: [short] })
  }
  return groups.map(g => [...g.days, g.time].filter(Boolean).join(' ')).join(' · ')
}

// ---- pause and archive of a client ----
// A pause keeps the place and the access; the trainer is not reminded. An archive frees the place and closes the access.
export const PAUSE_PRESETS = [
  { label: '1 неделя', days: 7 }, { label: '2 недели', days: 14 }, { label: 'Месяц', days: 30 }, { label: 'Без срока', days: null },
]
export const PAUSE_REASONS = ['Отпуск', 'Травма', 'Болезнь']

/** The last paused day for a pause of `days` days from today (the first of them), or null for no end. */
export function pauseUntil(days, now = new Date()) {
  if (days == null) return null
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days - 1, 12)
  return isoOf(d)
}
const shortDate = iso => {
  const d = new Date(iso + 'T12:00:00')
  return Number.isNaN(+d) ? '' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}
/** "Пауза до 15 нояб. · Отпуск", "Пауза · Травма" (no end), or '' when there is none. */
export function pauseText(pause) {
  if (!pause) return ''
  return [pause.until ? 'Пауза до ' + shortDate(pause.until) : 'Пауза', pause.reason].filter(Boolean).join(' · ')
}
/** "в архиве с 3 нояб.": from the trainer's day the server sends (`archivedOn`), else the date part of the time. */
export const archivedText = iso => (iso && shortDate(iso.slice(0, 10)) ? 'В архиве с ' + shortDate(iso.slice(0, 10)) : 'В архиве')

// ---- plan compliance over 7, 30 and 90 days (TG14, section 15 of docs/telegram/TRAINER_MODE.md) ----
// The server counts it (api/fork/trainer-compliance.js) and sends it to the trainer only; these helpers only word it. The
// client never has a percentage of their own on any screen.
export const PCT_GOOD = 80   // from here on green, from PCT_OK yellow (amber), below red
export const PCT_OK = 50
/** The theme colour of a percentage (the ones made to be read as text), or '' when there is none. */
export const pctColor = pct => (pct == null ? '' : pct >= PCT_GOOD ? 'var(--green-ink)' : pct >= PCT_OK ? 'var(--orange-ink)' : 'var(--red-ink)')
export const pctText = pct => (pct == null ? '' : pct + '%')

const daysText = n => `${n} ${plural(n, 'день', 'дня', 'дней')}`
const lastText = n => (n == null ? 'Тренировок ещё нет' : n === 0 ? 'Тренировка сегодня' : n === 1 ? 'Тренировка вчера' : `Тренировка ${daysText(n)} назад`)

/** The line under a client's name in the list: { text, warn? } (`warn`: this is why the client is under "Нужно
 *  внимание"). A client on pause has no signal, one who keeps the history closed has no line about workouts. */
export function clientLine(c) {
  const k = c.compliance
  if (c.pause) return { text: pauseText(c.pause) }
  const pass = passSignal(c.pass)
  const signal = k?.attention === 'quiet' ? (k.daysSinceLast == null ? lastText(null) : daysText(k.daysSinceLast) + ' без тренировок')
    : k?.attention === 'drop' ? `За неделю ${k.d7.pct}% плана` : ''
  if (pass || signal) return { text: [pass, signal].filter(Boolean).join(' · '), warn: true }
  if (!k) return { text: 'Открыто: ' + grantsText(c.grants) }
  return { text: lastText(k.daysSinceLast) }
}

/** The figure on the right of the row, over 30 days: how much of the plan was done, or with no days to count from how many
 *  workouts there were. With a season ticket, what is left of it instead. { value, unit, color, label } or null. */
export function clientScore(c) {
  if (c.pass) {
    const { left, size, ahead } = c.pass
    const color = c.pause ? '' : left <= 0 ? 'var(--red-ink)' : left === 1 ? 'var(--orange-ink)' : ''
    return { value: String(Math.abs(left)), unit: left < 0 ? 'в долг' : ahead ? 'всего' : 'из ' + size, color, label: 'Абонемент: ' + passLeft(c.pass) }
  }
  const k = c.pause ? null : c.compliance
  if (!k) return null
  const pct = k.d30?.pct
  if (pct != null) return { value: pct + '%', unit: '30 дней', color: pctColor(pct), label: `Соблюдение плана за 30 дней: ${pct}%` }
  return k.trained30 > 0 ? { value: String(k.trained30), unit: 'за 30 дней', color: '', label: `Тренировок за 30 дней: ${k.trained30}` } : null
}

/** { attention, rest }: who needs a look (a ticket used up or on its last session, then silent the longest first, then the week that fell the lowest), and the others by name. */
export function groupClients(clients) {
  const ticket = c => (!c.pass || c.pass.left > 1 ? null : c.pass.left === 1 ? 'last' : 'over')
  const signal = c => (c.pause ? null : ticket(c) || c.compliance?.attention || null)
  const of = (kind, by) => (clients || []).filter(c => signal(c) === kind).sort(by)
  return {
    attention: [
      ...of('over', (a, b) => a.pass.left - b.pass.left || a.name.localeCompare(b.name, 'ru')),
      ...of('last', (a, b) => a.name.localeCompare(b.name, 'ru')),
      ...of('quiet', (a, b) => (b.compliance.daysSinceLast ?? Infinity) - (a.compliance.daysSinceLast ?? Infinity) || 0),
      ...of('drop', (a, b) => a.compliance.d7.pct - b.compliance.d7.pct),
    ],
    rest: of(null, (a, b) => a.name.localeCompare(b.name, 'ru')),
  }
}

export const COMPLIANCE_WINDOWS = [{ key: 'd7', label: '7 дней' }, { key: 'd30', label: '30 дней' }, { key: 'd90', label: '90 дней' }]
/** The three tiles of the client screen: { key, label, pct (text), color, sub }. With no days to count, the workouts. */
export function complianceTiles(compliance) {
  if (!compliance) return []
  return COMPLIANCE_WINDOWS.map(({ key, label }) => {
    const w = compliance[key] || {}
    if (w.pct != null) return { key, label, pct: pctText(w.pct), color: pctColor(w.pct), sub: `выполнено ${w.done} из ${w.planned}` }
    const n = w.workouts || 0
    return { key, label, pct: String(n), color: '', sub: plural(n, 'тренировка', 'тренировки', 'тренировок') }
  })
}
