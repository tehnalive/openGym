// The season ticket of one client (TRAINER_MODE.md section 19): how many sessions are left, a longer one, the marks, and
// the card of it on a client's page. The sheet reads the cabinet's list, so the number changes under the finger. Russian
// only, like the other trainer screens.
import { useEffect, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { trainerApi, errorText } from './trainer.js'
import { loadCabinet, patchClient, useCabinet } from './cabinet.js'
import { addDays, dateText, isoOf } from './calendar.js'
import { MARK_BACK, MARK_WORDS, cap, lessonsWord, passLeft, passWarn } from './visits.js'
import { markItems, once, useSending } from './marking.js'
import { Step } from './TrainerSchedule.jsx'
import { confirmSheet, menuSheet } from '../../sheets.jsx'
import { Button, Switch } from '../../components/ui.jsx'
import { plural } from '../plan-link.js'

export const PASS_SIZES = [5, 8, 10, 12, 20]
const FIRST = 5, PAGE = 10   // the journal: how many days at once
const toast = m => useUI.getState().toast(m)
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

/** One change of the ticket; true when the server took it. */
const change = (linkId, body, done) => once(linkId, async () => {
  try {
    const { visits, pass } = await trainerApi.pass(linkId, body)
    patchClient(linkId, { visits, pass })
    if (done) toast(done(pass))
    loadCabinet()
    return true
  } catch (e) { toast(errorText(e)); return false }
})

/** What is left of the present ticket, a part per session. */
export function PassBar({ pass }) {
  const left = Math.max(0, pass.size - pass.used)
  return <div className={'pass-bar' + (passWarn(pass) ? ' warn' : '')} aria-hidden="true">
    {pass.size > 20 ? <i><b style={{ width: left / pass.size * 100 + '%' }} /></i>
      : Array.from({ length: pass.size }, (_, i) => <i key={i} className={i < left ? 'on' : undefined} />)}
  </div>
}

function Count({ title, label, value, min, max, onChange }) {
  return <div className="sched-own">
    <span className="dim small">{title}</span>
    <Step label={label} value={value} onMinus={() => onChange(clamp(value - 1, min, max))} onPlus={() => onChange(clamp(value + 1, min, max))} />
  </div>
}

function SizePick({ size, onChange }) {
  return <>
    <div className="tt sched-h">Сколько занятий</div>
    <div className="chips wrap" role="group" aria-label="Сколько занятий">
      {PASS_SIZES.map(n => <button key={n} type="button" aria-pressed={size === n} className={'chip' + (size === n ? ' on' : '')} onClick={() => onChange(n)}>{n}</button>)}
    </div>
    <Count title="Другое число" label="занятий" value={size} min={1} max={100} onChange={onChange} />
  </>
}

function Start({ client, busy }) {
  const { linkId } = client, closed = !client.managed && !client.grants?.history
  const [size, setSize] = useState(10)
  const [own, setOwn] = useState(null)   // follows the size until it is set by hand
  const left = Math.min(own ?? size, size)
  return <>
    <SizePick size={size} onChange={setSize} />
    <Count title="Сколько осталось" label="осталось" value={left} min={0} max={size} onChange={setOwn} />
    <div className="dim small tc-hint">{closed ? 'История тренировок закрыта, поэтому после каждого занятия бот спросит вас, было ли оно.'
      : 'Занятие спишется само, когда тренировка записана в дневник. Если записи нет, бот спросит после занятия.'}</div>
    <div className="sched-actions">
      <Button variant="primary" disabled={busy} onClick={() => change(linkId, { op: 'start', size, left }, () => 'Абонемент заведён')}>Завести на {lessonsWord(size)}</Button>
    </div>
  </>
}

function Visits({ client }) {
  const [shown, setShown] = useState(FIRST)
  const rows = Object.entries(client.visits || {}).sort((a, b) => b[0].localeCompare(a[0]))
  if (!rows.length) return null
  const oldest = addDays(isoOf(new Date()), -MARK_BACK)
  return <>
    <div className="tt sched-h">Занятия</div>
    <div className="list pass-visits">{rows.slice(0, shown).map(([date, mark]) => {
      const inner = <><span className="grow tt">{dateText(date)}</span><span className="dim small">{MARK_WORDS[mark]}</span></>
      return date < oldest ? <div key={date} className="item">{inner}</div>
        : <button key={date} type="button" className="item" aria-haspopup="dialog" onClick={() => menuSheet({ title: client.name, subtitle: dateText(date), items: markItems(client, date) })}>{inner}</button>
    })}</div>
    {rows.length > shown && <button type="button" className="btn ghost" onClick={() => setShown(n => n + PAGE)}>Показать ещё</button>}
  </>
}

function Running({ client, busy, close }) {
  const { linkId, pass } = client
  const [size, setSize] = useState(null)   // of the next ticket, while it is being chosen: one press never adds it
  const [fix, setFix] = useState(null)     // { of, left }: gone as soon as the remainder it corrects has changed
  const fixing = fix && fix.of === pass.left
  const debt = pass.left < 0 ? -pass.left : 0
  const extend = async () => { if (await change(linkId, { op: 'add', size }, p => 'Абонемент продлён, ' + passLeft(p))) setSize(null) }
  const saveLeft = async () => { if (await change(linkId, { op: 'left', left: fix.left }, () => 'Остаток исправлен')) setFix(null) }
  const stop = () => confirmSheet({
    title: 'Закрыть абонемент?', message: 'Счёт занятий прекратится. Отметки останутся.', confirmText: 'Закрыть', danger: true,
    onConfirm: async () => { if (await change(linkId, { op: 'stop' }, () => 'Абонемент закрыт')) close() },
  })
  return <>
    <div className={'pass-left' + (passWarn(pass) ? ' tc-warn' : '')}>
      <b>{debt || pass.size - pass.used}</b>
      <span>{debt ? plural(debt, 'занятие в долг', 'занятия в долг', 'занятий в долг') : `из ${pass.size} осталось`}</span>
    </div>
    <PassBar pass={pass} />
    {pass.ahead > 0 && <div className="dim small">Следующий абонемент: ещё {pass.ahead}</div>}
    {size != null && <SizePick size={size} onChange={setSize} />}
    <div className="sched-actions">
      {size == null ? <Button variant={passWarn(pass) ? 'primary' : 'tinted'} onClick={() => setSize(pass.size)}>Продлить</Button> : <>
        <Button variant="primary" disabled={busy} onClick={extend}>Продлить на {lessonsWord(size)}</Button>
        <Button variant="ghost" onClick={() => setSize(null)}>Отмена</Button>
      </>}
    </div>
    <Visits client={client} />
    <div className="sched-remind">
      <div style={{ minWidth: 0 }}>
        <div className="tt" style={{ fontSize: 15 }}>Спрашивать после занятия</div>
        <div className="dim small" style={{ lineHeight: 1.35 }}>Через два часа бот спросит, было ли оно, если нет записи</div>
      </div>
      <Switch checked={pass.ask} disabled={busy} aria-label="Спрашивать после занятия" onChange={on => change(linkId, { op: 'ask', on })} />
    </div>
    <div className="sched-actions">
      {!fixing ? <Button onClick={() => setFix({ of: pass.left, left: pass.left })}>Исправить остаток</Button> : <>
        <Count title="Всего осталось" label="остаток" value={fix.left} min={-50} max={Math.max(pass.left, pass.size + pass.ahead)} onChange={left => setFix({ ...fix, left })} />
        <Button variant="tinted" disabled={busy} onClick={saveLeft}>Сохранить</Button>
      </>}
      <Button variant="danger" disabled={busy} onClick={stop}>Закрыть абонемент</Button>
    </div>
  </>
}

function PassForm({ linkId, close }) {
  const client = useCabinet(s => s.clients?.find(c => c.linkId === linkId))
  const busy = !!useSending(s => s[linkId])
  if (!client) return <div className="dim small">Подопечного больше нет в списке.</div>
  return <div className="sched">
    <h3 style={{ marginBottom: 10 }}>Абонемент: {client.name}</h3>
    {client.pass ? <Running client={client} busy={busy} close={close} /> : <Start client={client} busy={busy} />}
  </div>
}
export function passSheet(c) {
  useUI.getState().openSheet(close => <PassForm linkId={c.linkId} close={close} />)
}

/** The ticket on the page of one client. Reads the cabinet's list when the page was opened without it. */
export function PassCard({ linkId }) {
  const clients = useCabinet(s => s.clients)
  useEffect(() => { if (!useCabinet.getState().clients) loadCabinet() }, [linkId])
  const c = clients?.find(x => x.linkId === linkId)
  if (!c || c.pass === undefined) return null
  return <div className="card" role="group" style={{ marginBottom: 12 }} aria-label="Абонемент">
    <div className="row between">
      <div style={{ minWidth: 0 }}>
        <div className="tt">Абонемент</div>
        <div className={'small ' + (passWarn(c.pass) ? 'tc-warn' : 'dim')}>{c.pass ? cap(passLeft(c.pass)) : 'Не заведён'}</div>
      </div>
      <button type="button" className="btn sm tinted" style={{ flex: 'none' }} aria-label={(c.pass ? 'Открыть' : 'Завести') + ' абонемент: ' + c.name} onClick={() => passSheet(c)}>{c.pass ? 'Открыть' : 'Завести'}</button>
    </div>
    {c.pass && <PassBar pass={c.pass} />}
  </div>
}
