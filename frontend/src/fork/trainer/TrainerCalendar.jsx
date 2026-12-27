// The cabinet's first page: the calendar of the trainer's sessions (docs/telegram/TRAINER_MODE.md section 18). The week with
// a mark per client, and the chosen day by the clock; a tap on a session says what can be done with it. Who comes is worked
// out in calendar.js. Russian only, like the other trainer screens.
import { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useCabinetData } from './cabinet.js'
import { anyPlan, awayClients, clockOf, dateText, dayTitle, isoOf, nextUp, sessionsOn } from './calendar.js'
import { needsMark, passLeft, passNow, trainedOn, unmarked } from './visits.js'
import { markVisit, notHeld, useSending } from './marking.js'
import { scheduleText } from './trainer.js'
import CalendarStrip from './CalendarStrip.jsx'
import { dateSheet, sessionSheet, usualWeekSheet } from './TrainerSession.jsx'
import { addClientSheet } from './TrainerAdd.jsx'
import { openDiary } from './ManagedBar.jsx'
import { runningWorkout } from './managed-mode.js'
import { menuSheet } from '../../sheets.jsx'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { peekPendingDay, plural, takePendingDay } from '../plan-link.js'
import ProfileAvatar from '../ProfileAvatar.jsx'
import Elapsed from '../../components/Elapsed.jsx'
import Icon from '../../components/Icon.jsx'

/** The time now, to the minute, and right again the moment the app comes back to the front. */
function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => { if (!document.hidden) setNow(new Date()) }
    const id = setInterval(tick, 30000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  }, [])
  return now
}

const WORDS = { done: 'Тренировка записана', extra: 'Тренировка не по расписанию', missed: 'Тренировки не было', off: 'Отменено' }
const MARKED = { came: 'Занятие было', auto: 'Тренировка записана', burned: 'Занятия не было, списано', missed: 'Занятия не было' }
function wordsOf(s, ask) {
  if (s.mark === 'missed' && s.client.pass && trainedOn(s.client, s.date)) return 'Тренировка записана, не списана'
  return MARKED[s.mark] || (ask ? 'Занятие было?' : WORDS[s.state] || s.routine || (s.once ? 'Разовое занятие' : ''))
}
/** The parts of a row's second line: what became of the session, the client's answer and, today, the ticket. */
function lineOf(s, today, running, ask) {
  const words = running ? 'Идёт тренировка' : wordsOf(s, ask)
  const ahead = s.state === 'planned' && !ask && !running
  const pass = s.client.pass
  return [
    words && { text: words, warn: !s.mark && !ask && s.state === 'missed' },
    ahead && s.answer && (s.answer === 'no' ? { text: 'не сможет', warn: true } : { text: 'придёт' }),
    s.date === today && s.state !== 'off' && pass && (s.state === 'planned' ? passNow(pass) : { text: passLeft(pass) }),
  ].filter(Boolean)
}

/** Under the title: what is next today. */
function todayLine(clients, today, clock) {
  if (!clients || !anyPlan(clients)) return ' '
  const day = sessionsOn(clients, today, today), next = nextUp(day, clock)
  if (next) return `Следующее занятие в ${next.time}: ${next.name}`
  const left = day.filter(s => s.state === 'planned' && !s.time)
  if (left.length) return 'Сегодня без времени: ' + left.map(s => s.name).join(', ')
  return day.some(s => s.state !== 'off') ? 'Сегодня занятий больше нет' : 'Сегодня занятий нет'
}

function Session({ s, today, clock, running, timed, onOpen }) {
  const ask = !running && needsMark(s, today, clock)
  const busy = !!useSending(x => x[s.linkId])
  const go = s.client.managed && s.date === today && s.state === 'planned' && !running && !ask
  const line = lineOf(s, today, running, ask)
  // The name is the row's own button, stretched over all of it (openGym's .tap-main); «Начать» stands beside it, above.
  return <div className={'item tap-host tc-row' + (s.state === 'off' ? ' off' : '')}>
    {timed && <span className="tc-time">{s.time}</span>}
    <ProfileAvatar user={{ id: s.linkId, name: s.name, avatarUrl: s.client.avatarUrl }} size={36} neutral />
    <div className="grow">
      <button type="button" className="item-open tap-main" aria-haspopup="dialog" onClick={onOpen}><span className="tt">{s.name}</span>
        {line.length > 0 && <span className="ss tc-line"><span>{line.map((p, i) => <span key={i} className={p.warn ? 'tc-warn' : undefined}><i>{i > 0 && ' · '}</i>{p.text}</span>)}</span></span>}</button>
      {ask && <div className="tc-mark">
        <button type="button" className="btn sm tinted" disabled={busy} aria-label={'Занятие было: ' + s.name} onClick={() => markVisit(s.linkId, s.date, 'came')}>Было</button>
        <button type="button" className="btn sm" disabled={busy} aria-label={'Занятия не было: ' + s.name} onClick={() => notHeld(s.client, s.date)}>Не было</button>
      </div>}
    </div>
    {s.state === 'done' || s.state === 'extra' ? <Icon name="check" className="tc-ok" />
      : go ? <button type="button" className="btn sm tinted" aria-label={'Начать тренировку: ' + s.name} onClick={() => openDiary(s.client, { from: '/trainer', start: true })}>Начать</button>
        : <Icon name="chevronRight" className="chev" />}
  </div>
}

