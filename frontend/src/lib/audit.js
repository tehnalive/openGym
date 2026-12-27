// Rendering for the admin activity log (GET /api/admin/audit).
//
// The server stores reason codes, not sentences — `{ ev: 'auth.login.fail', msg: 'unknown-credential' }`
// rather than "someone tried a passkey we don't know". Turning those into English
// belongs here and not in Admin.jsx: it is the only part of the feature that can be wrong in a way
// a person sees, and as a plain module it is testable without mounting the dashboard.
//
// English source labels stay local to the operator surface and are translated by adminT.
import { dateLocale } from './i18n-core.ts'
import { adminT } from './admin-i18n.js'

// The first segment of an event name is also the filter chip it belongs to.
export const auditCat = ev => String(ev || '').split('.')[0]

const LABELS = {
  'auth.login.ok': 'Signed in',
  'auth.login.fail': 'Sign-in failed',
  'auth.register.ok': 'Created a profile',
  'auth.register.fail': 'Profile creation failed',
  'auth.register.denied': 'Signup refused',
  'auth.telegram.ok': 'Signed in with Telegram',
  'auth.telegram.fail': 'Telegram sign-in failed',
  'auth.telegram.register': 'Created a profile with Telegram',
  'auth.telegram.denied': 'Telegram sign-in refused',
  'auth.logout': 'Signed out',
  'auth.logout.all': 'Signed out everywhere',
  // Settings → "Delete my account": the profile removed itself and everything of theirs.
  'auth.account.delete': 'Deleted their own account',
  // Device pairing (Settings → "Pair the mobile app"): the code is minted in a signed-in browser
  // tab and redeemed by the app, so "ok" is the phone coming online, not a sign-in.
  'auth.pair.create': 'Created a pairing code',
  'auth.pair.ok': 'Paired a phone',
  'auth.pair.fail': 'Pairing failed',
  // Sign-in with the identity provider (OIDC). `msg` on a failure is the check that refused it
  // (state, nonce, expired, audience, issuer, signature, group, link-needed, ...).
  'auth.oidc.ok': 'Signed in with the identity provider',
  'auth.oidc.create': 'Created a profile through the identity provider',
  'auth.oidc.app': 'Signed the phone app in through the identity provider',
  'auth.oidc.link': 'Linked the identity provider',
  'auth.oidc.unlink': 'Unlinked the identity provider',
  'auth.oidc.reauth': 'Confirmed it is them at the identity provider',
  'auth.oidc.fail': 'Identity provider sign-in failed',
  'auth.oidc.denied': 'Identity provider sign-in refused',
  'admin.oidc.check': 'Checked the identity provider',
  'auth.watch.pair': 'Created a watch pairing code',
  'auth.watch.ok': 'Paired a Zepp OS watch',
  'auth.watch.fail': 'Watch pairing failed',
  'auth.watch.unlink': 'Unpaired a watch',
  // Scoped tokens (Settings → API tokens). `msg` is the token's name, never the token; on a write,
  // also the categories it changed. A refused token is throttled like other anonymous failures.
  'auth.token.create': 'Made an API token',
  'auth.token.revoke': 'Revoked an API token',
  'auth.token.fail': 'An API token was refused',
  'token.write': 'An API token changed the profile',
  'token.denied': 'An API token tried a change outside its scopes',
  // Password sign-in (#118), where the instance offers it.
  'auth.password.ok': 'Signed in with a password',
  'auth.password.fail': 'Password sign-in failed',
  'auth.password.locked': 'Password sign-in paused after repeated failures',
  'auth.password.set': 'Set a password',
  'auth.password.change': 'Changed their password',
  'auth.password.remove': 'Removed their password',
  'auth.password.reset': 'Used a reset code',
  // The e-mail a profile may sign in with instead of its name. `msg` is the proof it was set with
  // and the address masked to two characters ("password · a…@e…") — never the address itself.
  'auth.email.set': 'Added a sign-in e-mail',
  'auth.email.change': 'Changed their sign-in e-mail',
  'auth.email.remove': 'Removed their sign-in e-mail',
  'auth.email.fail': 'Changing the sign-in e-mail failed',
  // More than one passkey, and one-time codes for another device (#95). `msg` on an addition or a
  // code is the proof it was made with (passkey, password); on a removal or a redemption, the
  // passkey's name.
  'auth.passkey.add': 'Added a passkey',
  'auth.passkey.fail': 'Adding a passkey failed',
  'auth.passkey.remove': 'Removed a passkey',
  'auth.link.create': 'Made a one-time code for another device',
  'auth.link.ok': 'Added a device with a one-time code',
  'auth.link.fail': 'Adding a device with a code failed',
  // Recovery codes (#584): made by an admin or by the server's own command, used on a new device.
  'auth.recovery.ok': 'Got back in with a recovery code',
  'admin.recovery.create': 'Made a recovery code',
  'server.recovery.create': 'A recovery code was made on the server',
  // The owner's proof (current password or a passkey) for one of the changes below was refused.
  'auth.proof.fail': 'Confirming a change failed',
  // The password throttle paused an address; `msg` says for what (password, signup).
  'auth.throttled': 'Too many failed attempts from one address',
  'admin.user.disable': 'Disabled an account',
  'admin.user.enable': 'Re-enabled an account',
  'admin.user.delete': 'Deleted an account',
  'admin.password.reset': 'Issued a password reset code',
  'admin.role.grant': 'Made someone an admin',
  'admin.role.revoke': 'Removed someone as admin',
  'admin.owner.transfer': 'Handed the owner role on',
  'admin.invite.create': 'Created an invite code',
  // ADMIN_DATA_VIEW (1.4.5): an admin opened someone's workouts and weigh-ins, or the list with last-workout dates.
  'admin.data-view': 'Looked at training data',
  // Trainers and studios (docs/TRAINERS.md).
  'admin.gym.create': 'Created a gym',
  'admin.gym.update': 'Changed a gym',
  'admin.gym.staff.add': 'Gave someone a gym role',
  'admin.gym.staff.remove': 'Took a gym role away',
  'admin.trainer.add': 'Made someone a free trainer',
  'admin.trainer.remove': 'Took free trainer away',
  'trainer.code': 'Made a trainer invite code',
  'admin.invite.revoke': 'Revoked an invite code',
  'admin.audit.clear': 'Cleared the activity log',
  // FIRST_USER_ADMIN=1: the first profile on a fresh instance is made admin as it signs up.
  'admin.first-user': 'Became admin as the first profile',
  'admin.denied': 'Blocked from an admin action',
  // Photos and videos of custom exercises: "Reset everything" clearing a profile's files, and the
  // upload or clean-up throttle pausing a profile (`msg` says which).
  'media.sweep': 'Cleared unused photos and videos',
  'media.throttled': 'Too many photo or video requests',
  // Trainer mode (TG14): who may read whose history. `tname` is the other side; no values are logged.
  'trainer.enable': 'Turned on the trainer role',
  'trainer.disable': 'Turned off the trainer role',
  'trainer.invite.create': 'Made a client invitation',
  'trainer.invite.revoke': 'Revoked a client invitation',
  'trainer.invite.accept': 'Accepted a trainer and opened their data to them',
  'trainer.invite.fail': 'A trainer invitation was refused',
  'trainer.read': "Trainer opened a client's data",
  'trainer.link.revoke': 'Ended a trainer link',
  'trainer.schedule': 'Trainer set the days a client comes',
  'trainer.link.pause': 'Trainer paused a client',
  'trainer.link.resume': 'Trainer took a client off pause',
  'trainer.link.archive': 'Trainer archived a client',
  'trainer.link.restore': 'Trainer brought a client back from the archive',
  'trainer.link.fail': 'Bringing a client back from the archive was refused',
  'trainer.managed.create': 'Added a client without Telegram',
  'trainer.managed.write': "Trainer changed a managed client's diary",
  'trainer.managed.export': "Trainer exported a managed client's diary",
  'trainer.managed.delete': 'Deleted a managed client',
  'trainer.managed.fail': 'Adding a managed client was refused',
  'trainer.template.create': 'Trainer saved a template of routines',
  'trainer.template.update': 'Trainer changed a template',
  'trainer.template.delete': 'Trainer deleted a template',
  'trainer.template.assign': 'Trainer handed routines to a client',
  'trainer.offer.accept': 'Accepted a program from the trainer',
  'trainer.offer.decline': 'Declined a program from the trainer',
  'trainer.denied': "Trainer blocked from a client's data"
}
// An unknown event is shown raw rather than dropped or rendered as "undefined": a dashboard
// that is one version behind the server should still say *something* truthful.
export const auditLabel = ev => adminT(LABELS[ev] || String(ev || 'Unknown event'))

