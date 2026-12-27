/* The bottom bar where it differs from openGym's (components/TabBar.jsx): the cabinet's own, a client's diary read only,
   and the last tab of the ordinary one, which leads a trainer to the cabinet and back. `Tab` is openGym's own button; `go`
   its switchTab. */
import { t } from '../../lib/i18n.js'
import { isManagedMode, isReadonlyMode, diaryGrants } from './managed-mode.js'
import { leaveManagedDiary } from './ManagedBar.jsx'

const Back = ({ Tab }) => <Tab active={false} icon="person" label="Кабинет" onClick={leaveManagedDiary} />

/** A Telegram client's diary: no Start, no plan, no library; the sections the client opened, and the way back. */
function ReadonlyTabs({ Tab, cur, go }) {
  const g = diaryGrants()
  return <nav id="tabbar">
    <Tab active={cur === 'home'} icon="house" label={t('Home')} onClick={() => go('/home')} />
    {g.history && <Tab active={cur === 'history'} icon="history" label="История" onClick={() => go('/history')} />}
    {g.stats && <Tab active={cur === 'stats'} icon="chart" label={t('Stats')} onClick={() => go('/stats')} />}
    {g.measures && <Tab active={cur === 'measurements'} icon="scale" label="Замеры" onClick={() => go('/measurements')} />}
    <Back Tab={Tab} />
  </nav>
}

/** The cabinet: a client's own page belongs to the clients. */
function CabinetTabs({ Tab, path, go }) {
  const at = path === '/trainer' ? 'calendar' : path === '/trainer/templates' ? 'templates' : 'clients'
  return <nav id="tabbar">
    <Tab active={at === 'calendar'} icon="calendar" label="Расписание" onClick={() => go('/trainer')} />
    <Tab active={at === 'clients'} icon="person" label="Подопечные" onClick={() => go('/trainer/clients')} />
    <Tab active={at === 'templates'} icon="clipboard" label="Шаблоны" onClick={() => go('/trainer/templates')} />
    <Tab active={false} icon="house" label="Мой дневник" onClick={() => go('/home')} />
  </nav>
}

/** The whole bar where it is ours, else null: openGym's. */
export function ourTabs({ Tab, cur, path, user, go }) {
  if (isReadonlyMode()) return <ReadonlyTabs Tab={Tab} cur={cur} go={go} />
  if (cur === 'trainer' && user?.trainer && !isManagedMode()) return <CabinetTabs Tab={Tab} path={path} go={go} />
  return null
}

/** The last tab: the cabinet, for a trainer and in a client's diary, else null (openGym's own). The exercise library is
 *  one tap away in the cabinet, and is not there in a client's diary. */
export function ourLastTab({ Tab, cur, user, go }) {
  if (isManagedMode()) return <Back Tab={Tab} />
  return user?.trainer ? <Tab active={cur === 'trainer'} icon="person" label="Кабинет" onClick={() => go('/trainer')} /> : null
}
