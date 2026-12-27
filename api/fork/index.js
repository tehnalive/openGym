// The fork's half of the api: everything «Жимолость» adds to openGym's server, handed the helpers of server.js the way
// trainers/routes.js is. server.js itself carries only the short calls marked «Fork:»; what they are for is said here.
// The map of the whole fork is docs/telegram/FORK_PATCHES.md.
import { TELEGRAM_LOGIN, TELEGRAM_ONLY, TELEGRAM_ONLY_REFUSED } from './config.js';
import { connectCoach, coachNotice } from './coach/openrouter-free.js';
import { commits } from './commit.js';
import { telegramMessages } from './telegram-messages.js';
import { shareRoutes } from './share-routes.js';
import { trainerService } from './trainer-service.js';
import { trainerCabinetRoutes } from './trainer-routes.js';
import { telegramRoutes } from './telegram-routes.js';
import { telegramPhotoUrl } from './telegram-auth.mjs';
import { applyCoachMarks, isManaged } from './trainer-managed.js';
import { validDay } from './trainer.js';
import { removeTemplates } from './trainer-templates.js';
import { visitMessages } from './visit-messages.js';
import { visitRoutes } from './visit-routes.js';
import { passView, prune, settleDay } from './visits.js';

// A trainer's client without Telegram is a profile nobody can sign in to: a diary, not a login. server.js asks this
// where it resolves a session, counts the profiles and plans the Coach's reviews.
export { isManaged };

// The person's own document: a request for it says in a header whose diary the tab is showing (see refuse).
const OWN_DOCUMENT = new Set(['GET /api/data', 'GET /api/data/rev', 'PUT /api/data']);

// The fork's routes with an id in the path, as the template names of the route table. null: not one of them.
export function routeKey(req, path) {
  const share = /^\/api\/shares\/([^/]+)$/.exec(path);
  if (share) { req.shareId = share[1]; return req.method + ' /api/shares/{id}'; }
  // The id is an invitation, a link, a template or an offer; which one, the route knows.
  const as = (id, tail) => { req.trainerId = id; return req.method + ' /api/trainer/' + tail; };
  const end = req.method === 'DELETE' && /^\/api\/trainer\/(invites|links)\/([^/]+)$/.exec(path);
  if (end) return as(end[2], end[1] + '/{id}');
  const link = /^\/api\/trainer\/links\/([^/]+)\/(schedule|dates|pause|archive|restore|visits|pass|reminders)$/.exec(path);
  if (link) return as(link[1], 'links/{id}/' + link[2]);
  const client = /^\/api\/trainer\/clients\/([^/]+)\/(data|doc|doc\/rev)$/.exec(path);
  if (client) return as(client[1], 'clients/{id}/' + client[2]);
  const managed = /^\/api\/trainer\/managed\/([^/]+)(?:\/(ops|export|data|data\/rev|routines|routines\/copy))?$/.exec(path);
  if (managed) return as(managed[1], 'managed/{id}' + (managed[2] ? '/' + managed[2] : ''));
  const from = /^\/api\/trainer\/templates\/from-client\/([^/]+)$/.exec(path);
  if (from) return as(from[1], 'templates/from-client/{id}');
  const template = /^\/api\/trainer\/templates\/([^/]+)(\/assign)?$/.exec(path);
  if (template) return as(template[1], 'templates/{id}' + (template[2] || ''));
  const offer = /^\/api\/trainer\/offers\/([^/]+)(\/accept|\/decline)?$/.exec(path);
  if (offer) return as(offer[1], 'offers/{id}' + (offer[2] || ''));
  return null;
}

