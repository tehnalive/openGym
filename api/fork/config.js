// What the Telegram Mini App instance reads from its environment. Loaded before server.js reads its own settings (it is
// the first import there), so what such an instance must never have on is switched off here, in one place.
//
// TELEGRAM_ONLY: a profile exists because Telegram signed for it, and every other way in or out of one (passkeys,
// passwords, device links, paired-phone tokens, an identity provider) answers 403 `telegram-only` before any handler
// runs. Off by default, so a plain openGym is unchanged. A new sign-in or credential route of upstream's belongs in the
// list below: api/test/fork-routes.test.js names the ones it finds.
export const TELEGRAM_ONLY = /^(1|true|yes|on)$/i.test(process.env.TELEGRAM_ONLY || '');
export const TELEGRAM_ONLY_REFUSED = new Set([
  'POST /api/register/options', 'POST /api/register/verify', 'POST /api/register/password',
  'POST /api/login/options', 'POST /api/login/verify', 'POST /api/login/password', 'POST /api/login/password-reset',
  'POST /api/device-link/options', 'POST /api/device-link/verify',
  'POST /api/pair/create', 'POST /api/pair/redeem',
  'POST /api/account/passkeys/options', 'POST /api/account/passkeys/verify', 'POST /api/account/device-link',
  'POST /api/account/password', 'POST /api/account/email',
  'GET /api/oidc/start', 'GET /api/oidc/callback', 'POST /api/oidc/link', 'POST /api/oidc/app/redeem'
]);
// Secret is read only from the server environment. A malformed allowlist disables this
// entrance entirely instead of silently turning a private instance into open registration.
export const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_TOKEN_VALID = TELEGRAM_BOT_TOKEN.length <= 256
  && TELEGRAM_BOT_TOKEN.trim() === TELEGRAM_BOT_TOKEN
  && /^[1-9][0-9]*:[A-Za-z0-9_-]{20,128}$/.test(TELEGRAM_BOT_TOKEN);
export const telegramAllowlist = (() => {
  const raw = process.env.TELEGRAM_ALLOWED_IDS;
  // Only an absent variable opts into public Telegram registration (when INVITE_ONLY=0).
  // A present-but-empty value is usually a deployment mistake: never interpret it as public.
  if (raw === undefined) return { valid: true, ids: new Set() };
  if (!raw.trim()) return { valid: false, ids: new Set() };
  if (raw.length > 16384) return { valid: false, ids: new Set() };
  const values = raw.split(',').map(value => value.trim());
  const valid = values.length <= 1000 && values.every(value =>
    /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(Number(value)));
  return { valid, ids: new Set(valid ? values : []) };
})();
// PNG report cards; TELEGRAM_CARDS=0 keeps the plain text messages.
export const TELEGRAM_CARDS = process.env.TELEGRAM_CARDS !== '0';
export const TELEGRAM_LOGIN = TELEGRAM_TOKEN_VALID && telegramAllowlist.valid;

// Never beside TELEGRAM_ONLY, whatever the .env says. API_TOKENS: scoped tokens, the calendar feed and the assistants'
// OAuth are ways in without Telegram. TRAINERS: upstream's trainers answer at the addresses of the fork's own trainer
// mode, with another consent screen; a second way for somebody else to read a diary would stand beside it unseen.
if (TELEGRAM_ONLY) { process.env.API_TOKENS = 'off'; process.env.TRAINERS = ''; }

// The bot whose Mini App a shared plan and a trainer's invitation open. An empty short name on purpose means the bot's
// main Mini App (t.me/<bot>?startapp=...).
export const SHARE_BOT = /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(process.env.TELEGRAM_BOT_USERNAME || '') ? process.env.TELEGRAM_BOT_USERNAME : 'Gym_statsbot';
// Empty on purpose means the bot's main Mini App (t.me/<bot>?startapp=...).
export const SHARE_APP = process.env.TELEGRAM_MINI_APP_SHORT_NAME === undefined ? 'zhim'
  : /^([A-Za-z][A-Za-z0-9_]{2,31})?$/.test(process.env.TELEGRAM_MINI_APP_SHORT_NAME) ? process.env.TELEGRAM_MINI_APP_SHORT_NAME : 'zhim';
