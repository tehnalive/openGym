// Trainer mode in Settings (TG14): "my trainer" for a client; for everybody else one row, which switches the role on
// in a sheet of its own and afterwards leads into the cabinet. Shown to Telegram profiles only. Russian only, like the
// other Telegram-only screens.
import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { useUI } from '../../store/useUI.js'
import { closeThenNav, nav } from '../../lib/nav.js'
import { trainerApi, errorText, grantsText, pauseText } from './trainer.js'
import { once, useSending } from './marking.js'
import { dateText } from './calendar.js'
import { cap, passLeft } from './visits.js'
import { Button, Check, Row, Section, Switch } from '../../components/ui.jsx'
import { confirmSheet } from '../../sheets.jsx'

const toast = m => useUI.getState().toast(m)

/** Switch the role. The tab bar shows the cabinet instead of the exercise library for a trainer (components/TabBar.jsx). */
async function setRole(on) {
  await trainerApi.setRole(on, on)
  useStore.setState(s => ({ user: s.user ? { ...s.user, trainer: on } : s.user }))
}

function BecomeTrainer({ close }) {
  const [age, setAge] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const start = async () => {
    setBusy(true); setError('')
    try { await setRole(true); closeThenNav(close, '/trainer') } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  return <>
    <h3>Режим тренера</h3>
    <div style={{ lineHeight: 1.45, marginBottom: 12 }}>Появится кабинет: расписание занятий, дневники подопечных и готовые программы для них. Место есть для пяти подопечных.</div>
    <div className="dim small" style={{ lineHeight: 1.4, marginBottom: 16 }}>Ваш собственный дневник остаётся отдельным, вкладка «Кабинет» ведёт из него к подопечным и обратно.</div>
    <div className="row" style={{ gap: 10, marginBottom: 16 }}>
      <Check checked={age} onChange={setAge} label="Мне есть 18 лет" /><span className="small">Мне есть 18 лет</span>
    </div>
    <Button variant="primary" disabled={busy || !age} onClick={start}>{busy ? 'Включаем…' : 'Включить'}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>Отмена</Button>
    {error && <div role="alert" className="small" style={{ color: 'var(--red)', margin: '12px 0 0', lineHeight: 1.4 }}>{error}</div>}
  </>
}

const passWords = p => (p.left === 0 ? 'Закончился' : cap(passLeft(p)))

export default function TrainerSettings() {
  const user = useStore(s => s.user)
  const [me, setMe] = useState(null)
  const load = useCallback(() => trainerApi.me().then(setMe).catch(() => setMe(false)), [])
  useEffect(() => { if (user) load() }, [user?.id, load])
  const linkId = me?.asClient?.linkId
  const sending = !!useSending(s => s[linkId])
  if (!user || !me) return null

  const trainer = me.trainer
  const stop = () => confirmSheet({
    title: 'Выключить режим тренера?',
    message: 'Кабинет исчезнет, приглашения без ответа перестанут работать. Подопечных сначала нужно отвязать или удалить.',
    confirmText: 'Выключить', danger: true,
    onConfirm: async () => { try { await setRole(false); toast('Режим тренера выключен'); await load() } catch (e) { toast(errorText(e)) } },
  })
  // The trainer may have moved the client to the archive: the link still stands (no other trainer can be accepted) but
  // the trainer sees nothing. Or put them on pause: the access is the same, only the reminders stop.
  const archived = me.asClient?.status === 'archived'
  const endTrust = () => confirmSheet({
    title: archived ? 'Завершить связь с тренером?' : 'Прекратить доступ тренера?',
    message: archived
      ? `${me.asClient.coachName} перенёс вас в архив и сейчас не видит ваш дневник. Связь будет завершена, ваши данные останутся у вас. После этого можно принять другого тренера.`
      : `${me.asClient.coachName} сразу перестанет видеть ваш дневник. Ваши данные останутся у вас. То, что тренер уже увидел, вернуть нельзя.`,
    confirmText: archived ? 'Завершить' : 'Прекратить', danger: true,
    onConfirm: async () => {
      try { await trainerApi.endLink(me.asClient.linkId); toast('Доступ закрыт'); await load() }
      catch (e) { toast(errorText(e)) }
    },
  })

  const askMe = on => once(linkId, async () => {
    try {
      const said = await trainerApi.reminders(linkId, on)
      setMe(m => ({ ...m, asClient: { ...m.asClient, tell: said.tell, quiet: said.quiet } }))
    } catch (e) { toast(errorText(e)) }
  })
  const { next, pass, tell, quiet } = (!archived && me.asClient) || {}

  return <>
    {me.asClient && <Section title="Мой тренер" footer={archived
      ? 'Тренер перенёс вас в архив: он не видит ваши данные. Пока связь не завершена, принять другого тренера нельзя.'
      : 'Тренер только смотрит. Вы можете закрыть доступ в любой момент.'}>
      <Row icon="personCircle" iconTint="var(--blue)" title={me.asClient.coachName}
        subtitle={archived ? 'Связь в архиве у тренера' : [me.asClient.pause ? pauseText(me.asClient.pause) : '', 'Открыто: ' + grantsText(me.asClient.grants)].filter(Boolean).join(' · ')} />
      {next && <Row icon="calendar" iconTint="var(--green)" title="Следующее занятие" subtitle={dateText(next.date) + (next.time ? ' в ' + next.time : '')} />}
      {pass && <Row icon="hourglass" iconTint="var(--orange)" title="Абонемент" subtitle={passWords(pass)} />}
      {tell && <Row icon="bell" iconTint="var(--blue)" title="Спрашивать меня накануне">
        <Switch checked={!quiet} disabled={sending} aria-label="Спрашивать меня накануне" onChange={askMe} />
      </Row>}
      <Row icon="signOut" iconTint="var(--red)" title={archived ? 'Завершить связь' : 'Прекратить доступ'} danger onClick={endTrust} />
    </Section>}
    {trainer.enabled
      ? <Section title="Режим тренера">
        <Row icon="person" iconTint="var(--green)" title="Кабинет тренера" subtitle={`Подопечных: ${trainer.clients} из ${trainer.limit}`} accessory="chevron" onClick={() => nav('/trainer')} />
        <Row icon="signOut" iconTint="var(--grey)" title="Выключить режим тренера" onClick={stop} />
      </Section>
      : <Section>
        <Row icon="person" iconTint="var(--green)" title="Стать тренером" subtitle="Расписание, дневники и программы подопечных" accessory="chevron"
          onClick={() => useUI.getState().openSheet(close => <BecomeTrainer close={close} />)} />
      </Section>}
  </>
}
