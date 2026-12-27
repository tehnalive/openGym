// The data of a client without Telegram (TG14, managed clients): the note, a copy to download, deleting the
// diary. The diary itself is the ordinary app, opened in the client's name from the cabinet
// (fork/trainer/managed-mode.js); nothing is recorded here. Russian only.
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { trainerApi, errorText, clientView } from './trainer.js'
import { exportFile, saveFile } from './trainer-managed.js'
import { openManagedDiary } from './ManagedBar.jsx'
import ManagedRoutines from './ManagedRoutines.jsx'
import { copyLink } from '../plan-link.js'
import Icon from '../../components/Icon.jsx'
import { confirmSheet } from '../../sheets.jsx'
import ClientLifecycle from './TrainerLifecycle.jsx'
import { ComplianceBlock } from './TrainerCompliance.jsx'
import { PassCard } from './PassSheet.jsx'
import { scheduleSheet } from './TrainerSchedule.jsx'

const toast = m => useUI.getState().toast(m)

export default function TrainerManaged() {
  const { linkId } = useParams()
  const nav = useNavigate()
  const [res, setRes] = useState(null)
  const [error, setError] = useState('')

  // Only the newest answer counts: a slow reply to an older read must not put old numbers back.
  const seq = useRef(0)
  useEffect(() => {
    let gone = false
    const n = ++seq.current
    setRes(null); setError('')
    trainerApi.managed(linkId).then(r => { if (!gone && n === seq.current) setRes(r) }).catch(e => { if (!gone && n === seq.current) setError(errorText(e)) })
    return () => { gone = true }
  }, [linkId])
  // After a pause, a lifted pause or a new schedule the percentages change: read the client again.
  const refresh = () => {
    const n = ++seq.current
    trainerApi.managed(linkId).then(r => { if (n === seq.current) setRes(x => (x ? { ...x, schedule: r.schedule, compliance: r.compliance, pause: r.pause } : x)) }).catch(() => {})
  }
  const back = () => nav('/trainer/clients')
  // A new schedule changes the plan the percentages are counted against: read them again.
  const planSheet = () => scheduleSheet({ linkId, name: res.name, schedule: res.schedule, onSaved: refresh })
  const counts = res ? (() => { const v = clientView(res.data); return `${v.workouts.length} трен., ${v.bodyweight.length} взвеш., ${v.measurements.length} замеров` })() : ''

  const exportData = async () => {
    try {
      const file = exportFile(await trainerApi.managedExport(linkId))
      if (!saveFile(file.name, file.text)) throw new Error('save')
      toast('Файл сохранён')
    } catch {
      // Some in-app browsers cannot save a file: the same text goes to the clipboard instead.
      try {
        const file = exportFile(await trainerApi.managedExport(linkId))
        toast(await copyLink(file.text) ? 'Файл не сохранился, данные скопированы текстом' : 'Не удалось выгрузить данные')
      } catch (e) { toast(errorText(e)) }
    }
  }
  const removeClient = () => confirmSheet({
    title: 'Удалить подопечного?', message: `Дневник «${res.name}» будет стёрт без возврата. Если нужна копия, сначала скачайте данные.`,
    confirmText: 'Удалить навсегда', danger: true,
    onConfirm: async () => {
      try { await trainerApi.deleteManaged(linkId); toast('Подопечный удалён'); back() } catch (e) { toast(errorText(e)) }
    },
  })

  return <>
    <div className="hdr"><button className="iconbtn" data-back="/trainer/clients" onClick={back} aria-label="Подопечные"><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{res?.name || 'Подопечный'}</h1>
        <div className="sub">Данные подопечного</div></div></div>
    {error && <>
      <div role="alert" className="small" style={{ color: 'var(--red)', marginBottom: 12, lineHeight: 1.4 }}>{error}</div>
      <button className="btn" onClick={back}>К списку</button>
    </>}
    {res && <>
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="tt">{res.name}</div>
        {res.note && <div className="dim small" style={{ lineHeight: 1.4, marginTop: 4 }}>{res.note}</div>}
        <div className="dim small" style={{ lineHeight: 1.4, marginTop: 4 }}>В дневнике: {counts}</div>
      </div>
      <PassCard linkId={linkId} />
      <ComplianceBlock compliance={res.compliance} onSchedule={planSheet} />
      <button className="btn primary" style={{ marginBottom: 12 }} onClick={() => openManagedDiary(res.linkId || linkId, res.name, { from: '/trainer/clients' })}>Открыть дневник</button>
      <ClientLifecycle linkId={linkId} name={res.name} pause={res.pause} onPause={refresh} onArchived={back} />
      {/* Its routines: to the templates, or copied to other clients (TRAINER_MODE.md section 17). */}
      <ManagedRoutines linkId={res.linkId || linkId} />
      <div className="dim small" style={{ margin: '14px 0 8px', lineHeight: 1.4 }}>
        У подопечного нет Telegram, поэтому дневник хранится на сервере под вашей ответственностью. Вы можете скачать его в любой момент и удалить целиком. Когда у подопечного появится свой аккаунт, он загрузит этот файл в приложении: Настройки → Импорт копии.
      </div>
      <button className="btn" style={{ marginBottom: 8 }} onClick={exportData}>Скачать данные подопечного</button>
      <button className="btn danger" onClick={removeClient}>Удалить подопечного</button>
    </>}
  </>
}
