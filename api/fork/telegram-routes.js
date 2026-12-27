// /api/telegram/*: signing in with the data Telegram signed, and what the bot may send. The checks of the signed data are
// in telegram-auth.mjs.
import crypto from 'node:crypto';
import { TELEGRAM_BOT_TOKEN, TELEGRAM_LOGIN, telegramAllowlist } from './config.js';
import { validateTelegramInitData, TelegramAuthError } from './telegram-auth.mjs';
import { telegramLangCode, publicNotificationPreferences, validNotificationPreferences } from './telegram-notifications.mjs';

export function telegramRoutes({
  db, saveDb, json, readBody, readSession, audit, auditFail, strikeAddress, stateIdentityMatches, publicUser, sessionCookie, nameKey, claimFirstAdmin, INVITE_ONLY,
}) {
  // A window that loads its page again (a trainer back from a client's diary, «Обновить» in Telegram's menu) still has the
  // data Telegram signed when it opened, by then too old to sign in with. The session made from it stands, so the data
  // counts for that very account and for nobody else: it lets nobody in, and gives no new session.
  async function stillSignedIn(req, initData) {
    const identity = await validateTelegramInitData(initData, TELEGRAM_BOT_TOKEN, { maxAgeSeconds: 400 * 86400 });
    const user = readSession(req);
    return user && user.telegramId != null && String(user.telegramId) === String(identity.user.id) ? identity : null;
  }
  return {
    // Preferences are stored on the Telegram-bound account, never on a caller-supplied chat id.
    'GET /api/telegram/notifications': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      if (!stateIdentityMatches(req, res, user)) return;
      if (!TELEGRAM_LOGIN || !user.telegramId) return json(res, 403, { error: 'Telegram notifications are unavailable' });
      json(res, 200, { preferences: publicNotificationPreferences(user) });
    },
    'PUT /api/telegram/notifications': async (req, res) => {
      const user = readSession(req);
      if (!user) return json(res, 401, { error: 'not signed in' });
      if (!stateIdentityMatches(req, res, user)) return;
      if (!TELEGRAM_LOGIN || !user.telegramId) return json(res, 403, { error: 'Telegram notifications are unavailable' });
      const body = await readBody(req);
      if (readSession(req) !== user || !stateIdentityMatches(req, res, user)) return;
      if (!validNotificationPreferences(body)) return json(res, 400, { error: 'invalid notification preferences' });
      const previous = user.telegramNotifications;
      const next = {
        ...(previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {}),
        workoutUpdates: body.workoutUpdates,
        weeklySummary: body.weeklySummary,
        timezone: body.timezone,
      };
      user.telegramNotifications = next;
      try { saveDb(); }
      catch (error) { user.telegramNotifications = previous; throw error; }
      json(res, 200, { preferences: publicNotificationPreferences(user) });
    },

    // The signed Telegram identity is a way into its own profile. Never link by a display
    // name, e-mail, client uid, existing browser session, or unverified initDataUnsafe.
    // This route intentionally keeps the normal same-origin CSRF policy.
    'POST /api/telegram/login': async (req, res) => {
      if (!TELEGRAM_LOGIN) return json(res, 403, { error: 'Telegram sign-in is unavailable', code: 'telegram-unavailable' });
      const body = await readBody(req);
      let identity, fresh = true;
      try {
        identity = await validateTelegramInitData(body.initData, TELEGRAM_BOT_TOKEN);
      } catch (error) {
        if (!(error instanceof TelegramAuthError)) throw error;
        fresh = false;
        identity = error.code === 'AUTH_EXPIRED' ? await stillSignedIn(req, body.initData) : null;
        if (!identity) {
          strikeAddress(req, 'telegram');
          auditFail(req, 'auth.telegram.fail', { ok: false, msg: error.code });
          return json(res, 401, { error: 'Telegram authentication failed', code: 'telegram-auth' });
        }
      }
      const telegramId = String(identity.user.id);
      const telegramProfile = { telegramUsername: identity.user.username || '', telegramPhotoUrl: identity.user.photo_url || '',
        telegramLang: telegramLangCode(identity.user.language_code) };
      if (telegramAllowlist.ids.size && !telegramAllowlist.ids.has(telegramId)) {
        auditFail(req, 'auth.telegram.denied', { ok: false, msg: 'not-allowed' });
        return json(res, 403, { error: 'Telegram account is not allowed', code: 'telegram-forbidden' });
      }
      // No await from identity lookup through save: concurrent first logins cannot create
      // two records for the same Telegram identity. Ambiguous stored links fail closed.
      const matches = db.users.filter(user => user.telegramId != null && String(user.telegramId) === telegramId);
      if (matches.length > 1) return json(res, 403, { error: 'Telegram account is unavailable', code: 'telegram-forbidden' });
      let user = matches[0];
      if (user?.disabled) {
        audit(req, 'auth.telegram.denied', { ok: false, user, msg: 'account-disabled' });
        return json(res, 403, { error: 'this account has been disabled', code: 'disabled' });
      }
      if (!user) {
        // An explicit allowlist grants admission, not admin. An empty list must not bypass
        // INVITE_ONLY. Existing linked users can still sign in without making a new account.
        if (INVITE_ONLY && !telegramAllowlist.ids.has(telegramId)) {
          return json(res, 403, { error: 'Telegram sign-up requires an administrator allowlist', code: 'invite' });
        }
        const base = identity.user.first_name.normalize('NFKC')
          .replace(/[^\p{L}\p{N} ._-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Telegram';
        const taken = candidate => db.users.some(existing => nameKey(existing.name) === nameKey(candidate)
          || existing.email === nameKey(candidate));
        let name = base;
        if (taken(name)) name = `${base.slice(0, 16)} · ${telegramId}`;
        while (taken(name)) name = `${base.slice(0, 25)} · ${crypto.randomBytes(4).toString('hex')}`;
        user = { id: crypto.randomBytes(12).toString('base64url'), name,
          created: new Date().toISOString(), telegramId, ...telegramProfile };
        // Passkeys are separate records in db.creds; Telegram sign-up creates none.
        claimFirstAdmin(req, user);
        db.users.push(user);
        saveDb();
        audit(req, 'auth.telegram.register', { user });
      }
      // Refresh only this signed identity's metadata; names never grant/link accounts or roles.
      if (user.telegramUsername !== telegramProfile.telegramUsername || user.telegramPhotoUrl !== telegramProfile.telegramPhotoUrl
        || (telegramProfile.telegramLang && user.telegramLang !== telegramProfile.telegramLang)) {
        // A missing language_code keeps the last known one instead of erasing it.
        if (!telegramProfile.telegramLang) delete telegramProfile.telegramLang;
        const previous = { telegramUsername: user.telegramUsername, telegramPhotoUrl: user.telegramPhotoUrl, telegramLang: user.telegramLang };
        Object.assign(user, telegramProfile);
        try { saveDb(); } catch (error) { Object.assign(user, previous); throw error; }
      }
      if (!fresh) return json(res, 200, { user: publicUser(user) });
      audit(req, 'auth.telegram.ok', { user });
      json(res, 200, { user: publicUser(user) }, { 'Set-Cookie': sessionCookie(user) });
    },
  };
}
