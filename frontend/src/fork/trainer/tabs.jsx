/* The bottom bar where it differs from openGym's (components/TabBar.jsx): a client's diary read only, and the last
   tab, which leads a trainer to the cabinet and back. `Tab` is openGym's own button; `go` its switchTab. */
import { t } from '../../lib/i18n.js'
import { isManagedMode, diaryGrants } from './managed-mode.js'
import { leaveManagedDiary } from './ManagedBar.jsx'

const Back = ({ Tab }) => <Tab active={false} icon="chevronLeft" label="К подопечным" onClick={leaveManagedDiary} />

/** A Telegram client's diary: no Start, no plan, no library; the sections the client opened, and the way back. */
export function ReadonlyTabs({ Tab, cur, go }) {
  const g = diaryGrants()
  return <nav id="tabbar">
    <Tab active={cur === 'home'} icon="house" label={t('Home')} onClick={() => go('/home')} />
    {g.history && <Tab active={cur === 'history'} icon="history" label="История" onClick={() => go('/history')} />}
    {g.stats && <Tab active={cur === 'stats'} icon="chart" label={t('Stats')} onClick={() => go('/stats')} />}
    {g.measures && <Tab active={cur === 'measurements'} icon="scale" label="Замеры" onClick={() => go('/measurements')} />}
    <Back Tab={Tab} />
  </nav>
}

/** The last tab: back to the cabinet from a client's diary, the cabinet for a trainer, else null (openGym's own).
 *  The exercise library is one tap away from the cabinet, and is not there in a client's diary. */
export function ourLastTab({ Tab, cur, user, go }) {
  if (isManagedMode()) return <Back Tab={Tab} />
  return user?.trainer ? <Tab active={cur === 'trainer'} icon="personCircle" label="Кабинет" onClick={() => go('/trainer')} /> : null
}