const REASONS = {
  'challenge-expired': 'the sign-in took too long and expired',
  // A scoped token or a calendar feed's address that is unknown, revoked or ended (api tokenAuth).
  'token-invalid': 'an unknown, revoked or ended token',
  'no-token': 'no token was sent',
  'unknown-credential': 'unknown passkey',
  'verify-error': 'the passkey could not be verified',
  'not-verified': 'the passkey was rejected',
  'user-missing': 'the passkey points at a profile that no longer exists',
  'account-disabled': 'the account is disabled',
  'credential-exists': 'that passkey already belongs to a profile',
  'not-allowed': 'this Telegram account is not on the allowlist',
  'invite-invalid': 'the invite code was used or revoked in the meantime',
  'invite-rejected': 'wrong or already-used invite code',
  'code-invalid': 'wrong or expired pairing code',
  'user-unavailable': 'the profile behind the code is disabled or gone',
  'bad-password': 'wrong password',
  'bad-current': 'wrong current password',
  'unknown-name': 'no profile with a password has that name',
  'unknown-email': 'no profile with a password has that e-mail',
  'email-taken': 'another profile already uses that e-mail',
  'step-up-failed': 'the passkey confirming the change was rejected',
  'reset-invalid': 'wrong or expired reset code',
  'link-invalid': 'wrong, used or expired device code',
  'passkey-limit': 'the profile already has as many passkeys as it can hold',
  // An `admin.denied` for a recovery code: only the owner makes one for an admin (#584).
  'recovery': 'a recovery code for an admin, which only the owner can make',
  // What an `auth.throttled` pause was for.
  'password': 'wrong passwords or reset codes',
  'signup': 'wrong invite codes on password signup',
  'link': 'wrong one-time device codes',
  'email': 'e-mail addresses already in use',
  // Why a `trainer.invite.fail` or `trainer.denied` was refused.
  'client-limit': 'the trainer already has the most clients allowed',
  'coach-full': 'the trainer has no free places',
  'invite-gone': 'wrong or revoked invitation',
  'invite-used': 'the invitation was already used',
  'invite-expired': 'the invitation expired',
  'self-invite': 'the trainer opened their own invitation',
  'has-trainer': 'the person already has a trainer',
  'no-link': 'no active link with that client',
  'no-managed-link': 'no managed client of the trainer with that id',
  // What a `trainer.managed.write` changed: the diary saved by the app opened in the client's name (the older operations name their kind).
  'document': 'the diary was saved from the app opened in the name of the client',
  // What a `trainer.template.create` or `trainer.template.assign` did (`assign` from a template, `copy` from another client).
  'from-client': 'the template was made from a client without Telegram',
  'assign:added': 'copied into the diary of a client without Telegram',
  'assign:offered': 'offered to a client who signed in with Telegram',
  'copy:added': 'routines of another client copied into the diary of a client without Telegram',
  'copy:offered': 'routines of another client offered to a client who signed in with Telegram',
  'oidc': 'wrong identity provider sign-ins',
  // Identity provider sign-in (OIDC): the check that refused it, or why it was not let in.
  'oidc-only': 'this server takes the identity provider only, and they are not an admin',
  'state': 'the sign-in came back unknown, used, late or in another browser',
  'nonce': 'the ID token was made for another sign-in (nonce)',
  'expired': 'the ID token had expired or was not valid yet',
  'audience': 'the ID token was issued for another client',
  'issuer': 'the ID token came from another issuer',
  'signature': 'the ID token signature did not verify',
  'alg': 'the ID token used a signing algorithm that is not allowed',
  'no-key': 'no usable provider key matched the ID token',
  'malformed': 'the ID token could not be read',
  'stale': 'the provider did not ask them to sign in again',
  'provider': 'the identity provider could not be reached or refused',
  'provider-down': 'the identity provider could not be reached',
  'app-redeem': 'the phone app came back with a wrong or expired code',
  'group': 'not in a group this server lets in',
  'link-needed': 'a profile already has that e-mail; it has to be linked from Settings',
  'invite': 'invite-only server, and no group setting lets them in',
  'disabled': 'the account is disabled',
  'taken': 'that provider account is linked to another profile',
  'wrong-account': 'a different provider account than the linked one',
  // What a `media.throttled` pause was for.
  'upload': 'photo and video uploads',
  'sweep': 'clearing unused photos and videos'
}
export const auditReason = msg => adminT(REASONS[msg] || (msg ? String(msg) : ''))

