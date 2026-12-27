// The mark «written by the trainer» on a workout (TG14, section 16). The server sets `via: 'coach'` when the trainer
// writes into a diary they keep; the mark travels with the workout through export and import. `text` is for the
// trainer's cabinet, which is Russian without t(); the app's own screens use the translated default.
import Icon from '../components/Icon.jsx'
import { ft } from './i18n.js'

export const isCoachWorkout = w => !!w && typeof w === 'object' && w.via === 'coach'

/** `block`: on a line of its own, with the space around it (the workout's detail sheet). */
export default function CoachMark({ w, text, block }) {
  if (!isCoachWorkout(w)) return null
  const label = text || ft('Written by the trainer')
  const mark = <span className="coach-mark" data-testid="coach-mark"><Icon name="person" />{label}</span>
  return block ? <div style={{ margin: '0 0 8px' }}>{mark}</div> : mark
}