export function createFork(d) {
  const { db, json, readSession } = d;
  db.shares = db.shares || [];                     // shared training plans (shares.js)
  db.trainerInvites = db.trainerInvites || [];     // trainer invitations, by token hash (trainer.js)
  db.trainerLinks = db.trainerLinks || [];         // trainer-client links and what the client opened (trainer.js)
  connectCoach();

  // Tabs share a cookie jar. A tab that captured profile A must not read/write profile B after another tab signs in.
  // Legacy clients without this opt-in header keep working.
  function stateIdentityMatches(req, res, user) {
    const expected = req.headers['x-opengym-user'];
    if (expected !== undefined && expected !== user.id) {
      json(res, 409, { error: 'Account changed', code: 'account-changed' });
      return false;
    }
    return true;
  }
  // Asked before every handler; true means it was answered here. Another way in on a Telegram-only instance, or a tab
  // that asks for the document of somebody else than the one signed in.
  function refuse(req, res, key) {
    if (TELEGRAM_ONLY && TELEGRAM_ONLY_REFUSED.has(key)) {
      json(res, 403, { error: 'sign-in is only through Telegram', code: 'telegram-only' });
      return true;
    }
    const user = OWN_DOCUMENT.has(key) ? readSession(req) : null;
    return !!user && !stateIdentityMatches(req, res, user);
  }

  const messages = telegramMessages(d);
  const parts = { ...d, ...commits(d), ...messages, stateIdentityMatches };
  const service = trainerService(parts);
  const visits = visitMessages(parts);
  if (TELEGRAM_LOGIN) setInterval(visits.tick, Math.max(1000, +(process.env.TELEGRAM_WEEKLY_TICK_MS || 60000) || 60000)).unref();

  // A diary was written: the days that gained or lost their workouts are settled on the client's pass (visits.js). The
  // diary is written often, so nothing is done without an active link with a pass. On an earlier day a client's own diary
  // can only spend a lesson, never give one back: that is the trainer's. Today's workout is still a slip to take back.
  function settleVisits(uid, cur, state) {
    const links = db.trainerLinks.filter(l => l.clientUid === uid && l.status === 'active' && l.pass);
    if (!links.length) return;
    const daysOf = doc => new Set((Array.isArray(doc?.workouts) ? doc.workouts : []).map(w => w?.d).filter(validDay));
    const before = daysOf(cur), after = daysOf(state);
    const changed = [...before].filter(x => !after.has(x)).concat([...after].filter(x => !before.has(x)));
    for (const link of links) {
      const was = JSON.stringify(link), view = passView(link), today = service.trainerToday(db.users.find(u => u.id === link.coachUid) || {});
      let settled = false;
      for (const day of changed) if (link.managed || day >= today || (after.has(day) && link.visits?.[day] !== 'auto')) settled = settleDay(link, day, after.has(day)) || settled;
      if (!settled) continue;
      prune(link, today);
      try { d.saveDb(); } catch (error) {
        for (const k of Object.keys(link)) delete link[k];
        Object.assign(link, JSON.parse(was));
        throw error;
      }
      visits.tellRunOut(link, view);
    }
  }

  return {
    routes: { ...shareRoutes(parts), ...trainerCabinetRoutes({ ...parts, service }), ...telegramRoutes(parts), ...visitRoutes({ ...parts, service, visits }) },
    routeKey, refuse,
    // The Telegram sign-in takes from the same budgets as the password ones (THROTTLED in server.js).
    throttled: { 'POST /api/telegram/login': 'telegram' },
    // What GET /api/config, the signed-in user and the admin's list say more.
    config: () => ({ ...(TELEGRAM_LOGIN ? { telegram_login: true } : {}), ...coachNotice() }),
    publicUser: u => ({
      ...(u.telegramId && telegramPhotoUrl(u.telegramPhotoUrl) ? { avatarUrl: telegramPhotoUrl(u.telegramPhotoUrl) } : {}),
      // So the app can show the trainer's cabinet where the exercise tab is (frontend components/TabBar.jsx).
      ...(u.trainer && u.trainer.enabled === true ? { trainer: true } : {}),
    }),
    adminUser: u => (isManaged(u) ? { managed: true, managedBy: u.managedBy } : {}),
    // Before a document is stored. «Written by the trainer» is the server's mark on a workout, never the writer's
    // (trainer-managed.js applyCoachMarks): set for the trainer's writes, kept as stored for everyone, not addable by a
    // person's own PUT. True when the writer did not send a mark (or sent it wrongly): a document it has not read, so
    // the write goes in one revision further, as for a merge.
    settleMarks(cur, state, { coachUid, stamped, ops }) {
      const report = {};
      applyCoachMarks(cur, state, { coachUid, stamped, report });
      return !ops && !!report.changed;
    },
    // After it is stored: the report of a finished workout to the chat, and the lessons of a pass.
    onStateWrite(uid, cur, state) {
      try { const owner = db.users.find(u => u.id === uid); if (owner) messages.maybeNotifyNewWorkout(owner, cur, state); }
      catch { console.error('telegram workout notification was skipped'); }
      try { settleVisits(uid, cur, state); }
      catch { console.error('trainer visits were not settled'); }
    },
    // With an account go the diaries a trainer keeps for clients without Telegram (nobody else could reach them), the
    // shared plans, the invitations and links of either side, and the trainer's templates.
    removeAccount(u, removeAccount) {
      for (const m of db.users.filter(x => x.managedBy === u.id)) removeAccount(m);
      db.shares = db.shares.filter(x => x.userId !== u.id);
      db.trainerInvites = db.trainerInvites.filter(x => x.coachUid !== u.id && x.usedBy !== u.id);
      db.trainerLinks = db.trainerLinks.filter(x => x.coachUid !== u.id && x.clientUid !== u.id);
      removeTemplates(d.DATA, u.id);
    },
  };
}
