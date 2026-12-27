#!/usr/bin/env node
// Puts this commit on the server. The guide for people, with the way back: docs/telegram/DEPLOY.md.
//
//   npm run fork:deploy             builds the images there and tries them on a copy of the data; the app keeps running
//   npm run fork:deploy -- --go     switches to them; if they do not come up, the old ones are put back
//   npm run fork:deploy -- --back   back to the version before the last switch (--with-data: its data too)
//
// Where the server is does not belong in a public repository: DEPLOY_HOST (a name from ~/.ssh/config), DEPLOY_DIR and
// DEPLOY_PROFILES stand in .env.local, which git ignores. What runs over there: deploy-remote.sh.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createGzip } from 'node:zlib'
import { HERE, git, node, tail } from './lib.mjs'

const args = process.argv.slice(2)
const say = (...x) => console.log(...x)
const stop = (...x) => { say(...x); process.exit(1) }

// The settings may stand in this copy or in the main one, when this is a worktree of it.
const main = dirname(resolve(HERE, git(HERE, 'rev-parse', '--git-common-dir')))
const file = [HERE, main].map(d => join(d, '.env.local')).find(existsSync)
const conf = Object.fromEntries((file ? readFileSync(file, 'utf8') : '').split(/\r?\n/).map(l => l.match(/^(DEPLOY_\w+)=(.*)$/)).filter(Boolean).map(m => [m[1], m[2].trim()]))
const { DEPLOY_HOST: host, DEPLOY_DIR: dir, DEPLOY_PROFILES: profiles = 'telegram,cloudflare' } = { ...conf, ...process.env }
if (!host || !dir) stop('Не указано, куда выкладывать. Создайте в корне проекта файл .env.local с двумя строками:\n  DEPLOY_HOST=имя сервера из ~/.ssh/config\n  DEPLOY_DIR=папка проекта на сервере')
if (![host, dir, profiles].every(v => /^[\w./,@-]+$/.test(v) && !v.startsWith('-')) || !dir.startsWith('/')) stop('В .env.local странные значения DEPLOY_*: ждал имя сервера и полный путь.')

/** One command on the server; `input` is a stream or a text for its stdin. What it prints is shown as it comes. */
function ssh(command, input, { quiet = false } = {}) {
  return new Promise((done, fail) => {
    const p = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=8', host, command], { windowsHide: true })
    let out = ''
    for (const s of [p.stdout, p.stderr]) s.on('data', d => { out += d; if (!quiet) process.stdout.write(d) })
    p.on('error', fail)
    p.on('close', code => done({ ok: code === 0, code, out: out.trim() }))
    p.stdin.on('error', () => { /* it left before reading everything: its exit code says why */ })
    if (input?.pipe) input.pipe(p.stdin); else p.stdin.end(input || '')
  })
}
const REMOTE = readFileSync(join(HERE, 'scripts/fork/deploy-remote.sh'), 'utf8').replace(/\r\n/g, '\n')
const phase = (name, id = '-', extra = '', opts) => ssh(`sh -s -- ${name} ${dir} ${id} ${profiles} ${extra}`, REMOTE, opts)

/** Sends files of this commit (as git has them, whatever this copy's line endings are) into a folder over there. */
function send(to, paths) {
  const tar = spawn('git', ['-c', 'core.autocrlf=false', 'archive', '--format=tar', 'HEAD', '--', ...paths], { cwd: HERE, windowsHide: true })
  return ssh(`S=; [ "$(id -u)" = 0 ] || S='sudo -n'; $S tar -xz --no-same-owner -C ${to}`, tar.stdout.pipe(createGzip({ level: 1 })))
}

/* ----------------------------------------------------------------------------------------------- the way back */

if (args.includes('--back')) {
  const r = await phase('back', '-', args.includes('--with-data') ? 'with-data' : '')
  process.exit(r.ok ? 0 : 1)
}

const commit = git(HERE, 'rev-parse', '--short=9', 'HEAD')
if (git(HERE, 'status', '--porcelain', '--untracked-files=no')) stop('В этой копии есть незакоммиченные правки. Выкладывается только коммит.')

