// What the bot sends a person: the report of a finished workout (a PNG card, or plain text), the weekly recap, and the
// trainer's reminder that a client comes today. Best effort: nothing here can fail a request.
import { TELEGRAM_BOT_TOKEN, TELEGRAM_CARDS, TELEGRAM_LOGIN } from './config.js';
import {
  notificationLang, notificationState, previousWeekRange, publicNotificationPreferences, statsForWorkout, weekStart, weeklySummaryText, workoutNotificationText,
} from './telegram-notifications.mjs';
import { cardModel, renderCardPng, workoutCardSvg } from './telegram-card.mjs';
import { displayName, expectedOn, isTrainer, reminderDecision, reminderText } from './trainer.js';

export function telegramMessages({ db, saveDb, userNow, readStateCached }) {
  // Telegram messages are a separate, explicit opt-in from web push. All outgoing requests use the
  // server-only bot token; fixed diagnostics deliberately omit Telegram's response and token URL.
  async function sendTelegramNotification(telegramId, text, replyMarkup) {
    if (!TELEGRAM_LOGIN || typeof telegramId !== 'string' || !telegramId) return false;
    try {
      const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: telegramId, text, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) }), signal: AbortSignal.timeout(8000),
      });
      const result = await response.json();
      if (!response.ok || result?.ok !== true) throw new Error('Telegram rejected notification');
      return true;
    } catch {
      console.warn('telegram notification delivery failed');
      return false;
    }
  }

  // The workout report is a PNG card (telegram-card.mjs) with a short caption. Any failure on the
  // way (renderer missing, Telegram rejecting the photo) falls back to the plain text message.
  async function sendTelegramPhoto(telegramId, png, caption) {
    if (!TELEGRAM_LOGIN || typeof telegramId !== 'string' || !telegramId) return false;
    try {
      const form = new FormData();
      form.append('chat_id', telegramId);
      form.append('caption', caption.slice(0, 1000));
      form.append('photo', new Blob([png], { type: 'image/png' }), 'workout.png');
      const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendPhoto`, {
        method: 'POST', body: form, signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok || result?.ok !== true) throw new Error('Telegram rejected photo');
      return true;
    } catch {
      console.warn('telegram card delivery failed');
      return false;
    }
  }

  const NL = String.fromCharCode(10);
  async function sendWorkoutReport(user, workout, state, lang, phraseIndex) {
    const text = workoutNotificationText(workout, state, lang);
    if (TELEGRAM_CARDS) {
      try {
        const png = await renderCardPng(workoutCardSvg(cardModel(workout, state, lang, phraseIndex)));
        if (png && await sendTelegramPhoto(user.telegramId, png, text.split(NL).slice(0, 3).join(NL))) return;
      } catch { console.warn('telegram card could not be built'); }
    }
    await sendTelegramNotification(user.telegramId, text);
  }

  function maybeNotifyNewWorkout(user, previous, next) {
    if (!TELEGRAM_LOGIN || user.disabled || !user.telegramId) return;
    const prefs = publicNotificationPreferences(user);
    if (!prefs.workoutUpdates) return;
    const before = new Set((Array.isArray(previous?.workouts) ? previous.workouts : [])
      .map(workout => workout?.id).filter(id => typeof id === 'string' || Number.isSafeInteger(id)).map(String));
    const attempted = new Set(notificationState(user).attemptedWorkoutIds);
    const now = Date.now();
    const added = (Array.isArray(next?.workouts) ? next.workouts : [])
      .filter(workout => workout && (typeof workout.id === 'string' || Number.isSafeInteger(workout.id)))
      .filter(workout => !before.has(String(workout.id)) && !attempted.has(String(workout.id)))
      .filter(workout => Number.isFinite(workout.end) && workout.end >= now - 48 * 60 * 60 * 1000 && workout.end <= now + 5 * 60 * 1000)
      .map(workout => ({ workout, stats: statsForWorkout(workout) }))
      .filter(item => item.stats.sets > 0)
      .sort((a, b) => b.workout.end - a.workout.end);
    if (!added.length) return;

    // A sync may add several recent records (for example after being offline). Send one useful
    // digest for the newest workout and record the whole batch before calling Telegram, so a retry
    // of the same state write cannot spam the chat.
    const ids = added.map(({ workout }) => String(workout.id));
    const state = notificationState(user);
    state.attemptedWorkoutIds = [...state.attemptedWorkoutIds, ...ids].slice(-500);
    // The closing phrase on the card rotates through a fixed list, one step per report.
    const phraseIndex = Number.isSafeInteger(state.cardPhraseIdx) && state.cardPhraseIdx >= 0 ? state.cardPhraseIdx % 12 : 0;
    state.cardPhraseIdx = (phraseIndex + 1) % 12;
    try { saveDb(); } catch { console.error('telegram notification checkpoint could not be saved'); return; }
    const latest = added[0].workout;
    void sendWorkoutReport(user, latest, next, notificationLang(user, next), phraseIndex);
  }

  function telegramWeeklyTick() {
    if (!TELEGRAM_LOGIN) return;
    for (const user of db.users) {
      if (user.disabled || !user.telegramId) continue;
      const prefs = publicNotificationPreferences(user);
      if (!prefs.weeklySummary) continue;
      try {
        const now = userNow(prefs.timezone);
        if (!now || now.weekday !== 1 || now.hhmm < '09:00') continue;
        const thisWeek = weekStart(now.date);
        if (!thisWeek) continue;
        const checkpoint = notificationState(user);
        if (checkpoint.lastWeeklySummaryKey === thisWeek) continue;
        const S = readStateCached(user.id);
        if (!S || !Array.isArray(S.workouts)) continue;
        const range = previousWeekRange(thisWeek);
        const workouts = S.workouts.filter(workout => typeof workout?.d === 'string'
          && workout.d >= range.from && workout.d <= range.to);
        checkpoint.lastWeeklySummaryKey = thisWeek;
        saveDb();
        const text = weeklySummaryText(workouts, S, range, notificationLang(user, S));
        if (text) void sendTelegramNotification(user.telegramId, text);
      } catch {
        console.error('telegram weekly summary skipped for an unreadable profile');
      }
    }
  }

  // The trainer's reminders: "this client comes today", once a day, from the schedule of each link that has it on.
  // The time zone is the trainer's own (set by the app when the schedule is saved); none known, no reminder.
  function trainerRemindersTick() {
    if (!TELEGRAM_LOGIN) return;
    for (const link of db.trainerLinks || []) {
      if (!link.schedule || !link.schedule.remind || link.status !== 'active') continue;
      const trainer = db.users.find(u => u.id === link.coachUid);
      if (!trainer || trainer.disabled || !trainer.telegramId || !isTrainer(trainer) || !trainer.trainer.tz) continue;
      const now = userNow(trainer.trainer.tz);
      if (!now) continue;
      const what = reminderDecision(link, now);   // null while the client is on pause
      if (!what) continue;
      const client = db.users.find(u => u.id === link.clientUid);
      link.lastRemindDate = now.date;
      link.lastRemindTime = expectedOn(link, now.date)?.time ?? '';
      saveDb();
      if (what === 'send' && client && !client.disabled) void sendTelegramNotification(trainer.telegramId, reminderText(displayName(client), expectedOn(link, now.date)?.time));
    }
  }
  setInterval(trainerRemindersTick, Math.max(1000, +(process.env.TELEGRAM_WEEKLY_TICK_MS || 60000) || 60000)).unref();

  const TELEGRAM_WEEKLY_TICK_MS = Math.max(1000, +(process.env.TELEGRAM_WEEKLY_TICK_MS || 60000) || 60000);
  setInterval(telegramWeeklyTick, TELEGRAM_WEEKLY_TICK_MS).unref();
  return { sendTelegramNotification, maybeNotifyNewWorkout };
}
