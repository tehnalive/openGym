// /api/trainer/*: the trainer's cabinet (TG14, docs/telegram/TRAINER_MODE.md): the role, invitations and consent, the
// clients who signed in with Telegram (read only), the ones without Telegram (diaries the trainer keeps), templates and
// offers, the schedule, pause and archive. Helpers are in trainer-service.js, the pure rules in trainer.js and beside it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { SHARE_BOT, SHARE_APP } from './config.js';
import {
  checkSchedule, TRAINER_CLIENT_LIMIT, CONSENT_VERSION, INVITE_DAYS, INVITE_DEFAULT_DAYS, INVITE_MAX_OPEN, GRANT_KEYS, CLIENT_LIMIT_MESSAGE, ID_RE,
  newToken, newId, hashToken, inviteLink, displayName, isTrainer, activeLinks, archivedLinks, currentLink, clientLink, inviteState, pruneInvites, checkGrants,
  trimForTrainer, summaryOf, LABEL_MAX, checkPause, startPause, endPause, archiveLink, restoreLink, pauseOf, isPaused, ARCHIVE_LIMIT, consentCurrent, lifecycleNotice, checkDates, applyDates, scheduleFrom,
} from './trainer.js';
import { dateIn } from './trainer-compliance.js';
import { calendarOf } from './trainer-calendar.js';
import { ARCHIVE_DROPS, VISIT_KEYS, datesChanged, dropKeys, nextLesson, passView, prune, visitsBody, visitsShown } from './visits.js';
import { managedLinkFor, managedStateIn, managedStateOut, checkCreate, emptyManagedDoc, applyOps, managedView, managedExport, newManagedId } from './trainer-managed.js';
import { TEMPLATES_MAX, ASSIGN_MAX, buildTemplate, changeTemplate, summaryOf as templateSummary, offerView, writeTemplates, offerSummary, requestIdOf } from './trainer-templates.js';

