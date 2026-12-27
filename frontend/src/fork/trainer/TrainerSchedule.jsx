// The days a client comes to the trainer, the time, and whether the bot reminds the trainer that morning (TG14).
// A sheet from the cabinet. Russian only, like the other trainer screens. No native date or time field: the days are
// seven buttons, the time is a strip of chips and a pair of steppers, so it looks the same on every phone and in
// both themes, and needs no keyboard. A day may have a time of its own: the row under "Время" says whose is being set.
import { useEffect, useRef, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { trainerApi, errorText, WEEKDAYS } from './trainer.js'
import { patchClient, useCabinet } from './cabinet.js'
import { Button, Switch } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'

// Quick ways to fill the week.
export const PRESETS = [
  { label: 'Будни', days: [1, 2, 3, 4, 5] },
  { label: 'Через день', days: [1, 3, 5] },
  { label: 'Каждый день', days: [1, 2, 3, 4, 5, 6, 7] },
  { label: 'Очистить', days: [] },
]
// The usual hours of a training, as chips.
export const QUICK_TIMES = ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00']
const REMIND_LEAD_MIN = 60     // as the server (api/fork/trainer.js): a booked time is reminded this long before
const REMIND_DEFAULT_AT = '08:00'

const pad = n => String(n).padStart(2, '0')
const parts = time => (/^\d\d:\d\d$/.test(time) ? [Number(time.slice(0, 2)), Number(time.slice(3))] : [null, null])
const sameDays = (a, b) => a.length === b.length && a.every((d, i) => d === b[i])

/** When the reminder will come, for the line under the switch. */
export function remindAt(time) {
  const [h, m] = parts(time)
  if (h == null) return REMIND_DEFAULT_AT
  const at = Math.max(0, h * 60 + m - REMIND_LEAD_MIN)
  return pad(Math.floor(at / 60)) + ':' + pad(at % 60)
}

export function Step({ label, value, onMinus, onPlus }) {
  return <div className="sched-step">
    <button type="button" aria-label={'Меньше: ' + label} onClick={onMinus}><Icon name="minus" /></button>
    <span aria-label={label} role="status">{value}</span>
    <button type="button" aria-label={'Больше: ' + label} onClick={onPlus}><Icon name="plus" /></button>
  </div>
}

/** A time of day, or none: the usual hours as chips, any other with the steppers. */
export function TimePicker({ time, onChange }) {
  const chips = useRef(null)
  const [h, m] = parts(time)
  // The strip opens on the hour that is set: 18:30 has no chip of its own, 18:00 is where it would be.
  useEffect(() => { chips.current?.querySelector('[data-near]')?.scrollIntoView?.({ inline: 'center', block: 'nearest' }) }, [])
  const setHM = (hh, mm) => onChange(pad(((hh % 24) + 24) % 24) + ':' + pad(((mm % 60) + 60) % 60))
  const stepHour = dir => setHM((h ?? 18) + dir, m ?? 0)
  const stepMin = dir => { const next = (m ?? 0) + dir * 5; setHM((h ?? 18) + (next >= 60 ? 1 : next < 0 ? -1 : 0), next) }
  return <>
    <div ref={chips} className="chips sched-chips" role="group" aria-label="Время занятия">
      <button type="button" className={'chip' + (time === '' ? ' on' : '')} onClick={() => onChange('')}>Без времени</button>
      {QUICK_TIMES.map(q => <button key={q} type="button" data-near={q.slice(0, 2) === time.slice(0, 2) || undefined} className={'chip' + (time === q ? ' on' : '')} onClick={() => onChange(q)}>{q}</button>)}
    </div>
    <div className="sched-own">
      <span className="dim small">Точное время</span>
      <Step label="часы" value={h == null ? '--' : pad(h)} onMinus={() => stepHour(-1)} onPlus={() => stepHour(1)} />
      <b aria-hidden="true">:</b>
      <Step label="минуты" value={m == null ? '--' : pad(m)} onMinus={() => stepMin(-1)} onPlus={() => stepMin(1)} />
    </div>
  </>
}

function ScheduleForm({ linkId, name, schedule, close, onSaved }) {
  const [days, setDays] = useState(schedule?.days || [])
  const [time, setTime] = useState(schedule?.time || '')
  const [times, setTimes] = useState(schedule?.times || {})
  const [whose, setWhose] = useState(0)   // whose time the picker sets: 0 is every day, else the ISO weekday
  const [remind, setRemind] = useState(!!schedule?.remind)
  // Asking the client the evening before: only for one who is in Telegram (section 19).
  const client = useCabinet(s => s.clients?.find(c => c.linkId === linkId))
  const asks = !!client && !client.managed && typeof client.tell === 'boolean'
  const [ownTell, setTell] = useState(null)
  const tell = ownTell ?? !!client?.tell
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const timeOf = d => times[d] ?? time
  const pick = next => { setDays(next); if (!next.includes(whose)) setWhose(0) }
  const toggle = iso => pick(days.includes(iso) ? days.filter(x => x !== iso) : [...days, iso].sort((a, b) => a - b))
  const setShown = v => { if (whose) setTimes(t => ({ ...t, [whose]: v })); else { setTime(v); setTimes({}) } }
  const save = async () => {
    setBusy(true); setError('')
    try {
      const own = Object.fromEntries(Object.entries(times).filter(([d, t]) => days.includes(Number(d)) && t !== time))
      const r = await trainerApi.setSchedule(linkId, { days, time, ...(Object.keys(own).length ? { times: own } : {}), remind })
      // The list is read again by onSaved, so the switch goes first: a slow answer would bring the old one back.
      try {
        if (asks && tell !== client.tell) {
          const said = await trainerApi.reminders(linkId, tell)
          patchClient(linkId, { tell: said.tell, quiet: said.quiet })
        }
      } finally { onSaved?.(r.schedule) }
      close()
    } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  const same = days.length > 0 && days.every(d => timeOf(d) === timeOf(days[0]))
  return <div className="sched">
    <h3 style={{ marginBottom: 4 }}>Расписание: {name}</h3>
    <div className="dim small" style={{ marginBottom: 12 }}>По каким дням занятия</div>

    <div className="sched-days" role="group" aria-label="Дни недели">
      {WEEKDAYS.map(w => { const comes = days.includes(w.iso); return <button key={w.iso} type="button" aria-pressed={comes} aria-label={w.long}
        className={'sched-day' + (comes ? ' on' : '')} onClick={() => toggle(w.iso)}>{w.short}{comes && timeOf(w.iso) && <small>{timeOf(w.iso)}</small>}</button> })}
    </div>
    <div className="chips sched-chips" role="group" aria-label="Быстрый выбор дней">
      {PRESETS.map(p => <button key={p.label} type="button" className={'chip' + (p.days.length && sameDays(days, p.days) ? ' on' : '')}
        onClick={() => pick(p.days)}>{p.label}</button>)}
    </div>

    <div className="tt sched-h">Время</div>
    {days.length > 1 && <div className="chips sched-chips" role="group" aria-label="Для какого дня">
      <button type="button" aria-pressed={!whose} className={'chip' + (whose ? '' : ' on')} onClick={() => setWhose(0)}>Все дни</button>
      {WEEKDAYS.filter(w => days.includes(w.iso)).map(w => <button key={w.iso} type="button" aria-pressed={whose === w.iso} aria-label={'Время: ' + w.long}
        className={'chip' + (whose === w.iso ? ' on' : '')} onClick={() => setWhose(w.iso)}>{w.short}</button>)}
    </div>}
    <TimePicker key={whose} time={whose ? timeOf(whose) : time} onChange={setShown} />

    <div className="sched-remind">
      <div style={{ minWidth: 0 }}>
        <div className="tt" style={{ fontSize: 15 }}>Напоминать в день занятия</div>
        <div className="dim small" style={{ lineHeight: 1.35 }}>
          {same ? 'В ' + remindAt(timeOf(days[0])) + '. ' : 'За час до занятия. '}Бот напишет вам в Telegram: «Сегодня к вам придёт {name}». Нужно, чтобы вы открывали бота.
        </div>
      </div>
      <Switch checked={remind} aria-label="Напоминать" onChange={setRemind} />
    </div>
    {asks && <div className="sched-remind">
      <div style={{ minWidth: 0 }}>
        <div className="tt" style={{ fontSize: 15 }}>Спрашивать подопечного накануне</div>
        <div className="dim small" style={{ lineHeight: 1.35 }}>{client.quiet ? 'У подопечного эти сообщения выключены.' : 'Вечером перед занятием бот спросит, придёт ли, и передаст вам ответ.'}</div>
      </div>
      <Switch checked={tell} aria-label="Спрашивать подопечного накануне" onChange={setTell} />
    </div>}

    {error && <div role="alert" className="small" style={{ color: 'var(--red)', margin: '8px 0', lineHeight: 1.4 }}>{error}</div>}
    <div className="sched-actions">
      <Button variant="primary" disabled={busy} onClick={save}>{busy ? 'Сохраняем…' : 'Сохранить'}</Button>
      <Button onClick={close}>Отмена</Button>
    </div>
  </div>
}

/** Open the schedule of one client. `onSaved(schedule)` hears the stored plan. */
export function scheduleSheet(props) {
  useUI.getState().openSheet(close => <ScheduleForm {...props} close={close} />)
}
