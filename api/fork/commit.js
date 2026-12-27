// The rules a pushed document is accepted by, for the trainer's writes to a client without Telegram. The person's own
// PUT /api/data (server.js) has the same rules in its own words, and upstream may change them there:
// api/test/fork-routes.test.js fails when it does, and this file is then to be compared with that route.
export function commits({ readStateStrict, UNREADABLE, forClient, commitState }) {
  const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
  // The 400 body of a document that must not be written, or null when it may go on to commitBody. Why each one is
  // refused is said in PUT /api/data.
  function stateBodyError(body) {
    if (!body.state || typeof body.state !== 'object') return { error: 'state required' };
    if (!Array.isArray(body.state) && !Object.keys(body.state).some(k => k !== '_rev' && k !== '_ts')) return { error: 'state required' };
    const list = v => v == null || Array.isArray(v);
    if (Array.isArray(body.state) || !list(body.state.workouts) || !list(body.state.routines)) return { error: 'invalid state' };
    for (const k of ['workouts', 'routines']) if (Array.isArray(body.state[k])) body.state[k] = body.state[k].filter(record);
    return null;
  }
  // The conditional write for the pushed `body` (state, baseRev, baseWid, stamped) of `user`: the revision check, then
  // commitState, upstream's one write of a document. Returns { status, body } for the caller to send. `coachUid` is the
  // trainer behind the write, `ops` one made of single operations (trainer-managed.js).
  // The read and the write are synchronous with nothing awaited between them, so the compare-and-write is atomic.
  function commitBody(user, body, { coachUid = null, ops = false } = {}) {
    const cur = readStateStrict(user.id);
    if (cur === UNREADABLE) { console.error('state file unreadable for', user.id); return { status: 503, body: { error: 'state unreadable' } }; }
    const curRev = cur?._rev || 0;
    if ((body.baseRev != null && body.baseRev !== curRev) ||
        (body.baseRev != null && typeof body.baseWid === 'string' && cur?._wid && body.baseWid !== cur._wid)) {
      return { status: 409, body: { error: 'conflict', rev: curRev, state: forClient(cur) } };
    }
    return commitState(user.id, cur, body.state, { overRead: body.baseRev != null && body.baseRev === curRev, stamped: body.stamped === true, coachUid, ops });
  }
  return { stateBodyError, commitBody };
}
