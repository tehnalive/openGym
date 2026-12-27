// The cabinet's clients (TG14): who needs a look first, one line on how each is doing, and behind "⋯" everything else that
// can be done with a client. A tap on the row opens their diary. Below: invitations nobody answered yet, and the archive.
// Russian only, like the other trainer screens.
import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { trainerApi, errorText, archivedText, clientLine, clientScore, grantsText, groupClients, pauseText, scheduleText } from './trainer.js'
import { loadCabinet, patchClient, useCabinetData } from './cabinet.js'
import { exportFile, saveFile } from './trainer-managed.js'
import ClientLifecycle from './TrainerLifecycle.jsx'
import { usualWeekSheet } from './TrainerSession.jsx'
import { passSheet } from './PassSheet.jsx'
import { cap, passLeft } from './visits.js'
import { templateSheet } from './TrainerGive.jsx'
import { addClientSheet, untilText } from './TrainerAdd.jsx'
import { openDiary } from './ManagedBar.jsx'
import { runningWorkout } from './managed-mode.js'
import { copyLink } from '../plan-link.js'
import { closeThenNav } from '../../lib/nav.js'
import { confirmSheet, menuSheet } from '../../sheets.jsx'
import { Row, Section } from '../../components/ui.jsx'
import ProfileAvatar from '../ProfileAvatar.jsx'
import Icon from '../../components/Icon.jsx'

const toast = m => useUI.getState().toast(m)
const FROM = '/trainer/clients'
// The page of one client: the data of a diary the trainer keeps, or what a Telegram client opened.
const pageOf = c => (c.managed ? '/trainer/m/' : '/trainer/') + c.linkId
const openClient = (c, more) => { if (!openDiary(c, { from: FROM, ...more })) closeThenNav(() => {}, pageOf(c)) }

const pauseSheet = c => useUI.getState().openSheet(close => <>
  <h3>{c.name}</h3>
  <ClientLifecycle linkId={c.linkId} name={c.name} pause={c.pause} onPause={pause => { patchClient(c.linkId, { pause }); loadCabinet() }} onArchived={() => { close(); loadCabinet() }} />
</>)

/** Everything there is to do with a client, the frequent first. */
export function clientSheet(c) {
  const running = !!runningWorkout(c.linkId)
  menuSheet({
    title: c.name,
    subtitle: c.managed ? c.note || 'Без Telegram, дневник ведёте вы' : 'Открыто: ' + grantsText(c.grants),
    sections: [
      { items: [
        c.managed && { icon: 'play', accent: true, label: running ? 'Продолжить тренировку' : 'Начать тренировку', onClick: () => openClient(c, { start: true }) },
        { icon: 'note', label: 'Открыть дневник', sub: c.managed ? '' : 'Только чтение', onClick: () => openClient(c) },
        { icon: 'calendar', label: 'Расписание', sub: scheduleText(c.schedule) || 'Дни не заданы', onClick: () => usualWeekSheet(c) },
        c.pass !== undefined && { icon: 'hourglass', label: 'Абонемент', sub: c.pass ? cap(passLeft(c.pass)) : 'Не заведён', onClick: () => passSheet(c) },
        { icon: 'clipboard', label: 'Дать программу', sub: 'Из ваших шаблонов', onClick: () => templateSheet({ client: c }) },
      ] },
      { items: [
        { icon: 'pause', label: 'Пауза и архив', sub: pauseText(c.pause), onClick: () => pauseSheet(c) },
        { icon: c.managed ? 'download' : 'chart', label: c.managed ? 'Данные и удаление' : 'Сводка', onClick: () => closeThenNav(() => {}, pageOf(c)) },
      ] },
    ],
  })
}

function Client({ c }) {
  const running = !!runningWorkout(c.linkId), line = clientLine(c), score = clientScore(c), week = scheduleText(c.schedule)
  // The name is the row's own button, stretched over all of it (openGym's .tap-main); «…» stands beside it, above.
  return <div className={'item tap-host tc-row' + (c.pause ? ' off' : '')}>
    <ProfileAvatar user={{ id: c.linkId, name: c.name, avatarUrl: c.avatarUrl }} size={40} neutral />
    <button type="button" className="grow item-open tap-main" onClick={() => openClient(c)}><span className="tt">{c.name}</span>
      <span className={'ss' + (line.warn && !running ? ' tc-warn' : '')}>{running ? 'Идёт тренировка' : line.text}</span>
      {week && <span className="ss">{week}</span>}</button>
    {score && <span className="tc-pct" role="img" title={score.label} aria-label={score.label}><b style={score.color ? { color: score.color } : undefined}>{score.value}</b><small>{score.unit}</small></span>}
    <button type="button" className="iconbtn" aria-label={'Действия: ' + c.name} onClick={() => clientSheet(c)}><Icon name="more" /></button>
  </div>
}

