// What the trainer's calendar shows beside the schedule (TG14, docs/telegram/TRAINER_MODE.md section 18): the days a
// client trained, with the pauses and the archive of that time (a day of theirs is not a missed one), and which routine the
// diary has for the coming days. Pure. Only what the client opened: the first needs the history, the last is for a diary
// the trainer keeps (a Telegram client's plan is not among the things to open).
import { effectiveRoutineId } from '../queue.js';
import { addDays, validDay } from './trainer.js';

export const TRAINED_BACK = 45;   // days: the month on the screen and the end of the one before
export const PLAN_AHEAD = 14;

export function calendarOf(link, S, today) {
  if (!S) return {};
  const out = {};
  if (link.grants && link.grants.history) {
    const from = addDays(today, -TRAINED_BACK), to = addDays(today, 1);   // the client's zone may be ahead of the trainer's
    const days = (Array.isArray(S.workouts) ? S.workouts : []).map(w => w && w.d).filter(d => validDay(d) && d >= from && d <= to);
    out.trained = [...new Set(days)].sort();
    const away = (Array.isArray(link.pauses) ? link.pauses : []).filter(p => p && p.from <= to && (p.to == null || p.to >= from));
    if (away.length) out.away = away.map(p => ({ from: p.from, to: p.to ?? null }));
  }
  if (link.managed === true) {
    out.plan = {};
    try {
      for (let i = 0; i <= PLAN_AHEAD; i++) {
        const iso = addDays(today, i), id = effectiveRoutineId(S, iso, today), name = id && (S.routines || []).find(r => r && r.id === id)?.name;
        if (typeof name === 'string' && name) out.plan[iso] = name;
      }
    } catch { /* a diary with a damaged plan: the calendar just does not name the routine */ }
  }
  return out;
}