export function trainerCabinetRoutes({
  db, saveDb, json, readBody, readSession, audit, tooMany, DATA, UNREADABLE, readStateStrict, readStateCached, forClient, stateFile, removeAccount,
  stateIdentityMatches, commitBody, stateBodyError, userNow, service,
}) {
  const {
    TRAINER_INVITE_CREATES, TRAINER_INVITE_TRIES, TRAINER_READS, TRAINER_WRITES, TRAINER_MANAGED_CREATES, trainerReadNoted, trainerFail, trainerCaller,
    tellClient, trainerToday, trainerCompliance, trainerDayFor, rememberZone, managedTarget, managedClientOf, trainerInviteFor, shownArchive, clientAvatar,
    telegramClientTarget, templateCaller, templatesOr503, deliverToLink, linkIdsOf, routinesOfDiary, takeOffer,
  } = service;
  // What the client is told about their lessons (section 19): what is left of the pass, the next one, both switches.
  function lessonsFor(link, coach) {
    const view = passView(link);
    const now = (coach.trainer?.tz && userNow(coach.trainer.tz)) || userNow('UTC');
    return { pass: view && { size: view.size, used: view.used, left: view.left, ahead: view.ahead }, next: nextLesson(link, now), tell: !!link.tell, quiet: !!link.quiet };
  }
  // An ended link keeps nothing about lessons; the way back is for a save that fails.
  function endVisits(link) {
    const kept = Object.fromEntries(VISIT_KEYS.filter(k => link[k] !== undefined).map(k => [k, link[k]]));
    dropKeys(link, VISIT_KEYS);
    return () => Object.assign(link, kept);
  }
  return {
    // Trainer mode, stage 1 (TG14): a trainer reads what a client chose to open, nothing more.
    // Every check is made on every request from db.json (no cached rights); a client is only ever
    // addressed by the link id, and nobody's Telegram id is part of any answer.
    'GET /api/trainer/me': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      // The client's own link stands while it is active or archived; the client sees both (and ends either).
      const link = currentLink(db, user.id);
      const coach = link && db.users.find(u => u.id === link.coachUid);
      json(res, 200, {
        consentVersion: CONSENT_VERSION,
        trainer: isTrainer(user) ? {
          enabled: true, since: user.trainer.since || null, limit: TRAINER_CLIENT_LIMIT, clients: activeLinks(db, user.id).length, archived: shownArchive(user).length,
          invites: db.trainerInvites.filter(i => i.coachUid === user.id && inviteState(i) === 'open')
            .map(i => ({ id: i.id, label: i.label || '', created: i.created, expires: i.expires }))
        } : { enabled: false, limit: TRAINER_CLIENT_LIMIT },
        asClient: link && coach ? { linkId: link.id, coachName: displayName(coach), grants: link.grants, consentAt: link.consentAt, status: link.status,
          // The reason is the trainer's own note; the client is told only that there is a pause and until when.
          ...(link.status === 'active' && pauseOf(link, trainerToday(coach)) ? { pause: { until: pauseOf(link, trainerToday(coach)).until } } : {}),
          ...(link.status === 'active' ? lessonsFor(link, coach) : {}),
          // Offers (section 17) only on an active link: an archived one hands the trainer nothing, offers included.
          offers: link.status === 'active' ? (Array.isArray(link.offers) ? link.offers : []).map(o => offerSummary(o, displayName(coach))) : [] } : null
      });
    },
    'PUT /api/trainer/me': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const body = await readBody(req);
      if (readSession(req) !== user || !stateIdentityMatches(req, res, user)) return;
      if (typeof body.enabled !== 'boolean') return trainerFail(res, 400, 'bad-request', 'Не указано, включать ли роль тренера');
      const before = user.trainer;
      if (body.enabled) {
        if (body.ageConfirmed !== true) return trainerFail(res, 400, 'age-required', 'Нужно подтвердить, что вам есть 18 лет');
        user.trainer = { ...before, enabled: true, since: before?.since || new Date().toISOString(), ageConfirmedAt: new Date().toISOString() };
      } else {
        if (activeLinks(db, user.id).length) return trainerFail(res, 409, 'has-clients', 'Сначала завершите связь со всеми подопечными');
        // Archived clients without Telegram keep a diary only this trainer reaches, so they hold the role like active ones.
        if (archivedLinks(db, user.id).some(l => l.managed)) return trainerFail(res, 409, 'has-clients', 'Сначала удалите подопечных без Telegram из архива');
        if (before) user.trainer = { ...before, enabled: false };
      }
      const invites = db.trainerInvites.filter(i => i.coachUid === user.id && inviteState(i) === 'open');
      if (!body.enabled) invites.forEach(i => { i.revokedAt = new Date().toISOString(); });
      // The archived Telegram clients end with the role: the client keeps their data and is free to find another trainer.
      const archived = body.enabled ? [] : archivedLinks(db, user.id);
      const archivedBefore = archived.map(l => JSON.stringify(l));
      archived.forEach(l => { l.status = 'revoked'; l.revokedAt = new Date().toISOString(); l.revokedBy = 'coach'; delete l.archivedAt; delete l.offers; delete l.assigned; endVisits(l); });
      try { saveDb(); } catch (error) {
        if (before) user.trainer = before; else delete user.trainer;
        invites.forEach(i => { delete i.revokedAt; });
        archived.forEach((l, i) => { for (const k of Object.keys(l)) delete l[k]; Object.assign(l, JSON.parse(archivedBefore[i])); });
        throw error;
      }
      audit(req, body.enabled ? 'trainer.enable' : 'trainer.disable', { user });
      json(res, 200, { ok: true, enabled: body.enabled });
    },
    'POST /api/trainer/invites': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_INVITE_CREATES.take(user.id);
      if (wait) return tooMany(res, wait);
      const body = await readBody(req);
      if (readSession(req) !== user || !stateIdentityMatches(req, res, user)) return;
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const days = body.days === undefined ? INVITE_DEFAULT_DAYS : body.days;
      if (!INVITE_DAYS.includes(days)) return trainerFail(res, 400, 'days-invalid', 'Срок приглашения: 1, 7 или 30 дней');
      if (body.label !== undefined && typeof body.label !== 'string') return trainerFail(res, 400, 'bad-request', 'Метка должна быть текстом');
      pruneInvites(db);
      if (activeLinks(db, user.id).length >= TRAINER_CLIENT_LIMIT) {
        audit(req, 'trainer.invite.fail', { ok: false, user, msg: 'client-limit' });
        return trainerFail(res, 409, 'client-limit', CLIENT_LIMIT_MESSAGE, { limit: TRAINER_CLIENT_LIMIT });
      }
      if (db.trainerInvites.filter(i => i.coachUid === user.id && inviteState(i) === 'open').length >= INVITE_MAX_OPEN) {
        return trainerFail(res, 409, 'invite-limit', 'Слишком много неиспользованных приглашений, отзовите лишние', { limit: INVITE_MAX_OPEN });
      }
      const token = newToken();
      const now = Date.now();
      const invite = { id: newId(), hash: hashToken(token), coachUid: user.id, label: String(body.label || '').trim().slice(0, LABEL_MAX),
        created: new Date(now).toISOString(), expires: new Date(now + days * 86400000).toISOString() };
      db.trainerInvites.push(invite);
      try { saveDb(); } catch (error) { db.trainerInvites.pop(); throw error; }
      audit(req, 'trainer.invite.create', { user });
      json(res, 200, { id: invite.id, link: inviteLink(token, SHARE_BOT, SHARE_APP), label: invite.label, created: invite.created, expires: invite.expires });
    },
    'GET /api/trainer/invites': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      json(res, 200, { invites: db.trainerInvites.filter(i => i.coachUid === user.id && inviteState(i) === 'open')
        .map(i => ({ id: i.id, label: i.label || '', created: i.created, expires: i.expires })) });
    },
    'DELETE /api/trainer/invites/{id}': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const invite = ID_RE.test(req.trainerId || '') ? db.trainerInvites.find(i => i.id === req.trainerId && i.coachUid === user.id) : null;
      if (!invite) return trainerFail(res, 404, 'invite-gone', 'Приглашение не найдено');
      if (invite.usedAt) return trainerFail(res, 409, 'invite-used', 'Приглашение уже принято');
      if (!invite.revokedAt) {
        invite.revokedAt = new Date().toISOString();
        try { saveDb(); } catch (error) { delete invite.revokedAt; throw error; }
        audit(req, 'trainer.invite.revoke', { user });
      }
      json(res, 200, { ok: true });
    },
    'GET /api/trainer/invites/preview': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_INVITE_TRIES.take(user.id);
      if (wait) return tooMany(res, wait);
      const found = trainerInviteFor(new URL(req.url, 'http://x').searchParams.get('t'), user);
      if (found.fail) { audit(req, 'trainer.invite.fail', { ok: false, user, msg: found.fail.code }); return trainerFail(res, ...found.fail.args); }
      json(res, 200, { coachName: displayName(found.coach), grants: GRANT_KEYS, consentVersion: CONSENT_VERSION, expires: found.invite.expires });
    },
    'POST /api/trainer/invites/accept': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_INVITE_TRIES.take(user.id);
      if (wait) return tooMany(res, wait);
      const body = await readBody(req);
      if (readSession(req) !== user || !stateIdentityMatches(req, res, user)) return;
      if (body.ageConfirmed !== true) return trainerFail(res, 400, 'age-required', 'Нужно подтвердить, что вам есть 18 лет');
      const grants = checkGrants(body.grants);
      if (typeof grants === 'string') return trainerFail(res, 400, grants, grants === 'grants-required'
        ? 'Выберите, что открыть тренеру' : 'Статистика по мышцам открывается вместе с историей тренировок');
      const found = trainerInviteFor(body.token, user);
      if (found.fail) { audit(req, 'trainer.invite.fail', { ok: false, user, msg: found.fail.code }); return trainerFail(res, ...found.fail.args); }
      const now = new Date().toISOString();
      const link = { id: newId(), coachUid: found.coach.id, clientUid: user.id, status: 'active', grants,
        ageConfirmedAt: now, consentAt: now, consentVersion: CONSENT_VERSION, createdAt: now };
      // One synchronous step from the check to the write: the token burns exactly once.
      found.invite.usedBy = user.id; found.invite.usedAt = now;
      db.trainerLinks.push(link);
      try { saveDb(); } catch (error) { db.trainerLinks.pop(); delete found.invite.usedBy; delete found.invite.usedAt; throw error; }
      audit(req, 'trainer.invite.accept', { user, target: found.coach });
      json(res, 200, { ok: true, linkId: link.id, coachName: displayName(found.coach), grants });
    },
    // Offers (TG14, section 17): what the trainer handed to a client who signed in with Telegram. The server only keeps and
    // removes the offer; the client's app adds the routines to its own diary with its own PUT /api/data.
    // The whole offer, for the client of the link it is on: the list in GET /api/trainer/me carries names only.
    'GET /api/trainer/offers/{id}': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_READS.take(user.id);
      if (wait) return tooMany(res, wait);
      const link = clientLink(db, user.id);
      const offer = link && ID_RE.test(req.trainerId || '') ? (link.offers || []).find(o => o && o.id === req.trainerId) : null;
      if (!offer) return trainerFail(res, 404, 'offer-gone', 'Предложение не найдено: возможно, оно уже принято или отозвано');
      json(res, 200, { offer: offerView(offer) });
    },
    'POST /api/trainer/offers/{id}/accept': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      const taken = takeOffer(user, req.trainerId);
      if (!taken) return trainerFail(res, 404, 'offer-gone', 'Предложение не найдено: возможно, оно уже принято или отозвано');
      audit(req, 'trainer.offer.accept', { user, target: taken.coach });
      json(res, 200, { ok: true, offer: offerView(taken.offer) });
    },
    'POST /api/trainer/offers/{id}/decline': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      const taken = takeOffer(user, req.trainerId);
      if (!taken) return trainerFail(res, 404, 'offer-gone', 'Предложение не найдено: возможно, оно уже принято или отозвано');
      audit(req, 'trainer.offer.decline', { user, target: taken.coach });
      json(res, 200, { ok: true });
    },
    'GET /api/trainer/clients': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const today = trainerToday(user);
      // A pause that ran out keeps no note of the trainer's about it: its reason goes when the list is read.
      const lapsed = activeLinks(db, user.id).filter(l => l.pause && !isPaused(l, today));
      if (lapsed.length) {
        const kept = lapsed.map(l => l.pause);
        lapsed.forEach(l => { delete l.pause; });
        try { saveDb(); } catch { lapsed.forEach((l, i) => { l.pause = kept[i]; }); }   // the lists are still right: isPaused says no
      }
      const clients = [];
      for (const link of activeLinks(db, user.id)) {
        const client = db.users.find(u => u.id === link.clientUid);
        if (!client || client.disabled) continue;
        const S = readStateStrict(client.id);
        clients.push({ linkId: link.id, name: displayName(client), since: link.consentAt, grants: link.grants, ...clientAvatar(client, link), schedule: link.schedule || null, dates: link.dates || {},
          ...calendarOf(link, S === UNREADABLE ? null : S, today),
          pause: pauseOf(link, today),
          visits: visitsShown(link, today), pass: passView(link), tell: !!link.tell, quiet: !!link.quiet,
          answers: Object.fromEntries(Object.entries(link.answers || {}).filter(([d]) => d >= today)),
          ...(link.managed ? { managed: true, note: link.note || '' } : {}),
          ...(S && S !== UNREADABLE ? summaryOf(S, link.grants) : {}),
          compliance: trainerCompliance(user, link, S) });
      }
      // The archive: names only, no data (the trainer's access is closed until the client is restored).
      const archived = [];
      // No picture either: the access is closed, and the picture is the client's own to show.
      for (const link of shownArchive(user)) {
        const client = db.users.find(u => u.id === link.clientUid);
        archived.push({ linkId: link.id, name: displayName(client), managed: link.managed === true, archivedAt: link.archivedAt || null,
          archivedOn: link.archivedAt ? dateIn(link.archivedAt, user.trainer && user.trainer.tz) : null });
      }
      json(res, 200, { clients, archived, limit: TRAINER_CLIENT_LIMIT });
    },
    // The same client, as the app's own document: what GET /api/data answers, built from what the client opened (the
    // whitelist of trimForTrainer) with the rest empty, so the ordinary app can show it read only (frontend
    // fork/trainer/managed-mode.js, kind readonly). Nothing here writes: there is no PUT for a Telegram client's document.
    // The revision is the real one, so the app's poll of /doc/rev works.
    'GET /api/trainer/clients/{id}/doc': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_READS.take(user.id);
      if (wait) return tooMany(res, wait);
      const t = telegramClientTarget(req, res, user);
      if (!t) return;
      const S = readStateStrict(t.client.id);
      if (S === UNREADABLE) return trainerFail(res, 503, 'unreadable', 'Данные подопечного сейчас не читаются, попробуйте позже');
      const now = Date.now();
      if (!(trainerReadNoted.get(t.link.id) > now - 600000)) { trainerReadNoted.set(t.link.id, now); audit(req, 'trainer.read', { user, target: t.client }); }
      const open = trimForTrainer(S || {}, t.link.grants);
      const state = { workouts: [], routines: [], bodyweight: [], measurements: [], customEx: [], ...open };
      json(res, 200, { state, rev: S?._rev || 0, name: displayName(t.client), grants: t.link.grants, compliance: trainerCompliance(user, t.link, S) });
    },
    'GET /api/trainer/clients/{id}/doc/rev': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_READS.take(user.id);
      if (wait) return tooMany(res, wait);
      const t = telegramClientTarget(req, res, user);
      if (!t) return;
      const doc = readStateCached(t.client.id);
      // The plan compliance rides on the poll (a few dozen days of arithmetic), so the read only app's tiles follow the diary.
      json(res, 200, { rev: doc?._rev || 0, ...(doc?._wid ? { wid: doc._wid } : {}), compliance: trainerCompliance(user, t.link, doc) });
    },
    'GET /api/trainer/clients/{id}/data': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const wait = TRAINER_READS.take(user.id);
      if (wait) return tooMany(res, wait);
      // Another trainer's link, a client's own link and an unknown id all read the same: not there.
      const link = ID_RE.test(req.trainerId || '') ? db.trainerLinks.find(l => l.id === req.trainerId && l.coachUid === user.id && l.status === 'active') : null;
      const client = link && db.users.find(u => u.id === link.clientUid);
      if (!link || !client || client.disabled) {
        audit(req, 'trainer.denied', { ok: false, user, msg: 'no-link' });
        return trainerFail(res, 404, 'client-gone', 'Подопечный недоступен: доступ закрыт или не открыт');
      }
      const S = readStateStrict(client.id);
      if (S === UNREADABLE) return trainerFail(res, 503, 'unreadable', 'Данные подопечного сейчас не читаются, попробуйте позже');
      const now = Date.now();
      if (!(trainerReadNoted.get(link.id) > now - 600000)) { trainerReadNoted.set(link.id, now); audit(req, 'trainer.read', { user, target: client }); }
      json(res, 200, { linkId: link.id, name: displayName(client), ...clientAvatar(client, link), grants: link.grants, since: link.consentAt, pause: pauseOf(link, trainerToday(user)), schedule: link.schedule || null, compliance: trainerCompliance(user, link, S), data: trimForTrainer(S || {}, link.grants) });
    },
    // Managed clients (TG14): a diary the trainer keeps for someone without Telegram. A profile with no way in
    // (isManaged: sessionUser refuses it); every route here is the owning trainer's, and anything else reads as
    // "not there". The trainer changes the diary only through applyOps, written by the same function as PUT /api/data.
    'POST /api/trainer/managed': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const wait = TRAINER_MANAGED_CREATES.take(user.id);
      if (wait) return tooMany(res, wait);
      const body = await readBody(req);
      const made = checkCreate(body);
      if (made.error) return trainerFail(res, 400, made.error, made.text);
      if (activeLinks(db, user.id).length >= TRAINER_CLIENT_LIMIT) {
        audit(req, 'trainer.managed.fail', { ok: false, user, msg: 'client-limit' });
        return trainerFail(res, 409, 'client-limit', CLIENT_LIMIT_MESSAGE, { limit: TRAINER_CLIENT_LIMIT });
      }
      const at = new Date().toISOString();
      // The suffix keeps profile names unique (displayName drops it); nobody signs in by this name.
      const client = { id: newManagedId(), name: made.name + ' · ' + crypto.randomBytes(4).toString('hex'), created: at, managedBy: user.id };
      const link = { id: newId(), coachUid: user.id, clientUid: client.id, status: 'active', managed: true, note: made.note,
        grants: { history: true, measures: true, stats: true }, ageConfirmedAt: at, consentAt: at, consentVersion: CONSENT_VERSION, createdAt: at };
      const first = commitBody(client, { state: emptyManagedDoc(made.unit) });
      if (first.status !== 200) return trainerFail(res, 500, 'create-failed', 'Не удалось создать подопечного, попробуйте ещё раз');
      db.users.push(client); db.trainerLinks.push(link);
      try { saveDb(); }
      catch (error) {
        db.users.pop(); db.trainerLinks.pop();
        try { fs.unlinkSync(stateFile(client.id)); } catch { /* never written */ }
        throw error;
      }
      audit(req, 'trainer.managed.create', { user, target: client });
      json(res, 200, { linkId: link.id, name: made.name, note: made.note });
    },
    'GET /api/trainer/managed/{id}': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_READS.take(user.id);
      if (wait) return tooMany(res, wait);
      const t = managedTarget(req, res, user);
      if (!t) return;
      const S = readStateStrict(t.client.id);
      if (S === UNREADABLE) return trainerFail(res, 503, 'unreadable', 'Дневник сейчас не читается, попробуйте позже');
      json(res, 200, { linkId: t.link.id, name: displayName(t.client), note: t.link.note || '', managed: true, pause: pauseOf(t.link, trainerToday(user)), schedule: t.link.schedule || null, compliance: trainerCompliance(user, t.link, S), rev: S?._rev || 0, data: managedView(S || {}) });
    },
    'POST /api/trainer/managed/{id}/ops': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      const t = managedTarget(req, res, user);
      if (!t) return;
      const body = await readBody(req);
      // The await above: the link may have been deleted meanwhile.
      if (!managedLinkFor(db, user.id, t.link.id) || !db.users.includes(t.client)) return trainerFail(res, 404, 'client-gone', 'Подопечный недоступен');
      const cur = readStateStrict(t.client.id);
      if (cur === UNREADABLE) return trainerFail(res, 503, 'unreadable', 'Дневник сейчас не читается, попробуйте позже');
      const rev = cur?._rev || 0;
      if (body.baseRev != null && body.baseRev !== rev) {
        return trainerFail(res, 409, 'conflict', 'Дневник изменился в другом окне. Данные обновлены, повторите действие', { rev, data: managedView(cur || {}) });
      }
      const applied = applyOps(cur || {}, body.ops, Date.now());
      if (applied.error) return trainerFail(res, 400, applied.error, applied.text);
      applied.doc._ts = Math.max(Date.now(), (Number(cur?._ts) || 0) + 1);
      const out = commitBody(t.client, { state: applied.doc, baseRev: rev, baseWid: cur?._wid }, { coachUid: user.id, ops: true });
      if (out.status !== 200) return trainerFail(res, out.status, out.body.error === 'conflict' ? 'conflict' : 'write-failed', 'Не удалось записать, попробуйте ещё раз');
      audit(req, 'trainer.managed.write', { user, target: t.client, msg: [...new Set(applied.changes)].join(',') });
      json(res, 200, { ok: true, rev: out.body.rev, data: managedView(readStateStrict(t.client.id) || {}) });
    },
    // The whole document of a managed client, read and pushed the way the app's own sync does it (GET/PUT
    // /api/data), so the trainer opens the client's diary in the ordinary app (frontend fork/trainer/managed-mode.js). The
    // same revision, stamp and conflict rules: the write is commitBody, and the checks are PUT /api/data's.
    'GET /api/trainer/managed/{id}/data': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_READS.take(user.id);
      if (wait) return tooMany(res, wait);
      const t = managedTarget(req, res, user);
      if (!t) return;
      const state = readStateStrict(t.client.id);
      if (state === UNREADABLE) return trainerFail(res, 503, 'unreadable', 'Дневник сейчас не читается, попробуйте позже');
      json(res, 200, { state: managedStateOut(forClient(state)), rev: state?._rev || 0, name: displayName(t.client) });
    },
    'GET /api/trainer/managed/{id}/data/rev': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_READS.take(user.id);
      if (wait) return tooMany(res, wait);
      const t = managedTarget(req, res, user);
      if (!t) return;
      const doc = readStateCached(t.client.id);
      json(res, 200, { rev: doc?._rev || 0, ...(doc?._wid ? { wid: doc._wid } : {}) });
    },
    'PUT /api/trainer/managed/{id}/data': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      const t = managedTarget(req, res, user);
      if (!t) return;
      const body = await readBody(req, { gzip: true });   // the app packs it as for PUT /api/data
      // The await above: the link may have been deleted meanwhile.
      if (!managedLinkFor(db, user.id, t.link.id) || !db.users.includes(t.client)) return trainerFail(res, 404, 'client-gone', 'Подопечный недоступен');
      const bad = stateBodyError(body);
      if (bad) return json(res, 400, bad);
      body.state = managedStateIn(body.state);
      const out = commitBody(t.client, body, { coachUid: user.id });
      // The document of the conflict goes the way a read does: no profile id, no personal keys.
      if (out.status === 409 && out.body.state) out.body.state = managedStateOut(out.body.state);
      if (out.status === 200) audit(req, 'trainer.managed.write', { user, target: t.client, msg: 'document' });
      json(res, out.status, out.body);
    },
    'GET /api/trainer/managed/{id}/export': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_READS.take(user.id);
      if (wait) return tooMany(res, wait);
      const t = managedTarget(req, res, user, ['active', 'archived']);   // an archived client's diary can still be saved
      if (!t) return;
      const S = readStateStrict(t.client.id);
      if (S === UNREADABLE) return trainerFail(res, 503, 'unreadable', 'Дневник сейчас не читается, попробуйте позже');
      audit(req, 'trainer.managed.export', { user, target: t.client });
      const { visits, pass } = t.link;
      json(res, 200, { ...managedExport(displayName(t.client), S || {}), ...(visits || pass ? { lessons: { visits: visits || {}, pass: passView(t.link) } } : {}) });
    },
    'DELETE /api/trainer/managed/{id}': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const t = managedTarget(req, res, user, ['active', 'archived']);   // and deleted, from the archive too
      if (!t) return;
      const body = await readBody(req);
      if (body.confirm !== true) return trainerFail(res, 400, 'confirm-required', 'Подтвердите удаление подопечного и его дневника');
      if (!managedLinkFor(db, user.id, t.link.id, ['active', 'archived'])) return trainerFail(res, 404, 'client-gone', 'Подопечный недоступен');
      removeAccount(t.client);
      trainerReadNoted.delete(t.link.id);
      audit(req, 'trainer.managed.delete', { user, target: t.client });
      json(res, 200, { ok: true });
    },
    // The routines of a client without Telegram, for choosing which to save as a template or copy (names only; the content is
    // read by the server when the choice is made). A Telegram client's routines are not given to the trainer.
    'GET /api/trainer/managed/{id}/routines': async (req, res) => {
      const user = templateCaller(req, res, TRAINER_READS);
      if (!user) return;
      const t = managedTarget(req, res, user);
      if (!t) return;
      const S = readStateStrict(t.client.id);
      if (S === UNREADABLE) return trainerFail(res, 503, 'unreadable', 'Дневник сейчас не читается, попробуйте позже');
      const routines = (Array.isArray(S?.routines) ? S.routines : []).filter(r => r && typeof r === 'object' && typeof r.id === 'string')
        .map(r => ({ id: r.id, name: String(r.name || '').slice(0, 80), exerciseCount: Array.isArray(r.ex) ? r.ex.length : 0 }));
      json(res, 200, { routines });
    },
    // Templates (TG14, section 17). Only the trainer's own; the content of a template never appears in the audit log.
    'GET /api/trainer/templates': async (req, res) => {
      const user = templateCaller(req, res, TRAINER_READS);
      if (!user) return;
      const all = templatesOr503(res, user);
      if (!all) return;
      json(res, 200, { templates: all.map(templateSummary), limit: TEMPLATES_MAX });
    },
    'POST /api/trainer/templates': async (req, res) => {
      const user = templateCaller(req, res, TRAINER_WRITES);
      if (!user) return;
      const body = await readBody(req);
      const all = templatesOr503(res, user);
      if (!all) return;
      if (all.length >= TEMPLATES_MAX) return trainerFail(res, 409, 'templates-limit', `Можно хранить до ${TEMPLATES_MAX} шаблонов`, { limit: TEMPLATES_MAX });
      const made = buildTemplate(body);
      if (made.error) return trainerFail(res, made.status, made.error, made.text);
      writeTemplates(DATA, user.id, [...all, made.template]);
      audit(req, 'trainer.template.create', { user });
      json(res, 200, { ok: true, template: made.template, dropped: made.dropped });
    },
    // A template out of the routines of a client without Telegram. A Telegram client's routines are not given to the trainer.
    'POST /api/trainer/templates/from-client/{id}': async (req, res) => {
      const user = templateCaller(req, res, TRAINER_WRITES);
      if (!user) return;
      const body = await readBody(req);
      const t = managedClientOf(user, req.trainerId);
      if (!t) {
        if (ID_RE.test(req.trainerId || '') && db.trainerLinks.some(l => l.id === req.trainerId && l.coachUid === user.id && l.status === 'active' && !l.managed)) {
          return trainerFail(res, 403, 'client-private', 'У подопечного через Telegram рутины тренеру недоступны: он может прислать их сам');
        }
        audit(req, 'trainer.denied', { ok: false, user, msg: 'no-managed-link' });
        return trainerFail(res, 404, 'client-gone', 'Подопечный недоступен');
      }
      const all = templatesOr503(res, user);
      if (!all) return;
      if (all.length >= TEMPLATES_MAX) return trainerFail(res, 409, 'templates-limit', `Можно хранить до ${TEMPLATES_MAX} шаблонов`, { limit: TEMPLATES_MAX });
      const got = routinesOfDiary(t.client, body && body.routineIds);
      if (got.fail) return trainerFail(res, ...got.fail);
      const { dropped: skipped, ...stored } = got.content;
      const made = buildTemplate({ name: body.name, note: body.note, ...stored });
      if (made.error) return trainerFail(res, made.status, made.error, made.text);
      writeTemplates(DATA, user.id, [...all, made.template]);
      audit(req, 'trainer.template.create', { user, target: t.client, msg: 'from-client' });
      json(res, 200, { ok: true, template: made.template, dropped: skipped + made.dropped });
    },
    'GET /api/trainer/templates/{id}': async (req, res) => {
      const user = templateCaller(req, res, TRAINER_READS);
      if (!user) return;
      const all = templatesOr503(res, user);
      if (!all) return;
      const found = all.find(x => x.id === req.trainerId);
      if (!found) return trainerFail(res, 404, 'template-gone', 'Шаблон не найден');
      json(res, 200, { template: found });
    },
    'PUT /api/trainer/templates/{id}': async (req, res) => {
      const user = templateCaller(req, res, TRAINER_WRITES);
      if (!user) return;
      const body = await readBody(req);
      const all = templatesOr503(res, user);
      if (!all) return;
      const at = all.findIndex(x => x.id === req.trainerId);
      if (at < 0) return trainerFail(res, 404, 'template-gone', 'Шаблон не найден');
      const made = changeTemplate(all[at], body);
      if (made.error) return trainerFail(res, made.status, made.error, made.text);
      const next = all.slice(); next[at] = made.template;
      writeTemplates(DATA, user.id, next);
      audit(req, 'trainer.template.update', { user });
      json(res, 200, { ok: true, template: made.template });
    },
    'DELETE /api/trainer/templates/{id}': async (req, res) => {
      const user = templateCaller(req, res, TRAINER_WRITES);
      if (!user) return;
      const all = templatesOr503(res, user);
      if (!all) return;
      if (!all.some(x => x.id === req.trainerId)) return trainerFail(res, 404, 'template-gone', 'Шаблон не найден');
      writeTemplates(DATA, user.id, all.filter(x => x.id !== req.trainerId));
      audit(req, 'trainer.template.delete', { user });
      json(res, 200, { ok: true });
    },
    // Hand a template to clients: a copy into the diary of one without Telegram, an offer to one with Telegram.
    'POST /api/trainer/templates/{id}/assign': async (req, res) => {
      const user = templateCaller(req, res, TRAINER_WRITES);
      if (!user) return;
      const body = await readBody(req);
      const ids = linkIdsOf(body && body.linkIds);
      if (!ids) return trainerFail(res, 400, 'links-required', `Выберите подопечных (не больше ${ASSIGN_MAX})`);
      const requestId = requestIdOf(body.requestId);
      if (requestId === null) return trainerFail(res, 400, 'bad-request', 'Ключ запроса указан неверно');
      const all = templatesOr503(res, user);
      if (!all) return;
      const template = all.find(x => x.id === req.trainerId);
      if (!template) return trainerFail(res, 404, 'template-gone', 'Шаблон не найден');
      const results = ids.map(linkId => deliverToLink(req, user, linkId, template, { templateId: template.id, templateName: template.name, requestId, scope: 't:' + template.id }));
      json(res, 200, { ok: true, results });
    },
    // The same from one client without Telegram to others: the routines are read from the source diary, then handed over as a template would be.
    'POST /api/trainer/managed/{id}/routines/copy': async (req, res) => {
      const user = templateCaller(req, res, TRAINER_WRITES);
      if (!user) return;
      const body = await readBody(req);
      const t = managedTarget(req, res, user);
      if (!t) return;
      const ids = linkIdsOf(body && body.toLinkIds);
      if (!ids) return trainerFail(res, 400, 'links-required', `Выберите подопечных (не больше ${ASSIGN_MAX})`);
      const requestId = requestIdOf(body.requestId);
      if (requestId === null) return trainerFail(res, 400, 'bad-request', 'Ключ запроса указан неверно');
      const got = routinesOfDiary(t.client, body.routineIds);
      if (got.fail) return trainerFail(res, ...got.fail);
      const names = got.content.routines.map(r => r.name);
      const templateName = (names.length > 1 ? `${names[0]} и ещё ${names.length - 1}` : names[0]).slice(0, 60);
      const results = ids.map(linkId => (linkId === t.link.id
        ? { linkId, result: 'error', code: 'same-client' }
        : deliverToLink(req, user, linkId, got.content, { templateName, via: 'copy', requestId, scope: 'c:' + t.link.id + ':' + body.routineIds.join(',') })));
      json(res, 200, { ok: true, results, dropped: got.content.dropped });
    },
    // Which days this client comes, at what time, and whether to remind the trainer that morning. The trainer's own.
    'PUT /api/trainer/links/{id}/schedule': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const link = ID_RE.test(req.trainerId || '') ? db.trainerLinks.find(l => l.id === req.trainerId && l.status === 'active' && l.coachUid === user.id) : null;
      if (!link) return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      const body = await readBody(req);
      const made = checkSchedule(body);
      if (made.error) return trainerFail(res, 400, made.error, made.text);
      if (!db.trainerLinks.includes(link) || link.status !== 'active') return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      link.schedule = scheduleFrom(made.schedule, link.schedule, trainerDayFor(user, body));
      const undoZone = rememberZone(user, body);
      try { saveDb(); } catch (error) { undoZone(); throw error; }
      audit(req, 'trainer.schedule', { user, target: db.users.find(u => u.id === link.clientUid) });
      json(res, 200, { schedule: link.schedule });
    },
    // One date is different (TG14, section 18): moved, cancelled or added, without touching the usual week. The trainer's own.
    'PUT /api/trainer/links/{id}/dates': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const body = await readBody(req);
      const link = ID_RE.test(req.trainerId || '') ? db.trainerLinks.find(l => l.id === req.trainerId && l.status === 'active' && l.coachUid === user.id) : null;
      if (!link) return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      const today = trainerDayFor(user, body), made = checkDates(body, today);
      if (made.error) return trainerFail(res, 400, made.error, made.text);
      const kept = JSON.stringify(link);
      const undo = () => { for (const k of Object.keys(link)) delete link[k]; Object.assign(link, JSON.parse(kept)); };
      if (!applyDates(link, made.changes, today)) { undo(); return trainerFail(res, 409, 'dates-full', 'Слишком много разовых изменений. Поменяйте обычное расписание'); }
      // A lesson cancelled or moved takes back what was marked as not held, and the diary speaks for each changed day.
      const workouts = readStateCached(link.clientUid)?.workouts;
      datesChanged(link, made.changes, date => Array.isArray(workouts) && workouts.some(w => w?.d === date));
      prune(link, today);
      const undoZone = rememberZone(user, body);
      try { saveDb(); } catch (error) { undo(); undoZone(); throw error; }
      audit(req, 'trainer.schedule', { user, target: db.users.find(u => u.id === link.clientUid) });
      json(res, 200, { dates: link.dates || {}, ...visitsBody(link, today) });
    },
    // Pause (TG14): the client stays, the place and the access stay; no reminder, and the days are not held against the
    // client's plan (link.pauses, trainer.js pausedOn). 'until' is the last paused day, null is no end. The trainer's own.
    'PUT /api/trainer/links/{id}/pause': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const link = ID_RE.test(req.trainerId || '') ? db.trainerLinks.find(l => l.id === req.trainerId && l.status === 'active' && l.coachUid === user.id) : null;
      if (!link) return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      const body = await readBody(req);
      const today = trainerDayFor(user, body);
      const made = checkPause(body, today);
      if (made.error) return trainerFail(res, 400, made.error, made.text);
      if (!db.trainerLinks.includes(link) || link.status !== 'active') return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      const before = JSON.stringify(link);
      startPause(link, made, today, new Date().toISOString());
      const undoZone = rememberZone(user, body);
      try { saveDb(); } catch (error) { undoZone(); for (const k of Object.keys(link)) delete link[k]; Object.assign(link, JSON.parse(before)); throw error; }
      audit(req, 'trainer.link.pause', { user, target: db.users.find(u => u.id === link.clientUid), msg: made.until || 'open' });
      json(res, 200, { pause: pauseOf(link, today) });
    },
    'DELETE /api/trainer/links/{id}/pause': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const link = ID_RE.test(req.trainerId || '') ? db.trainerLinks.find(l => l.id === req.trainerId && l.status === 'active' && l.coachUid === user.id) : null;
      if (!link) return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      const body = await readBody(req);
      // The await above: the link may have been archived or ended meanwhile.
      if (!db.trainerLinks.includes(link) || link.status !== 'active') return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      const today = trainerDayFor(user, body);
      const was = pauseOf(link, today);
      const before = JSON.stringify(link);
      endPause(link, today);
      const undoZone = rememberZone(user, body);
      try { saveDb(); } catch (error) { undoZone(); for (const k of Object.keys(link)) delete link[k]; Object.assign(link, JSON.parse(before)); throw error; }
      if (was) audit(req, 'trainer.link.resume', { user, target: db.users.find(u => u.id === link.clientUid) });
      json(res, 200, { pause: null });
    },
    // Archive (TG14): the place is freed, the trainer's access closes (every client route reads "not there") until the
    // link is restored. The client's data stays where it was. For a client with Telegram the link stands (the client
    // sees it and can end it); a managed client's diary can still be exported or deleted by its trainer.
    'POST /api/trainer/links/{id}/archive': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const link = ID_RE.test(req.trainerId || '') ? db.trainerLinks.find(l => l.id === req.trainerId && l.status === 'active' && l.coachUid === user.id) : null;
      if (!link) return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      const body = await readBody(req);
      if (shownArchive(user).length >= ARCHIVE_LIMIT) return trainerFail(res, 409, 'archive-limit', 'В архиве слишком много подопечных, удалите ненужных', { limit: ARCHIVE_LIMIT });
      const before = JSON.stringify(link);
      if (!db.trainerLinks.includes(link) || link.status !== 'active') return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      archiveLink(link, trainerDayFor(user, body), new Date().toISOString());
      dropKeys(link, ARCHIVE_DROPS);
      const undoZone = rememberZone(user, body);
      try { saveDb(); } catch (error) { undoZone(); for (const k of Object.keys(link)) delete link[k]; Object.assign(link, JSON.parse(before)); throw error; }
      trainerReadNoted.delete(link.id);
      audit(req, 'trainer.link.archive', { user, target: db.users.find(u => u.id === link.clientUid) });
      tellClient(link, lifecycleNotice('archive', displayName(user)));
      json(res, 200, { ok: true, archivedAt: link.archivedAt });
    },
    'POST /api/trainer/links/{id}/restore': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      const wait = TRAINER_WRITES.take(user.id);
      if (wait) return tooMany(res, wait);
      if (!isTrainer(user)) return trainerFail(res, 403, 'not-trainer', 'Сначала включите роль тренера в настройках');
      const link = ID_RE.test(req.trainerId || '') ? db.trainerLinks.find(l => l.id === req.trainerId && l.status === 'archived' && l.coachUid === user.id) : null;
      if (!link) return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      const body = await readBody(req);
      if (!db.trainerLinks.includes(link) || link.status !== 'archived') return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      // The client agreed to what the consent said then; a text that changed since needs a new invitation (not for a client
      // without Telegram: there is nobody to ask).
      if (!consentCurrent(link)) return trainerFail(res, 409, 'consent-outdated', 'Подопечному нужно заново принять приглашение. Завершите связь и отправьте новое приглашение.');
      // The place is taken again: the same limit, the same words as for a new client. Checked after the await and with
      // nothing awaited between here and the change, so two restores at once cannot both take the last place.
      if (activeLinks(db, user.id).length >= TRAINER_CLIENT_LIMIT) {
        audit(req, 'trainer.link.fail', { ok: false, user, msg: 'client-limit' });
        return trainerFail(res, 409, 'client-limit', CLIENT_LIMIT_MESSAGE, { limit: TRAINER_CLIENT_LIMIT });
      }
      const before = JSON.stringify(link);
      restoreLink(link, trainerDayFor(user, body));
      const undoZone = rememberZone(user, body);
      try { saveDb(); } catch (error) { undoZone(); for (const k of Object.keys(link)) delete link[k]; Object.assign(link, JSON.parse(before)); throw error; }
      audit(req, 'trainer.link.restore', { user, target: db.users.find(u => u.id === link.clientUid) });
      tellClient(link, lifecycleNotice('restore', displayName(user)));
      json(res, 200, { ok: true });
    },
    'DELETE /api/trainer/links/{id}': async (req, res) => {
      const user = trainerCaller(req, res);
      if (!user) return;
      // Either side ends an active link; an archived one too (the client's way out, the trainer's way to clear the archive).
      const link = ID_RE.test(req.trainerId || '') ? db.trainerLinks.find(l => l.id === req.trainerId && (l.status === 'active' || l.status === 'archived')
        && (l.coachUid === user.id || l.clientUid === user.id)) : null;
      if (!link) return trainerFail(res, 404, 'link-gone', 'Связь не найдена');
      if (link.managed) return trainerFail(res, 409, 'managed-link', 'Подопечный без Telegram удаляется целиком: откройте его и выберите «Удалить подопечного»');
      const was = { status: link.status, archivedAt: link.archivedAt, pause: link.pause, offers: link.offers, assigned: link.assigned };
      link.status = 'revoked'; link.revokedAt = new Date().toISOString(); link.revokedBy = link.clientUid === user.id ? 'client' : 'coach';
      // Nothing offered to the client stays on an ended link (templates, section 17).
      delete link.archivedAt; delete link.pause; delete link.offers; delete link.assigned;
      const undoVisits = endVisits(link);
      try { saveDb(); } catch (error) {
        link.status = was.status; delete link.revokedAt; delete link.revokedBy;
        if (was.archivedAt) link.archivedAt = was.archivedAt;
        if (was.pause) link.pause = was.pause;
        if (was.offers) link.offers = was.offers;
        if (was.assigned) link.assigned = was.assigned;
        undoVisits();
        throw error;
      }
      trainerReadNoted.delete(link.id);
      audit(req, 'trainer.link.revoke', { user, msg: link.revokedBy });
      json(res, 200, { ok: true });
    },
  };
}
