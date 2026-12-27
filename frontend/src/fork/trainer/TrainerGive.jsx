// A program for one client, straight from their row in the cabinet: the trainer's templates, one tap to hand one over. The
// same call as "Назначить" on a template, for one person (docs/telegram/TRAINER_MODE.md section 17). Russian only.
import { useEffect, useRef, useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { trainerApi, errorText } from './trainer.js'
import { allFailed, assignSummary, compositionLine, droppedLine, newRequestId } from './trainer-templates.js'
import { closeThenNav } from '../../lib/nav.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'

function GiveTemplate({ client, close }) {
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState('')   // the id being sent: one at a time, no double tap
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const requests = useRef({})   // by template: a repeat after a lost answer is answered by the server, not done twice
  useEffect(() => { trainerApi.templates().then(r => setList(r.templates || []), e => { setList([]); setError(errorText(e)) }) }, [])
  const give = async tpl => {
    if (busy) return
    setBusy(tpl.id); setError('')
    try {
      const r = await trainerApi.assignTemplate(tpl.id, [client.linkId], requests.current[tpl.id] ||= newRequestId())
      const text = [assignSummary(r.results, [client]), droppedLine(r.dropped)].filter(Boolean).join(' ')
      if (allFailed(r.results)) setError(text); else setDone(text)
    } catch (e) { setError(errorText(e)) }
    finally { setBusy('') }
  }
  if (done) return <>
    <h3>{client.name}</h3>
    <div role="status" style={{ lineHeight: 1.4, marginBottom: 16 }}>{done}</div>
    <Button variant="primary" onClick={close}>Готово</Button>
  </>
  return <>
    <h3 style={{ marginBottom: 4 }}>Программа: {client.name}</h3>
    <div className="dim small" style={{ marginBottom: 12, lineHeight: 1.4 }}>{client.managed ? 'Рутины сразу появятся в дневнике' : 'Придёт предложение, подопечный примет его сам'}</div>
    {list && list.length > 0 && <div className="list menu-list">{list.map(tpl => <div key={tpl.id} className={'item menu-item' + (busy ? ' disabled' : '')} {...tappable(busy ? null : () => give(tpl))}>
      <div className="grow"><div className="tt">{tpl.name}</div><div className="ss">{busy === tpl.id ? 'Отправляем…' : compositionLine(tpl.routineNames)}</div></div>
      <Icon name="chevronRight" className="menu-chev" />
    </div>)}</div>}
    {list && !list.length && !error && <>
      <div className="dim small" style={{ lineHeight: 1.4, marginBottom: 16 }}>Шаблонов пока нет. Сохраните свои рутины как шаблон, и их можно будет давать подопечным в одно касание.</div>
      <Button variant="primary" onClick={() => closeThenNav(close, '/trainer/templates')}>К шаблонам</Button>
    </>}
    {error && <div role="alert" className="small" style={{ color: 'var(--red)', margin: '12px 0 0', lineHeight: 1.4 }}>{error}</div>}
  </>
}

export const templateSheet = props => useUI.getState().openSheet(close => <GiveTemplate {...props} close={close} />)