export default function TrainerCalendar() {
  const { me, clients, error } = useCabinetData()
  const now = useNow(), today = isoOf(now), clock = clockOf(now)
  const [day, setDay] = useState(() => peekPendingDay() || today)   // the bot's link to a day
  useEffect(() => { takePendingDay() }, [])
  const [month, setMonth] = useState(false)
  // Left open overnight, "today" moves on by itself.
  const [seen, setSeen] = useState(today)
  if (seen !== today) { setSeen(today); if (day === seen) setDay(today) }
  const running = useMemo(() => (clients || []).map(c => ({ c, ...runningWorkout(c.linkId) })).filter(x => x.start), [clients])

  if (me && !me.enabled) return <Navigate to="/settings" replace />

  const sessions = sessionsOn(clients, day, today)
  const away = awayClients(clients, day, today)
  const timed = sessions.some(s => s.time)
  const count = sessions.filter(s => s.state !== 'off').length
  // The line of the present minute stands before the first session still to come.
  const late = day === today ? unmarked(clients, today) : []
  const lateSheet = () => menuSheet({
    title: 'Не отмечено',
    items: late.map(s => ({ lead: <ProfileAvatar user={{ id: s.linkId, name: s.name, avatarUrl: s.client.avatarUrl }} size={32} neutral />, label: s.name, sub: [dayTitle(s.date, today), s.time].filter(Boolean).join(', '), onClick: () => setDay(s.date) })),
  })
  const line = day === today && timed ? sessions.findIndex(s => !s.time || s.time > clock) : -1
  const nowLine = <div key="now" className="tc-now" aria-hidden="true">{clock}</div>
  const chooseWeek = () => (clients.length === 1 ? usualWeekSheet(clients[0]) : menuSheet({
    title: 'Чьё расписание задать',
    items: clients.map(c => ({ lead: <ProfileAvatar user={{ id: c.linkId, name: c.name, avatarUrl: c.avatarUrl }} size={32} neutral />, label: c.name, sub: scheduleText(c.schedule) || 'Дни не заданы', onClick: () => usualWeekSheet(c) })),
  }))

  return <>
    <div className="hdr"><div><h1>Расписание</h1><div className="sub">{todayLine(clients, today, clock)}</div></div>
      {!!clients?.length && <button className="iconbtn" aria-label="Записать разовое занятие" onClick={() => dateSheet({ date: day, today, onDay: setDay })}><Icon name="plus" /></button>}</div>

    {error && <div role="alert" className="small" style={{ color: 'var(--red)', margin: '0 0 12px', lineHeight: 1.4 }}>{error}</div>}

    {running.length > 0 && <div className="list tc-running" aria-label="Сейчас тренируются">{running.map(({ c, start, pausedAt }) =>
      <div key={c.linkId} className="item" {...tappable(() => openDiary(c, { from: '/trainer', start: true }))}>
        <ProfileAvatar user={{ id: c.linkId, name: c.name, avatarUrl: c.avatarUrl }} size={36} neutral />
        <div className="grow"><div className="tt">{c.name}</div><div className="ss">Тренируется <Elapsed start={start} pausedAt={pausedAt} /></div></div>
        <span className="btn sm primary" aria-hidden="true">Продолжить</span>
      </div>)}</div>}

    {clients && !clients.length
      ? <><div className="empty"><div className="ico"><Icon name="person" /></div>Здесь будут занятия ваших подопечных. Начните с первого.</div>
        <button className="btn primary" onClick={addClientSheet}>Добавить подопечного</button></>
      : <>
        <div className="card tc-card"><CalendarStrip clients={clients} day={day} today={today} onDay={setDay} month={month} onMonth={setMonth} /></div>
        {clients && !anyPlan(clients)
          ? <div className="card">
            <div className="tt" style={{ marginBottom: 4 }}>Дни занятий не заданы</div>
            <div className="dim small" style={{ lineHeight: 1.4, marginBottom: 12 }}>Отметьте, по каким дням приходит каждый подопечный. Занятия появятся здесь, а бот напомнит о них за час.</div>
            <button className="btn primary" onClick={chooseWeek}>Задать расписание</button>
          </div>
          : <>
            {late.length > 0 && <div className="list tc-late"><div className="item" {...tappable(lateSheet)}>
              <div className="grow"><div className="tt">Не отмечено занятий: {late.length}</div>
                <div className="ss">{late.map(s => s.name + ' ' + dateText(s.date).replace(' ', '\u00a0')).join(', ')}</div></div>
              <Icon name="chevronRight" className="chev" />
            </div></div>}
            <div className="tc-h"><h2>{dayTitle(day, today)}</h2>
              {day !== today ? <button type="button" className="btn ghost sm" onClick={() => setDay(today)}>Сегодня</button>
                : count > 0 && <span className="dim small">{count} {plural(count, 'занятие', 'занятия', 'занятий')}</span>}</div>
            {sessions.length > 0 && <div className="list tc-list">{sessions.flatMap((s, i) => [
              i === line && nowLine,
              <Session key={s.linkId} s={s} today={today} clock={clock} timed={timed} running={running.some(x => x.c.linkId === s.linkId)} onOpen={() => sessionSheet(s, { today, onDay: setDay })} />,
            ])}{timed && day === today && line < 0 && nowLine}</div>}
            {clients && !sessions.length && <div className="tc-none"><span className="dim">Занятий нет</span>
              {day >= today && <button type="button" className="btn ghost sm" onClick={() => dateSheet({ date: day, today, onDay: setDay })}>Записать</button>}</div>}
            {away.length > 0 && <div className="dim small tc-away">На паузе: {away.map(c => c.name).join(', ')}</div>}
          </>}
      </>}
  </>
}
