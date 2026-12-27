// What the server says about where the Coach's data goes, beside openGym's own consent text (the intake and the question
// before the first request). Sent only for the fork's provider, whose free models may keep and learn from what they are
// sent (api/fork/coach/openrouter-free.js coachNotice).
import { useStore } from '../store/useStore.js'
import { getLang } from '../lib/i18n.js'

export default function CoachNotice() {
  const notice = useStore(s => s.config)?.coach_notice
  return notice ? <div>{/^ru\b/i.test(getLang() || '') ? notice.ru : notice.en}</div> : null
}
