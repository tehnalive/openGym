// Guards for the Telegram fork's API patches (docs/telegram/FORK_PATCHES.md). They read the source
// files: the routes, their openapi entries and the audit labels must survive an upstream merge.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const read = rel => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const server = read('../server.js');
const openapi = read('../fork/openapi.yaml');
// The fork's own half (api/fork). `ends` is how a route of a table written inside a function ends.
const config = read('../fork/config.js');
const index = read('../fork/index.js');
const service = read('../fork/trainer-service.js');
const cabinet = read('../fork/trainer-routes.js');
const telegram = read('../fork/telegram-routes.js');
const shares = read('../fork/share-routes.js');
const ends = '\n    },\n';
const routeOf = (src, key) => { const at = src.indexOf(key); assert.ok(at > 0, key); return src.slice(at, src.indexOf(ends, at)); };
const fnOf = (src, name) => { const at = src.indexOf('function ' + name + '('); assert.ok(at > 0, name); return src.slice(at, src.indexOf('\n  }\n', at)); };

for (const route of ['POST /api/telegram/login', 'GET /api/telegram/notifications', 'PUT /api/telegram/notifications']) {
  test(`route ${route} exists and is documented`, () => {
    assert.ok(telegram.includes(`'${route}'`), `${route} missing from fork/telegram-routes.js`);
    const [method, path] = route.split(' ');
    const block = openapi.split(/\n(?=  \/)/).find(b => b.startsWith(`  ${path}:`)) || '';
    assert.ok(block.includes(`    ${method.toLowerCase()}:`), `${route} missing from fork/openapi.yaml`);
  });
}

test('server.js hands every request to the fork before a handler runs', () => {
  assert.match(server, /^import \{ createFork, isManaged \} from '\.\/fork\/index\.js';/m);
  assert.ok(server.indexOf("from './fork/index.js'") < server.indexOf("from 'node:http'"), 'fork/config.js settles the environment, so it is the first import');
  assert.match(server, /^  \.\.\.fork\.routes,$/m);
  assert.match(server, /^Object\.assign\(THROTTLED, fork\.throttled\);$/m);
  const at = server.indexOf('const server = http.createServer(');
  const dispatch = server.slice(at, server.indexOf('\n});\n', at));
  const order = ['fork.routeKey(req, url.pathname)', 'const handler = routes[key]', 'fork.refuse(req, res, key)) return;', 'await handler(req, res)'].map(x => dispatch.indexOf(x));
  assert.ok(order.every((x, i) => x > 0 && (!i || x > order[i - 1])), 'order of the calls: ' + order.join(', '));
});