// What an `auth.proof.fail` was confirming (the server's `act`).
const ACTS = {
  'email': 'changing the sign-in e-mail',
  'email-remove': 'removing the sign-in e-mail',
  'password': 'setting or changing the password',
  'password-remove': 'removing the password',
  'passkey-add': 'adding a passkey',
  'passkey-remove': 'removing a passkey',
  'device-link': 'making a one-time code for another device',
  'pair': 'making a code to pair the phone app',
  'account-delete': 'deleting their account'
}
export const AUDIT_DYNAMIC_SOURCES = { labels: Object.values(LABELS), reasons: Object.values(REASONS), acts: Object.values(ACTS) }
export const auditAct = act => adminT(ACTS[act] || (act ? String(act) : ''))

// → { title, sub }. `sub` is the house "a · b · c" metadata line used by every list row.
export function auditLine(e) {
  if (!e) return { title: '', sub: '' }
  const parts = []
  if (e.name) parts.push(e.name)
  else if (e.uid) parts.push(e.uid)
  else if (!e.ok) parts.push(adminT('unknown caller'))
  if (e.tname) parts.push('→ ' + e.tname)
  if (e.act) parts.push(auditAct(e.act))
  // The reason codes and the invite codes share the msg field; only failures read as a reason.
  if (e.msg) parts.push(e.ok ? e.msg : auditReason(e.msg))
  if (e.ip) parts.push(e.ip)
  return { title: auditLabel(e.ev), sub: parts.join(' · ') }
}

// The activity log is the one place in the app that needs a clock, and fmtDate() renders none —
// it is used by every other view and is not worth changing for this.
export function fmtWhen(ts, now = Date.now()) {
  if (!ts) return ''
  const d = new Date(ts)
  const time = d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
  const n = new Date(now)
  const sameDay = d.toDateString() === n.toDateString()
  if (sameDay) return adminT('today ') + time
  if (now - ts < 6 * 86400000 && ts <= now) return d.toLocaleDateString(dateLocale(), { weekday: 'short' }) + ' ' + time
  return d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) + ' ' + time
}
