// Runs inside a throwaway container of the api, on a copy of the server's data and with no way out to the internet
// (deploy-remote.sh). Signs in as everybody, reads and saves every diary, and compares it with the copy made before.
// Prints counts only, never what is in a diary.
const fs = require('fs'), crypto = require('crypto'), B = 'http://127.0.0.1:3000', O = process.env.ORIGIN
const read = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null)
const secret = fs.readFileSync('/data/secret', 'utf8').trim(), before = read('/before/db.json')
const sign = p => p + '.' + crypto.createHmac('sha256', secret).update(p).digest('base64url')
const as = u => ({ Cookie: '__Host-gymsid=' + sign(`${u.id}:${Date.now() + 36e5}:${u.sv || 0}:b`), Origin: O, 'Content-Type': 'application/json' })
const counts = s => [s?.workouts, s?.routines, s?.bodyweight, s?.measurements].map(x => (Array.isArray(x) ? x.length : 0)).join('/')
const wrong = []
const expect = (what, ok) => { if (!ok) wrong.push(what) }

;(async () => {
  const get = async (path, headers) => { const r = await fetch(B + path, { headers }); return { status: r.status, body: await r.json().catch(() => null) } }
  expect('сервер не отвечает', (await get('/api/health')).body?.ok)
  let diaries = 0, workouts = 0
  // One diary, by the route it is read and saved through.
  const diary = async (n, path, h, uid) => {
    const old = read(`/before/state-${uid}.json`), g = await get(path, h), s = g.body?.state
    expect(`дневник ${n}: ответ ${g.status}`, g.status === 200)
    if (!old) return
    expect(`дневник ${n}: было ${counts(old)}, стало ${counts(s)}`, counts(old) === counts(s))
    const put = await fetch(B + path, { method: 'PUT', headers: h, body: JSON.stringify({ state: { ...s, _ts: Date.now() }, baseRev: g.body.rev, baseWid: g.body.wid }) })
    expect(`дневник ${n}: сохранение ${put.status}`, put.status === 200)
    expect(`дневник ${n}: после сохранения ${counts(read(`/data/state-${uid}.json`))}`, counts(old) === counts(read(`/data/state-${uid}.json`)))
    diaries++; workouts += (old.workouts || []).length
  }
  for (const [i, u] of before.users.entries()) {
    if (u.managedBy || u.disabled) continue   // a client without Telegram has no sign-in; their trainer opens the diary below
    expect(`вход ${i + 1}: не пускает`, (await get('/api/me', as(u))).status === 200)
    await diary(i + 1, '/api/data', as(u), u.id)
  }
  const links = (before.trainerLinks || []).filter(l => l.status === 'active')
  for (const trainer of before.users.filter(u => links.some(l => l.coachUid === u.id))) {
    const r = await get('/api/trainer/clients', as(trainer))
    expect(`кабинет тренера: ответ ${r.status}`, r.status === 200)
    for (const c of (r.body?.clients || []).filter(c => c.managed)) {
      await diary('подопечного', `/api/trainer/managed/${c.linkId}/data`, as(trainer), links.find(l => l.id === c.linkId)?.clientUid)
    }
  }
  expect('данные видны без входа', (await get('/api/data')).status === 401)
  try { const { Resvg } = require('module').createRequire('/app/server.js')('@resvg/resvg-js'); expect('карточки не рисуются', new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>').render().asPng().length > 50) } catch { wrong.push('карточки не рисуются') }
  if (wrong.length) { console.log('   ✗ ' + wrong.join('\n   ✗ ')); process.exit(1) }
  console.log(`   ✓ Профилей: ${before.users.length}, дневников прочитано и сохранено: ${diaries}, тренировок в них: ${workouts}, ничего не потеряно.`)
})().catch(e => { console.log('   ✗ ' + e.stack); process.exit(1) })