function Archived({ c, busy, onRestore }) {
  const download = async () => {
    try {
      const file = exportFile(await trainerApi.managedExport(c.linkId))
      if (saveFile(file.name, file.text)) toast('Файл сохранён')
      else toast(await copyLink(file.text) ? 'Файл не сохранился, данные скопированы текстом' : 'Не удалось выгрузить данные')
    } catch (e) { toast(errorText(e)) }
  }
  const sure = (opts, job, done) => confirmSheet({ ...opts, danger: true, onConfirm: async () => { try { await job(); toast(done); await loadCabinet() } catch (e) { toast(errorText(e)) } } })
  const remove = () => sure({ title: 'Удалить подопечного?', message: `Дневник «${c.name}» будет стёрт без возврата. Если нужна копия, сначала скачайте данные.`, confirmText: 'Удалить навсегда' },
    () => trainerApi.deleteManaged(c.linkId), 'Подопечный удалён')
  const end = () => sure({ title: 'Завершить связь?', message: `${c.name} исчезнет из архива. Пригласить снова можно по новой ссылке.`, confirmText: 'Завершить' },
    () => trainerApi.endLink(c.linkId), 'Связь завершена')
  const menu = () => menuSheet({ title: c.name, subtitle: archivedText(c.archivedOn || c.archivedAt), items: [
    { icon: 'undo', label: 'Вернуть из архива', onClick: onRestore },
    c.managed && { icon: 'download', label: 'Скачать данные', onClick: download },
    c.managed ? { icon: 'trash', label: 'Удалить навсегда', danger: true, onClick: remove } : { icon: 'linkSlash', label: 'Завершить связь', danger: true, onClick: end },
  ] })
  return <div className="item">
    <ProfileAvatar user={{ id: c.linkId, name: c.name }} size={36} neutral />
    <div className="grow"><div className="tt">{c.name}</div><div className="ss">{archivedText(c.archivedOn || c.archivedAt)}</div></div>
    <button type="button" className="btn sm tinted" disabled={busy} aria-label={'Вернуть: ' + c.name} onClick={onRestore}>Вернуть</button>
    <button type="button" className="iconbtn" aria-label={'Действия: ' + c.name} onClick={menu}><Icon name="more" /></button>
  </div>
}

export default function TrainerClients() {
  const { me, clients, archived, error } = useCabinetData()
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [restoring, setRestoring] = useState(false)   // one at a time, no double tap
  if (me && !me.enabled) return <Navigate to="/settings" replace />

  const { attention, rest } = groupClients(clients)
  const invites = me?.invites || []
  const revoke = async id => {
    try { await trainerApi.revokeInvite(id); toast('Приглашение отозвано'); await loadCabinet() } catch (e) { toast(errorText(e)) }
  }
  const restore = async c => {
    if (restoring) return
    setRestoring(true)
    try { await trainerApi.restore(c.linkId); toast('Подопечный вернулся из архива'); await loadCabinet() } catch (e) { toast(errorText(e)) } finally { setRestoring(false) }
  }

  return <>
    <div className="hdr"><div><h1>Подопечные</h1><div className="sub">{me && clients ? `${clients.length} из ${me.limit}` : ' '}</div></div>
      {!!clients?.length && <button className="iconbtn" aria-label="Добавить подопечного" onClick={addClientSheet}><Icon name="plus" /></button>}</div>

    {error && <div role="alert" className="small" style={{ color: 'var(--red)', margin: '0 0 12px', lineHeight: 1.4 }}>{error}</div>}

    {attention.length > 0 && <section aria-label="Нужно внимание">
      <div className="tc-h"><h2>Нужно внимание</h2></div>
      <div className="list tc-list clients">{attention.map(c => <Client key={c.linkId} c={c} />)}</div>
    </section>}
    {rest.length > 0 && <section aria-label={attention.length ? 'Остальные' : 'Все подопечные'}>
      {attention.length > 0 && <div className="tc-h"><h2>Остальные</h2></div>}
      <div className="list tc-list clients">{rest.map(c => <Client key={c.linkId} c={c} />)}</div>
    </section>}
    {clients && !clients.length && <>
      <div className="empty"><div className="ico"><Icon name="person" /></div>Подопечных пока нет. Пригласите по ссылке в Telegram или заведите дневник сами.</div>
      <button className="btn primary" onClick={addClientSheet}>Добавить подопечного</button>
    </>}

    {invites.length > 0 && <div style={{ marginTop: 24 }}><Section title="Ждут ответа" footer="Ссылку можно отозвать, пока её не приняли">
      {invites.map(i => <Row key={i.id} icon="link" iconTint="var(--blue)" title={i.label || 'Приглашение'} subtitle={'до ' + untilText(i.expires)}>
        <button className="iconbtn" aria-label="Отозвать приглашение" onClick={() => revoke(i.id)}><Icon name="trash" /></button>
      </Row>)}
    </Section></div>}

    {archived.length > 0 && <section style={{ marginTop: 24 }}>
      <button type="button" className="tc-title" aria-expanded={archiveOpen} onClick={() => setArchiveOpen(o => !o)}>Архив, {archived.length}<Icon name="chevronDown" /></button>
      {archiveOpen && <div className="list tc-list">{archived.map(c => <Archived key={c.linkId} c={c} busy={restoring} onRestore={() => restore(c)} />)}</div>}
    </section>}
  </>
}
