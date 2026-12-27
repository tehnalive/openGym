// A week of the trainer's calendar that unfolds into the month, with a mark per client on every day. The marks are the ones
// of openGym's own calendar: a full dot for a workout that is there, a grey one for a day to come, a ring for a day that
// went by without one. Used by the calendar itself and to choose the day a session moves to.
import Icon from '../../components/Icon.jsx'
import { DATES_AHEAD, TRAINED_BACK, addDays, addMonths, longDateText, monthOf, monthTitle, sessionsOn, spanTitle, weeksFrom } from './calendar.js'
import { WEEKDAYS } from './trainer.js'
import { plural } from '../plan-link.js'

const MARK = { done: 'done', extra: 'done', missed: 'missed', planned: '', past: '' }
const DOTS_MAX = 4   // more than that is a number: the cell is 46px wide

/** `from`: the first day that can be chosen (moving a session: today). `span`: how many weeks show when folded. `month` and
 *  `onMonth`: the unfolded state. */
export default function CalendarStrip({ clients, day, today, onDay, month, onMonth, from = addDays(today, -TRAINED_BACK), span = 1 }) {
  const to = addDays(today, DATES_AHEAD - 1)
  const weeks = month ? monthOf(day) : weeksFrom(from, day, span)
  const inside = iso => (iso < from ? from : iso > to ? to : iso)
  const step = dir => onDay(inside(month ? addMonths(day, dir) : addDays(day, 7 * span * dir)))
  const first = weeks[0][0], last = weeks.at(-1)[6]
  const title = month ? monthTitle(day) : spanTitle(first, last), unit = month ? 'месяц' : span > 1 ? 'недели' : 'неделя'
  const cell = iso => {
    const marks = sessionsOn(clients, iso, today).filter(s => s.state !== 'off')
    const out = month && iso.slice(0, 7) !== day.slice(0, 7)
    const count = marks.length ? `, ${marks.length} ${plural(marks.length, 'занятие', 'занятия', 'занятий')}` : ''
    return <button key={iso} type="button" disabled={iso < from || iso > to} aria-pressed={iso === day} aria-label={longDateText(iso) + count} aria-current={iso === today ? 'date' : undefined}
      className={'tc-day' + (iso === today ? ' today' : '') + (iso === day ? ' on' : '') + (out ? ' out' : '')} onClick={() => onDay(iso)}>
      <b>{Number(iso.slice(8))}</b>
      <span className="tc-dots" aria-hidden="true">{marks.length > DOTS_MAX ? <em>{marks.length}</em> : marks.map(s => <i key={s.linkId} className={MARK[s.state]} />)}</span>
    </button>
  }
  return <div className="tc-cal">
    <div className="tc-cal-h">
      <button type="button" className="tc-title" aria-expanded={month} aria-label={title + (month ? '. Свернуть до недели' : '. Показать месяц')} onClick={() => onMonth(!month)}>
        {title}<Icon name="chevronDown" /></button>
      <button type="button" className="iconbtn" aria-label={(month ? 'Предыдущий ' : span > 1 ? 'Предыдущие ' : 'Предыдущая ') + unit} disabled={first <= from} onClick={() => step(-1)}><Icon name="chevronLeft" /></button>
      <button type="button" className="iconbtn" aria-label={(month ? 'Следующий ' : span > 1 ? 'Следующие ' : 'Следующая ') + unit} disabled={last >= to} onClick={() => step(1)}><Icon name="chevronRight" /></button>
    </div>
    <div className="tc-grid" aria-hidden="true">{WEEKDAYS.map(w => <span key={w.iso} className="tc-wd">{w.short}</span>)}</div>
    {weeks.map(week => <div key={week[0]} className="tc-grid">{week.map(cell)}</div>)}
    {month && <div className="tc-legend"><span><i className="done" />тренировка</span><span><i />по расписанию</span><span><i className="missed" />не было</span></div>}
  </div>
}
