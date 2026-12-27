// The bot's link to one day of the calendar (startapp=d_YYYYMMDD): leads the trainer into the cabinet once the app is past
// sign-in and the first screens; the calendar takes the day. For anybody else it does nothing.
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { peekPendingDay, takePendingDay } from '../plan-link.js'

export default function TrainerDayGate({ blocked }) {
  const navigate = useNavigate()
  const trainer = useStore(s => !!s.user?.trainer)
  useEffect(() => {
    if (blocked || !peekPendingDay()) return
    if (trainer) navigate('/trainer', { replace: true })
    else takePendingDay()
  }, [blocked])   // eslint-disable-line react-hooks/exhaustive-deps -- once per start
  return null
}
