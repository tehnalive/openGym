/* What the fork's own server events are called on the admin dashboard: lib/audit.js adds these to its own at the end of
   the file. English, as openGym's own are; the dashboard shows them so in every language. */
export const FORK_LABELS = {
  'auth.telegram.ok': 'Signed in with Telegram',
  'auth.telegram.fail': 'Telegram sign-in failed',
  'auth.telegram.register': 'Created a profile with Telegram',
  'auth.telegram.denied': 'Telegram sign-in refused',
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
  'trainer.visit': 'Trainer marked whether a session was held',
  'trainer.pass': "Trainer changed a client's session pass",
  'trainer.reminders': 'Changed the reminders before a session',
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
  'trainer.denied': "Trainer blocked from a client's data",
}

export const FORK_REASONS = {
  'not-allowed': 'this Telegram account is not on the allowlist',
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
  // What a `trainer.managed.write` changed: the diary saved by the app opened in the client's name (the older
  // operations name their kind).
  document: 'the diary was saved from the app opened in the name of the client',
  // What a `trainer.template.create` or `trainer.template.assign` did (`assign` from a template, `copy` from
  // another client).
  'from-client': 'the template was made from a client without Telegram',
  'assign:added': 'copied into the diary of a client without Telegram',
  'assign:offered': 'offered to a client who signed in with Telegram',
  'copy:added': 'routines of another client copied into the diary of a client without Telegram',
  'copy:offered': 'routines of another client offered to a client who signed in with Telegram',
}
