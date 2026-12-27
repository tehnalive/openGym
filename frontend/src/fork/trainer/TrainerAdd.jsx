// Adding a client (TG14): an invitation link for somebody with Telegram, or a diary the trainer keeps for somebody without.
// One sheet from the cabinet; its last step offers what comes next. Russian only.
import { useState } from 'react'
import { useUI } from '../../store/useUI.js'
import { trainerApi, errorText } from './trainer.js'
import { loadCabinet, useCabinet } from './cabinet.js'
import { usualWeekSheet } from './TrainerSession.jsx'
import { templateSheet } from './TrainerGive.jsx'
import { openManagedDiary } from './ManagedBar.jsx'
import { copyLink, sendLink } from '../plan-link.js'
import { closeThenNav } from '../../lib/nav.js'
import { tappable } from '../../lib/use-sheet-keyboard.js'
import { Button, Check, Segmented, TextField } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'

const toast = m => useUI.getState().toast(m)
const inviteText = 'Приглашаю вас в Жимолость: откройте ссылку, и я смогу смотреть ваш дневник тренировок. Вы сами решите, что мне открыть, и сможете закрыть доступ в любой момент.'
export const untilText = iso => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) }

const Choice = ({ icon, title, sub, onClick, disabled }) => <div className={'item menu-item' + (disabled ? ' disabled' : '')} aria-disabled={disabled || undefined} {...tappable(disabled ? null : onClick)}>
  <span className="lrow-i"><Icon name={icon} /></span>
  <div className="grow"><div className="tt">{title}</div>{sub && <div className="ss">{sub}</div>}</div>
  <Icon name="chevronRight" className="menu-chev" />
</div>

function AddClient({ close }) {
  const { me, clients } = useCabinet()
  const [step, setStep] = useState('choose')   // 'choose', 'link' (made: the invitation), 'form', 'added' (made: the client)
  const [made, setMade] = useState(null)
  const [form, setForm] = useState({ name: '', note: '', unit: 'kg', age: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const run = async (job, next) => {
    setBusy(true); setError('')
    try { setMade(await job()); setStep(next); loadCabinet() } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  const alert = error && <div role="alert" className="small" style={{ color: 'var(--red)', margin: '12px 0 0', lineHeight: 1.4 }}>{error}</div>

  if (step === 'choose' && me && clients && clients.length >= me.limit) return <>
    <h3>Свободных мест нет</h3>
    <div className="dim small" style={{ lineHeight: 1.4, marginBottom: 16 }}>Сейчас доступно {me.limit} подопечных, позже появится возможность добавить больше. Место освобождается, когда подопечный уходит в архив.</div>
    <Button onClick={close}>Понятно</Button>
  </>
  if (step === 'choose') return <>
    <h3>Новый подопечный</h3>
    <div className="list menu-list">
      <Choice icon="share" title="Есть Telegram" sub="Откроет ссылку и сам решит, что вам показать" disabled={busy}
        onClick={() => run(() => trainerApi.invite({}), 'link')} />
      <Choice icon="note" title="Нет Telegram" sub="Дневник ведёте вы, прямо на занятии" disabled={busy} onClick={() => setStep('form')} />
    </div>
    {alert}
  </>
  if (step === 'link') return <>
    <h3>Ссылка готова</h3>
    <div className="dim small" style={{ marginBottom: 12, lineHeight: 1.4 }}>Работает один раз, до {untilText(made.expires)}. Отправляйте только тому, кого приглашаете.</div>
    <input readOnly value={made.link} aria-label="Ссылка-приглашение" onFocus={e => e.target.select()} style={{ width: '100%', boxSizing: 'border-box', marginBottom: 12 }} />
    <Button variant="primary" icon="share" onClick={async () => { if (await sendLink(made.link, inviteText) === 'copied') toast('Ссылка скопирована. Отправьте её подопечному.') }}>Отправить</Button>
    <div style={{ height: 8 }} />
    <Button onClick={async () => toast(await copyLink(made.link) ? 'Ссылка скопирована' : 'Не удалось скопировать')}>Скопировать</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>Готово</Button>
  </>
  if (step === 'form') return <>
    <h3>Подопечный без Telegram</h3>
    <TextField value={form.name} maxLength={40} placeholder="Имя" aria-label="Имя подопечного" onChange={e => set({ name: e.target.value })} />
    <div style={{ height: 8 }} />
    <TextField value={form.note} maxLength={200} placeholder="Заметка, если нужна" aria-label="Заметка" onChange={e => set({ note: e.target.value })} />
    <div style={{ height: 8 }} />
    <Segmented value={form.unit} onChange={unit => set({ unit })} options={[{ value: 'kg', label: 'кг' }, { value: 'lb', label: 'фунты' }]} />
    <div className="row" style={{ gap: 10, margin: '16px 0', alignItems: 'flex-start' }}>
      <Check checked={form.age} onChange={age => set({ age })} label="Подопечному есть 18 лет и он согласен" />
      <span className="small" style={{ lineHeight: 1.4 }}>Подопечному есть 18 лет, он согласен, что я веду его дневник. Данные хранятся на сервере, их можно скачать и удалить.</span>
    </div>
    <Button variant="primary" disabled={busy || !form.age || !form.name.trim()} onClick={() => run(() => trainerApi.addManaged({ name: form.name, note: form.note, unit: form.unit, ageConfirmed: form.age }), 'added')}>{busy ? 'Добавляем…' : 'Добавить'}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" disabled={busy} onClick={() => { setStep('choose'); setError('') }}>Назад</Button>
    {alert}
  </>
  // The sheet that opens next takes this one's place.
  const then = job => () => { close(); job() }
  const client = { linkId: made.linkId, name: made.name, managed: true, schedule: null }
  return <>
    <h3>{made.name}: дневник создан</h3>
    <div className="list menu-list">
      <Choice icon="calendar" title="Задать дни занятий" sub="Появятся в расписании" onClick={then(() => usualWeekSheet(client))} />
      <Choice icon="clipboard" title="Дать программу" sub="Из ваших шаблонов" onClick={then(() => templateSheet({ client }))} />
      <Choice icon="play" title="Открыть дневник" sub="Записать первую тренировку" onClick={() => { if (!openManagedDiary(made.linkId, made.name, { from: '/trainer/clients' })) closeThenNav(close, '/trainer/m/' + made.linkId) }} />
    </div>
    <div style={{ height: 12 }} />
    <Button variant="ghost" className="dim" onClick={close}>Потом</Button>
  </>
}

export const addClientSheet = () => useUI.getState().openSheet(close => <AddClient close={close} />)