/* ---------------------------------------------------------------------------------------- 1. build and rehearse */

if (!args.includes('--go')) {
  say('1. Проверка форка на этом компьютере.')
  const check = await node(HERE, ['scripts/fork/check.mjs'])
  if (!check.ok) stop(tail(check.out, 25), '\nВыкладывать нельзя.')
  const d = new Date(), id = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${commit}`
  say(`2. Исходники ${commit} на сервер, в отдельную папку.`)
  if (!(await phase('open', id)).ok) stop('Не получилось.')
  if (!(await send(dir + '-next', ['api', 'frontend', 'web', 'integration', 'scripts', 'docs/telegram', 'compose.telegram.yml', '.dockerignore', 'package.json', 'LICENSE', 'NOTICE.md', 'NOTICE.fork.md', 'UPSTREAM.md', ':(exclude)frontend/ios', ':(exclude)frontend/android']))
    .ok) stop('Исходники не дошли.')
  // 200 MB of pictures: only when they differ from what is there, compared by content.
  const media = git(HERE, 'ls-tree', '-r', 'HEAD', 'catalogue/media').split('\n').map(l => l.split('\t')).map(([m, p]) => m.split(' ')[2] + ' ' + p.slice('catalogue/media/'.length))
  const hash = createHash('sha256').update(media.sort().join('\n')).digest('hex')
  const same = await phase('media', id, hash)
  if (same.code === 3) { say('   Картинки упражнений изменились, загружаю их.'); if (!(await send(dir + '-next', ['catalogue/media'])).ok) stop('Картинки не дошли.') } else if (!same.ok) stop('Не получилось.')
  say('3. Сборка образов на сервере, около полутора минут. Приложение работает.')
  if (!(await phase('build', id)).ok) stop('Сборка не удалась. На сервере ничего не поменялось.')
  say('4. Репетиция на копии данных, без выхода в интернет.')
  if (!(await phase('rehearse', id)).ok) stop('Репетиция не прошла. На сервере ничего не поменялось.')
  say('\nВсё готово. Переключить: npm run fork:deploy -- --go (приложение будет недоступно несколько секунд).')
  process.exit(0)
}

/* ------------------------------------------------------------------------------------------------- 2. switch */

const ready = (await phase('ready', '-', '', { quiet: true })).out.match(/^READY (\S+) (\S+)$/m)
if (!ready) stop('Сначала подготовка: npm run fork:deploy')
const [, id, origin] = ready
if (!id.endsWith('-' + commit)) stop(`На сервере подготовлен другой коммит (${id}), здесь ${commit}. Повторите подготовку: npm run fork:deploy`)
const switched = await phase('switch', id)
if (switched.code === 255) stop(`\nСвязь с сервером прервалась. Переключение там идёт дальше само и кончится новой версией или прежней.\nЧерез три минуты откройте ${origin}: какая версия стоит, видно внизу настроек. Вернуть прежнюю: npm run fork:deploy -- --back`)
if (!switched.ok) process.exit(1)

say('Проверка снаружи.')
const get = async path => { try { const r = await fetch(origin + path, { signal: AbortSignal.timeout(15000) }); return { status: r.status, text: await r.text() } } catch (e) { return { status: 0, text: String(e.cause || e) } } }
const health = await get('/api/health'), page = await get('/'), data = await get('/api/data')
const script = page.text.match(/assets\/index-[\w-]+\.js/)?.[0], app = script ? await get('/' + script) : { text: '' }
const checks = [['Сервер отвечает', /"ok":true/.test(health.text)], ['Открывается новая версия', app.text.includes('telegram-' + id)], ['Без входа данные закрыты', data.status === 401]]
for (const [name, ok] of checks) say(`   ${ok ? '✓' : '✗'} ${name}`)
if (!checks.every(c => c[1])) stop('\nСнаружи что-то не так. Вернуть прежнюю версию: npm run fork:deploy -- --back')
say(`\nСтоит версия telegram-${id}. Откройте Mini App в Telegram на телефоне один раз: вход и клавиатуру отсюда не проверить.\nВернуть прежнюю: npm run fork:deploy -- --back`)
