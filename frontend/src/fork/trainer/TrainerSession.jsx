// One session of the trainer's calendar: what can be done with it (start, open the diary, move, cancel), and the sheet that
// moves it or books one more. A change is for that date only, the usual week stays (docs/telegram/TRAINER_MODE.md
// section 18). Russian only.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { trainerApi, errorText, scheduleText } from './trainer.js'
import { dateText, dayTitle, isoOf, nearby, sessionOn } from './calendar.js'
import { loadCabinet, patchClient, useCabinet } from './cabinet.js'
import { TimePicker, scheduleSheet } from './TrainerSchedule.jsx'
import CalendarStrip from './CalendarStrip.jsx'
import { billable, canMark, cap, passLeft } from './visits.js'
import { markItems } from './marking.js'
import { passSheet } from './PassSheet.jsx'
import { openDiary } from './ManagedBar.jsx'
import { runningWorkout } from './managed-mode.js'
import { menuSheet } from '../../sheets.jsx'
import { Button } from '../../components/ui.jsx'

const toast = m => useUI.getState().toast(m)
const BACK = 'Списанное занятие вернётся в абонемент'

/** Send the changes for one client and show them at once; the percentages follow with the next list. */
async function change(linkId, changes) {
  const { dates, visits, pass } = await trainerApi.setDates(linkId, changes)
  patchClient(linkId, { dates, ...(visits ? { visits } : {}), ...(pass !== undefined ? { pass } : {}) })
  loadCabinet()
}
const changeNow = (linkId, changes, done) => change(linkId, changes).then(() => toast(done), e => toast(errorText(e)))

/** The client's usual week, in its own sheet. */
export const usualWeekSheet = c => scheduleSheet({ linkId: c.linkId, name: c.name, schedule: c.schedule, onSaved: schedule => { patchClient(c.linkId, { schedule }); loadCabinet() } })

/** What to do with a session. `onDay(iso)`: the calendar goes to the day it was moved to. */
export function sessionSheet(s, { today, onDay }) {
  const c = s.client, running = !!runningWorkout(c.linkId), ahead = s.date >= today
  const open = more => openDiary(c, { from: '/trainer', ...more })
  const week = scheduleText(c.schedule), burned = s.mark === 'burned' && billable(c, s.date)
  menuSheet({
    title: s.name,
    subtitle: [dayTitle(s.date, today), s.time].filter(Boolean).join(', ') + (s.once ? ' · разово' : ''),
    sections: [{ items: [
      c.managed && (running || (s.date === today && s.state === 'planned')) && { icon: 'play', accent: true, label: running ? 'Продолжить тренировку' : 'Начать тренировку', sub: s.routine, onClick: () => open({ start: true }) },
      { icon: 'note', label: 'Открыть дневник', sub: c.managed ? '' : 'Только чтение', onClick: () => open() },
    ] }, { items: [
      ...(s.state !== 'off' && canMark(c, s.date, today) ? markItems(c, s.date) : []),
      c.pass !== undefined && { icon: 'hourglass', label: 'Абонемент', sub: c.pass ? cap(passLeft(c.pass)) : 'Не заведён', chevron: true, onClick: () => passSheet(c) },
    ] }, { items: [
      s.state === 'off'
        ? { icon: 'check', label: 'Вернуть занятие', onClick: () => changeNow(s.linkId, [{ date: s.date, reset: true }], 'Занятие возвращено') }
        : (s.state === 'planned' || s.state === 'missed') && { icon: 'calendar', label: 'Перенести', sub: burned ? BACK : 'На другой день или время', onClick: () => dateSheet({ session: s, today, onDay }) },
      s.state === 'planned' && { icon: 'xmark', label: s.once && !week ? 'Убрать занятие' : 'Отменить занятие', sub: 'Только ' + dateText(s.date), onClick: () => changeNow(s.linkId, [{ date: s.date, off: true }], 'Занятие отменено') },
      s.state === 'missed' && { icon: 'xmark', label: 'Не считать пропуском', sub: burned ? BACK : 'День уйдёт из процента', onClick: () => changeNow(s.linkId, [{ date: s.date, off: true }], burned ? 'Занятие вернулось в абонемент' : 'День не считается') },
      ahead && { icon: 'repeat', label: 'Обычное расписание', sub: week || 'Дни не заданы', onClick: () => usualWeekSheet(c) },
    ] }],
  })
}

/** Move `session`, or book one more for a client chosen here. The strip above shows how busy the other days are. */
function DateForm({ session, date: start, today, onDay, close }) {
  const clients = useCabinet(s => s.clients) || []
  const [linkId, setLinkId] = useState(session?.linkId || (clients.length === 1 ? clients[0].linkId : ''))
  const [date, setDate] = useState(() => { const d = session?.date || start; return d < today ? today : d })
  const [month, setMonth] = useState(false)
  const [time, setTime] = useState(session?.time ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const client = clients.find(c => c.linkId === linkId)
  const there = client && date !== session?.date ? sessionOn(client, date, today) : null
  const near = nearby(clients, date, time, linkId, today)
  const same = session && session.date === date && session.time === time
  const save = async () => {
    setBusy(true); setError('')
    try {
      await change(linkId, [...(session && session.date !== date ? [{ date: session.date, off: true }] : []), { date, time }])
      close(); onDay?.(date)
      toast((session ? 'Перенесено: ' : 'Записано: ') + dateText(date) + (time ? ', ' + time : ''))
    } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  return <div className="sched">
    <h3 style={{ marginBottom: 4 }}>{session ? 'Перенести: ' + session.name : 'Разовое занятие'}</h3>
    <div className="dim small" style={{ marginBottom: 12 }}>{session ? 'Сейчас: ' + [dayTitle(session.date, today).toLowerCase(), session.time].filter(Boolean).join(', ') : 'Обычное расписание не изменится'}</div>
    {!session && <div className="chips wrap" role="group" aria-label="Подопечный" style={{ marginBottom: 12 }}>
      {clients.map(c => <button key={c.linkId} type="button" aria-pressed={c.linkId === linkId} className={'chip nocap' + (c.linkId === linkId ? ' on' : '')} onClick={() => setLinkId(c.linkId)}>{c.name}</button>)}
    </div>}
    <CalendarStrip clients={clients} day={date} today={today} from={today} span={2} onDay={setDate} month={month} onMonth={setMonth} />
    <div className="tt sched-h">Время</div>
    <TimePicker time={time} onChange={setTime} />
    {there?.state === 'planned' && <div className="dim small tc-hint">В этот день уже есть занятие{there.time ? ' в ' + there.time : ''}. Останется одно, новое.</div>}
    {near.length > 0 && <div className="dim small tc-hint">Рядом по времени: {near.map(n => n.name + ', ' + n.time).join('; ')}</div>}
    {error && <div role="alert" className="small" style={{ color: 'var(--red)', margin: '8px 0', lineHeight: 1.4 }}>{error}</div>}
    <div className="sched-actions">
      <Button variant="primary" disabled={busy || !linkId || !!same} onClick={save}>{busy ? 'Сохраняем…' : session ? 'Перенести' : 'Записать'}</Button>
      <Button onClick={close}>Отмена</Button>
    </div>
  </div>
}
export function dateSheet(props) {
  useUI.getState().openSheet(close => <DateForm today={isoOf(new Date())} {...props} close={close} />)
}
