// Plan compliance on a client's screen (TG14): the three tiles. The numbers come from the server
// (api/fork/trainer-compliance.js); the client never sees them. Russian only, like the other trainer screens.
import { complianceTiles } from './trainer.js'

/** "Соблюдение плана": 7, 30 and 90 days. `onSchedule` (optional) opens the schedule sheet when there is no schedule yet. */
export function ComplianceBlock({ compliance, onSchedule }) {
  if (!compliance) return null
  const tiles = complianceTiles(compliance)
  return <div className="card" style={{ marginBottom: 12 }} aria-label="Соблюдение плана">
    <div className="tt" style={{ marginBottom: 8 }}>Соблюдение плана</div>
    <div style={{ display: 'flex', gap: 8 }}>
      {tiles.map(t => <div key={t.key} role="group" aria-label={`${t.label}: ${t.pct}${t.color ? ',' : ''} ${t.sub}`}
        style={{ flex: 1, minWidth: 0, textAlign: 'center', padding: '8px 4px', borderRadius: 10, background: 'var(--surface-3)' }}>
        <div className="dim small">{t.label}</div>
        <div className="tt" style={{ fontSize: 22, lineHeight: 1.2, color: t.color || 'var(--label)', fontVariantNumeric: 'tabular-nums' }}>{t.pct}</div>
        <div className="dim small" style={{ lineHeight: 1.3 }}>{t.sub}</div>
      </div>)}
    </div>
    <div className="dim small" style={{ marginTop: 8, lineHeight: 1.4 }}>{!compliance.hasSchedule ? 'Задайте расписание, чтобы видеть соблюдение плана.'
      : tiles.some(t => t.color) ? 'Считаются дни из расписания, кроме пауз. Сегодня не входит, пока нет тренировки.'
        : 'Процент появится после первого дня из расписания.'}</div>
    {!compliance.hasSchedule && onSchedule && <button className="btn" style={{ marginTop: 8 }} onClick={onSchedule}>Задать расписание</button>}
  </div>
}