test('no route of the fork is also a route of openGym', () => {
  const keys = src => [...src.matchAll(/^\s*'((?:GET|POST|PUT|PATCH|DELETE) \/api\/[^']+)':/gm)].map(m => m[1]);
  const mine = [telegram, shares, cabinet].flatMap(keys);
  assert.ok(mine.length >= 40, 'the fork routes were not found');
  assert.equal(new Set(mine).size, mine.length, 'a fork route is named twice');
  const dir = fileURLToPath(new URL('../', import.meta.url));
  const theirs = fs.readdirSync(dir, { recursive: true }).map(f => String(f).replace(/\\/g, '/'))
    .filter(f => f.endsWith('.js') && !/^(node_modules|test|fork)\//.test(f)).flatMap(f => keys(read('../' + f)));
  assert.ok(theirs.length > 100, 'the routes of openGym were not found');
  assert.deepEqual(mine.filter(k => theirs.includes(k)), []);
});

test('PUT /api/data still accepts a document by the rules fork/commit.js copies for the trainer', () => {
  const at = server.indexOf("'PUT /api/data'");
  const code = server.slice(at, server.indexOf('\n  },\n', at)).replace(/^\s*\/\/.*$/gm, '').replace(/\s+/g, ' ').trim();
  assert.equal(createHash('sha256').update(code).digest('hex').slice(0, 16), 'f7b2c20b6238861f',
    'openGym changed how PUT /api/data accepts a document. Compare the route with api/fork/commit.js, carry the change over, then put the new value here');
});

test('audit events auth.telegram.* are written by the login route', () => {
  for (const ev of ['auth.telegram.ok', 'auth.telegram.fail', 'auth.telegram.register', 'auth.telegram.denied']) {
    assert.ok(telegram.includes(`'${ev}'`), `${ev} missing from fork/telegram-routes.js`);
  }
});

test('TELEGRAM_ONLY refuses the passkey, password and pairing routes before dispatch', () => {
  assert.match(fnOf(index, 'refuse'), /TELEGRAM_ONLY && TELEGRAM_ONLY_REFUSED\.has\(key\)/);
  for (const r of ['POST /api/login/verify', 'POST /api/register/verify', 'POST /api/login/password', 'POST /api/pair/redeem']) {
    assert.ok(config.includes(`'${r}'`), `${r} not in the refused list`);
  }
});

test('TELEGRAM_ONLY keeps the sign-ins and doors of 1.4.5 to 1.4.7 shut', () => {
  const refused = config.slice(config.indexOf('const TELEGRAM_ONLY_REFUSED'), config.indexOf(']);', config.indexOf('const TELEGRAM_ONLY_REFUSED')));
  // Every single sign-on route the server has, so one that a later release adds is noticed too (the config is only read).
  // Unlinking an identity lets nobody in, so that one may stay.
  const oidc = [...read('../oidc/routes.js').matchAll(/^\s*'((?:GET|POST|PUT|DELETE) \/api\/oidc\/[^']+)':/gm)].map(m => m[1])
    .filter(r => r !== 'POST /api/oidc/unlink');
  assert.ok(oidc.length >= 4, 'the single sign-on routes were not found: ' + oidc.join(', '));
  for (const r of oidc) assert.ok(refused.includes(`'${r}'`), `${r} is not refused`);
  // Scoped tokens, and upstream's own trainers module (it lives under /api/trainer too: this fork's trainer mode is the one
  // in use), whatever the .env says. server-telegram-only.test.js starts a server with both on and asks for them.
  assert.match(config, /if \(TELEGRAM_ONLY\) \{ process\.env\.API_TOKENS = 'off'; process\.env\.TRAINERS = ''; \}/);
});

test('state reads and writes check the Telegram identity header, and a write can notify the chat', () => {
  // Every request for the person's own document is checked before its handler runs.
  assert.match(index, /const OWN_DOCUMENT = new Set\(\['GET \/api\/data', 'GET \/api\/data\/rev', 'PUT \/api\/data'\]\);/);
  const refuse = fnOf(index, 'refuse');
  assert.match(refuse, /const user = OWN_DOCUMENT\.has\(key\) \? readSession\(req\) : null;/);
  assert.match(refuse, /return !!user && !stateIdentityMatches\(req, res, user\);/);
  assert.match(fnOf(index, 'stateIdentityMatches'), /expected !== undefined && expected !== user\.id/);
  // One writer of a state file (upstream's commitState, since 1.4.5), and the chat message is asked for in it.
  const writer = server.slice(server.indexOf('function commitState('), server.indexOf('\n}\n', server.indexOf('function commitState(')));
  assert.match(writer, /atomicWrite\(stateFile\(uid\), text\)/);
  assert.ok(writer.indexOf('atomicWrite(stateFile(uid), text)') < writer.indexOf('fork.onStateWrite(uid, cur, state)'));
  assert.match(index, /onStateWrite\(uid, cur, state\) \{[^}]*maybeNotifyNewWorkout\(owner, cur, state\)/);
  // The workout marks are settled before anything is stamped or stored, and a mark the writer did not know is a merge.
  assert.ok(writer.indexOf('fork.settleMarks(cur, state,') > 0 && writer.indexOf('fork.settleMarks(cur, state,') < writer.indexOf('stampPut('));
  assert.match(writer, /if \(report\.changed \|\| marked\) state\._rev = curRev \+ 2;/);
  assert.match(index, /applyCoachMarks\(cur, state, \{ coachUid, stamped, report \}\);\s*return !ops && !!report\.changed;/);
});

for (const route of ['GET /api/trainer/me', 'PUT /api/trainer/me', 'POST /api/trainer/invites', 'GET /api/trainer/invites', 'DELETE /api/trainer/invites/{id}',
  'GET /api/trainer/invites/preview', 'POST /api/trainer/invites/accept', 'GET /api/trainer/clients', 'GET /api/trainer/clients/{id}/data', 'DELETE /api/trainer/links/{id}',
  'POST /api/trainer/managed', 'GET /api/trainer/managed/{id}', 'DELETE /api/trainer/managed/{id}', 'POST /api/trainer/managed/{id}/ops',
  'GET /api/trainer/managed/{id}/export',
  'GET /api/trainer/managed/{id}/data', 'PUT /api/trainer/managed/{id}/data', 'GET /api/trainer/managed/{id}/data/rev',
  'GET /api/trainer/clients/{id}/doc', 'GET /api/trainer/clients/{id}/doc/rev',
  'PUT /api/trainer/links/{id}/pause', 'DELETE /api/trainer/links/{id}/pause', 'POST /api/trainer/links/{id}/archive', 'POST /api/trainer/links/{id}/restore',
  'GET /api/trainer/templates', 'POST /api/trainer/templates', 'POST /api/trainer/templates/from-client/{id}', 'GET /api/trainer/templates/{id}',
  'PUT /api/trainer/templates/{id}', 'DELETE /api/trainer/templates/{id}', 'POST /api/trainer/templates/{id}/assign',
  'GET /api/trainer/managed/{id}/routines', 'POST /api/trainer/managed/{id}/routines/copy', 'GET /api/trainer/offers/{id}', 'POST /api/trainer/offers/{id}/accept', 'POST /api/trainer/offers/{id}/decline']) {
  test(`trainer route ${route} exists and is documented`, () => {
    assert.ok(cabinet.includes(`'${route}'`), `${route} missing from fork/trainer-routes.js`);
    const [method, path] = route.split(' ');
    const block = openapi.split(/\n(?=  \/)/).find(b => b.startsWith(`  ${path}:`)) || '';
    assert.ok(block.includes(`    ${method.toLowerCase()}:`), `${route} missing from fork/openapi.yaml`);
  });
}

test('trainer mode is read only: no trainer route writes a client document', () => {
  const start = cabinet.indexOf("'GET /api/trainer/me'");
  const end = cabinet.length;
  assert.ok(start > 0 && end > start);
  // The managed-client routes (the trainer's own diaries for people without Telegram) are the one place a trainer writes;
  // they are checked by the next test. Everything else must not touch a state file.
  const mStart = cabinet.indexOf("'POST /api/trainer/managed'");
  const mEnd = cabinet.indexOf("'DELETE /api/trainer/links/{id}'");
  assert.ok(mStart > start && mEnd > mStart);
  const code = cabinet.slice(start, mStart) + cabinet.slice(mEnd, end);
  assert.ok(!/stateFile|atomicWrite|writeState|stateCache|commitState|commitBody/.test(code), 'a trainer route touches a state file');
  // The client routes are reads only (the list, the trimmed data, and the same as the app's document); nothing else, and no PUT,
  // addresses /api/trainer/clients: a Telegram client's document cannot be written by a trainer.
  const clientKeys = [...code.matchAll(/^\s*'(GET|POST|PUT|DELETE) (\/api\/trainer\/clients[^']*)':/gm)].map(m => `${m[1]} ${m[2]}`);
  assert.deepEqual(clientKeys.sort(), ['GET /api/trainer/clients', 'GET /api/trainer/clients/{id}/data', 'GET /api/trainer/clients/{id}/doc', 'GET /api/trainer/clients/{id}/doc/rev']);
});

test('the only client document a trainer writes is a managed one, through commitBody, after managedTarget', () => {
  const start = cabinet.indexOf("'POST /api/trainer/managed'");
  const end = cabinet.indexOf("'DELETE /api/trainer/links/{id}'");
  const code = cabinet.slice(start, end);
  // commitBody checks the revision and then calls commitState; a route that called commitState itself would skip the check.
  assert.ok(!/atomicWrite|writeState|stateCache|commitState/.test(code), 'managed routes write by hand');
  const writes = [...code.matchAll(/commitBody\(([^,]+),/g)];
  assert.equal(writes.length, 3, 'the managed routes that write: create, ops, data');
  for (const m of writes) assert.ok(/^(t\.client|client)$/.test(m[1].trim()), 'commitBody on ' + m[1]);
  // Every managed route except the one that creates the profile first resolves the owner's own managed link.
  // The diary routes open an ACTIVE client only: managedTarget(req, res, user) with no list of statuses. Only the export and
  // the delete may name statuses (an archived client's diary can still be saved and erased), and exactly these two.
  const routeBody = key => {
    const at = code.indexOf(key);
    assert.ok(at >= 0, key);
    const next = code.indexOf('\n    \'', at + key.length);
    return code.slice(at, next > 0 ? next : undefined);
  };
  for (const key of ["'GET /api/trainer/managed/{id}'", "'POST /api/trainer/managed/{id}/ops'", "'GET /api/trainer/managed/{id}/data'", "'PUT /api/trainer/managed/{id}/data'", "'GET /api/trainer/managed/{id}/data/rev'"]) {
    assert.ok(/managedTarget\(req, res, user\)/.test(routeBody(key)), key + ' must call managedTarget(req, res, user) with no statuses');
  }
  for (const key of ["'GET /api/trainer/managed/{id}/export'", "'DELETE /api/trainer/managed/{id}'"]) {
    assert.ok(/managedTarget\(req, res, user, \['active', 'archived'\]\)/.test(routeBody(key)), key + ' may open an archived client, and only with exactly [active, archived]');
  }
  assert.equal([...code.matchAll(/managedTarget\(req, res, user, /g)].length, 2, 'only the export and the delete name statuses');
  // A managed profile has no session, no sign-in, no reminders.
  assert.match(server, /if \(isManaged\(user\)\) return null;/);
});

test('pause and archive routes change the link only: no state file, and only the trainer\'s own link', () => {
  // Pause, resume and archive open an ACTIVE link; restore an ARCHIVED one: not the other way round, and not either.
  const wants = { "'PUT /api/trainer/links/{id}/pause'": 'active', "'DELETE /api/trainer/links/{id}/pause'": 'active', "'POST /api/trainer/links/{id}/archive'": 'active', "'POST /api/trainer/links/{id}/restore'": 'archived' };
  for (const [key, status] of Object.entries(wants)) {
    const body = routeOf(cabinet, key);
    assert.ok(!/stateFile|atomicWrite|writeState|stateCache|commitState|commitBody|readStateStrict/.test(body), key + ' touches a state file');
    assert.ok(/l\.coachUid === user\.id/.test(body), key + ' does not pin the link to its trainer');
    assert.ok(body.includes(`l.status === '${status}'`), key + ` must find the link with status '${status}'`);
    assert.ok(!body.includes(`l.status === '${status === 'active' ? 'archived' : 'active'}'`), key + ' names the other status in its lookup');
    assert.ok(body.includes('TRAINER_WRITES.take(user.id)'), key + ' has no write limit');
  }
  // The client's data (and the trimmed document) is read for an ACTIVE link only.
  const dataBody = routeOf(cabinet, "'GET /api/trainer/clients/{id}/data'");
  assert.match(dataBody, /l\.status === 'active'/);
  assert.ok(!/archived/.test(dataBody), 'an archived client\'s data must not open');
  // The access to a Telegram client stays active-only: an archived link reads as not there.
  const target = fnOf(service, 'telegramClientTarget');
  assert.match(target, /l\.status === 'active'/);
  assert.ok(!/archived/.test(target), 'an archived link must not open a client');
});

test('templates and offers (section 17): a client document is written only for a managed client, through commitBody after managedClientOf; offers never write one', () => {
  const fn = fnOf(service, 'deliverToLink');
  assert.ok(fn.length > 100);
  assert.match(fn, /managedClientOf\(user, linkId\)/);
  const calls = [...fn.matchAll(/commit(?:Body|State)\(([^,]+),/g)];
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].trim(), 't.client');
  assert.ok(fn.indexOf('managedClientOf(') < fn.indexOf('commitBody('), 'the managed client is resolved before the write');
  // The write sits inside the managed branch; what follows it (a Telegram client) puts an offer on the link and touches no document.
  const managedBranch = fn.indexOf('if (link.managed)');
  const telegramPart = fn.slice(fn.indexOf('buildOffer('));
  assert.ok(managedBranch > 0 && managedBranch < fn.indexOf('commitBody('));
  assert.ok(!/stateFile|atomicWrite|writeState|stateCache|commitState|commitBody|readStateStrict/.test(telegramPart), 'a Telegram clients document is not touched');
  assert.match(telegramPart, /link\.offers = /);
  // The accept and decline routes only take an offer off the link.
  const oStart = cabinet.indexOf("'GET /api/trainer/offers/{id}'");
  const oEnd = cabinet.indexOf("'GET /api/trainer/clients'");
  assert.ok(oStart > 0 && oEnd > oStart);
  assert.ok(!/stateFile|atomicWrite|writeState|stateCache|commitState|commitBody|readStateStrict/.test(cabinet.slice(oStart, oEnd)), 'an offer route touches a state file');
  // The routes that read a client's routines resolve a managed client first (a Telegram client's routines are never read).
  const rStart = cabinet.indexOf("'POST /api/trainer/templates/from-client/{id}'");
  assert.ok(/managedClientOf\(user, req\.trainerId\)/.test(cabinet.slice(rStart, rStart + 400)), 'from-client does not resolve a managed client');
  const lStart = cabinet.indexOf("'GET /api/trainer/managed/{id}/routines'");
  assert.ok(/managedTarget\(req, res, user\)/.test(cabinet.slice(lStart, lStart + 500)), 'the routine list does not call managedTarget');
  const cStart = cabinet.indexOf("'POST /api/trainer/managed/{id}/routines/copy'");
  assert.ok(/managedTarget\(req, res, user\)/.test(cabinet.slice(cStart, cStart + 500)), 'copy does not call managedTarget');
  // Nothing that is not a trainer's route writes a template file by hand.
  assert.ok(!/atomicWrite\([^)]*trainer-templates/.test(server + service + cabinet));
  // Pause and archive (section 14) stitched in: only active links take a template, a copy or an offer. managedClientOf is given
  // statuses nowhere but inside managedTarget (the export and the delete), the offers are taken from the ACTIVE link of the
  // client, and archiving withdraws them.
  const clientOfCalls = [...(service + cabinet).matchAll(/managedClientOf\(([^)]*)\)/g)].map(m => m[1]).filter(a => !a.startsWith('user, id'));
  assert.ok(clientOfCalls.length >= 3);
  for (const a of clientOfCalls) assert.ok(a === 'user, req.trainerId, statuses' || a.split(',').length === 2, 'managedClientOf with statuses: ' + a);
  assert.match(fnOf(service, 'takeOffer'), /clientLink\(db, user\.id\)/);
  assert.match(read('../fork/trainer.js').split('export function archiveLink')[1].split('\n}')[0], /delete link\.offers/);
});

test('plan compliance is computed in one place, and only for a link with the history opened', () => {
  const calls = [...(service + cabinet).matchAll(/complianceOf\(/g)].length;
  assert.equal(calls, 1, 'complianceOf is called from one place');
  const body = fnOf(service, 'trainerCompliance');
  assert.ok(body.includes('complianceOf('), 'and that place is trainerCompliance');
  assert.match(body, /!link\.grants \|\| !link\.grants\.history/);
  // Every route that sends it goes through trainerCompliance.
  assert.ok([...cabinet.matchAll(/trainerCompliance\(user, /g)].length >= 5);
});

test('managedLinkFor opens an active link unless told otherwise', async () => {
  const src = read('../fork/trainer-managed.js');
  assert.match(src, /export function managedLinkFor\(db, coachUid, id, statuses = \['active'\]\)/);
  const { managedLinkFor } = await import('../fork/trainer-managed.js');
  const db = { trainerLinks: [{ id: 'a', managed: true, status: 'archived', coachUid: 'c' }, { id: 'b', managed: true, status: 'active', coachUid: 'c' }] };
  assert.equal(managedLinkFor(db, 'c', 'a'), null, 'an archived diary does not open by default');
  assert.equal(managedLinkFor(db, 'c', 'b').id, 'b');
  assert.equal(managedLinkFor(db, 'c', 'a', ['active', 'archived']).id, 'a');
});
