#!/usr/bin/env node
// Brings a release of openGym into the fork: `npm run fork:merge` (the newest) or `npm run fork:merge -- v1.5.0`.
//
// Everything happens in a folder and a branch of its own (merge/<release>), so the copy it is started from and the
// deployed version stay as they are. The same command again goes on from where it stopped: after a conflict was
// resolved, or after something red was repaired. The guide for people: docs/telegram/UPDATING.md.
//
// Of the failing tests it names only what is ours: each one is tried once more alone (some of openGym's depend on the
// clock or on a quiet machine), and what still fails is tried on openGym's own untouched release.
//
//   --from=<branch>  what to merge into (the branch this copy is on)     --no-fetch  the tags that are here already
//   --dir=<folder>   where the folders go (~/zhimolost-merge)            --done      remove the folders of a release
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { GUIDE, HERE, HOOKS, VITEST, baseTag, git, node, npm, tail, tryGit } from './lib.mjs'

const args = process.argv.slice(2)
const option = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const flag = name => args.includes('--' + name)
const say = (...x) => console.log(...x)
const stop = (...x) => { say(...x); process.exit(1) }
const parts = v => v.slice(1).split('.').map(Number)
const byAge = (a, b) => { const [x, y] = [parts(a), parts(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] }

/* ---------------------------------------------------------------------------------------- 1. which release */

if (!tryGit(HERE, 'remote', 'get-url', 'upstream')) git(HERE, 'remote', 'add', 'upstream', 'https://github.com/DuarteSantos8/openGym.git')
if (!flag('no-fetch')) git(HERE, 'fetch', '--quiet', '--tags', 'upstream')
const releases = git(HERE, 'tag', '--list', 'v[0-9]*').split('\n').filter(t => /^v\d+\.\d+\.\d+$/.test(t)).sort(byAge)
const tag = args.find(a => !a.startsWith('--')) || releases.at(-1)
if (!tryGit(HERE, 'rev-parse', '-q', '--verify', tag + '^{commit}')) stop(`Нет такого релиза: ${tag}. Последние: ${releases.slice(-5).join(', ')}.`)

const root = resolve(option('dir') || join(homedir(), 'zhimolost-merge'))
const dir = join(root, tag), clean = join(root, tag + '-openGym'), branch = 'merge/' + tag
if (flag('done')) {
  for (const d of [dir, clean]) {
    if (!existsSync(d)) continue
    // git gives up on a file Windows still holds; then the rest goes the slow way, with a few tries.
    if (tryGit(HERE, 'worktree', 'remove', '--force', d) === null) {
      try { rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }) } catch { stop(`Папка ${d} занята другой программой. Закройте её и повторите команду.`) }
      git(HERE, 'worktree', 'prune')
    }
    say('Убрана папка ' + d)
  }
  process.exit(0)
}

/* ------------------------------------------------------------------------------ 2. a folder, and the merge */

if (!existsSync(dir)) {
  const from = option('from') || git(HERE, 'rev-parse', '--abbrev-ref', 'HEAD')
  const have = tryGit(HERE, 'describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', from)
  if (tryGit(HERE, 'merge-base', '--is-ancestor', tag, from) !== null) { say(`openGym ${tag} уже в ветке ${from}, обновлять нечего.`); process.exit(0) }
  const dirty = git(HERE, 'status', '--porcelain', '--untracked-files=no')
  if (dirty && !option('from')) stop('Сначала закоммитьте или уберите правки в этой копии:\n' + dirty)
  say(`1. Стоит openGym ${have}, ставим ${tag}. Папка ${dir}, ветка ${branch}.`)
  mkdirSync(root, { recursive: true })
  const known = tryGit(HERE, 'rev-parse', '-q', '--verify', 'refs/heads/' + branch)
  git(HERE, 'worktree', 'add', '--no-checkout', ...(known ? [dir, branch] : ['-b', branch, dir, from]))
  tryGit(dir, 'sparse-checkout', 'disable')
  git(dir, 'reset', '--hard', '--quiet')
  tryGit(dir, '-c', 'rerere.enabled=true', '-c', 'rerere.autoupdate=true', 'merge', '--no-commit', '--no-ff', tag)
} else say(`1. Продолжаю в ${dir}.`)

// A file without a conflict marker left in it counts as resolved.
const unmerged = () => git(dir, 'diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean)
for (const f of unmerged()) {
  if (existsSync(join(dir, f)) && !/^(<{7}|>{7}) /m.test(readFileSync(join(dir, f), 'utf8'))) git(dir, '-c', 'rerere.enabled=true', 'add', f)
}
const left = unmerged()
if (left.length) {
  say(`2. Конфликты, их надо решить руками (файлов: ${left.length}).`)
  for (const f of left) {
    const text = existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : ''
    const blocks = [...text.matchAll(/^<{7}[^\n]*\n([\s\S]*?)^={7}\n([\s\S]*?)^>{7}[^\n]*$/gm)]
    if (!blocks.length) say(`\n   ${f}: файл удалён с одной стороны. Оставить: git add, убрать: git rm.`)
    for (const m of blocks) {
      const show = part => part.trimEnd().split('\n').slice(0, 15).map(l => '       ' + l.trim()).join('\n')
      say(`\n   ${f}, строка ${text.slice(0, m.index).split('\n').length}\n     у нас:\n${show(m[1])}\n     у openGym:\n${show(m[2])}`)
    }
  }
  stop(`\nВ папке ${dir} оставьте текст openGym и впишите в него нашу вставку, метки <<<<<<< ======= >>>>>>> уберите.`
    + `\nПотом запустите ту же команду ещё раз. Подробно: ${GUIDE}, «Если конфликт».`)
}
say('2. Слияние без открытых конфликтов.')

/* ------------------------------------------------------------------------------------------ 3. the checks */

const install = (where, dirs) => Promise.all(dirs.filter(d => !existsSync(join(where, d, 'node_modules'))).map(async d => {
  const r = await npm(join(where, d), 'ci --ignore-scripts --no-audit --no-fund')
  if (!r.ok) stop(`Не установились пакеты в ${join(where, d)}:\n${tail(r.out)}`)
}))
await install(dir, ['.', 'api', 'frontend'])

// openGym's own release, untouched, for the tests that fail in both. On Windows some always do, so it is made ready
// while the others run.
let making = null
const makeClean = () => (making ??= (async () => {
  if (!existsSync(clean)) {
    git(HERE, 'worktree', 'add', '--no-checkout', '--detach', clean, tag)
    tryGit(clean, 'sparse-checkout', 'disable')
    git(clean, 'reset', '--hard', '--quiet')
  }
  await install(clean, ['api', 'frontend'])
})())

const red = []
const step = async (name, job, lines = 40) => {
  const r = await job
  say(`   ${r.ok ? '✓' : '✗'} ${name} (${r.sec} с)`)
  if (!r.ok) { red.push(name); say(tail(r.out, lines)) }
}
const fe = join(dir, 'frontend'), be = join(dir, 'api')
say('3. Проверки.')
await step('Форк: хуки, свои тесты, сборка', node(dir, ['scripts/fork/check.mjs']), 80)
const rest = Promise.all([
  step('Типы', npm(fe, 'run typecheck')),
  step('Переводы', node(fe, ['scripts/check-locales.mjs'])),
  step('Новые строки есть во всех языках', node(fe, ['scripts/check-source-strings.mjs', '--strict'])),
  step('Каталог упражнений', node(dir, ['scripts/catalogue/build.mjs', '--check'])),
  step('Картинки не больше 180 px (лицензия)', node(dir, ['scripts/catalogue/check-media.mjs'])),
  step('Описание API', node(dir, ['scripts/build-api-docs.mjs', '--check'])),
])

/* ------------------------------------------------------------------- 4. the whole of openGym's own tests */

const out = join(dir, '.cache')
mkdirSync(out, { recursive: true })

/** vitest over `files` (none: everything but the fork's): ['file › test'] that failed. */
async function app(where, extra, name) {
  const report = join(out, name + '.json')
  await node(join(where, 'frontend'), [VITEST, 'run', ...extra, '--reporter=json', '--outputFile=' + report])
  const found = []
  for (const f of JSON.parse(readFileSync(report, 'utf8')).testResults) {
    const file = f.name.replaceAll('\\', '/').split('/frontend/')[1]
    const bad = f.assertionResults.filter(a => a.status === 'failed').map(a => a.fullName)
    if (f.status === 'failed') for (const t of bad.length ? bad : ['файл не запустился']) found.push(file + ' › ' + t)
  }
  return found
}
/** node --test over `files`: ['file › test'] that failed. */
async function server(where, files, together) {
  const r = await node(join(where, 'api'), ['--test', '--test-reporter=tap', '--test-concurrency=' + together, ...files])
  const found = [], lines = r.out.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*not ok \d+ - (.*)$/)
    if (!m) continue
    const about = lines.slice(i, i + 8).join('\n')
    const file = about.match(/location: '(.+?):\d+:\d+'/)?.[1].replaceAll('\\\\', '/').replaceAll('\\', '/').split('/api/').at(-1)
    if (file && !/type: 'suite'|\d+ subtests? failed/.test(about)) found.push(file + ' › ' + m[1])
  }
  return found
}
const filesOf = list => [...new Set(list.map(x => x.split(' › ')[0]))]
const again = async (where, list, name) => {
  const a = filesOf(list).filter(f => f.startsWith('src/')), s = filesOf(list).filter(f => f.startsWith('test/'))
  return [...(a.length ? await app(where, [...a, '--maxWorkers=2'], name) : []), ...(s.length ? await server(where, s, 1) : [])]
}

// The code of the last run in which nothing of ours failed: a change of the documents alone needs no second run.
const mark = join(out, 'green.txt')
const code = createHash('sha256').update(git(dir, 'diff', '--binary', tag, '--', '.', ':!docs', ':!*.md')).digest('hex')
if (existsSync(mark) && readFileSync(mark, 'utf8') === code) say('4. Код с прошлого прогона не менялся, все тесты openGym тогда прошли.')
else {
  say('4. Все тесты openGym на нашем коде, около двух минут.')
  const theirs = readdirSync(join(be, 'test')).filter(f => f.endsWith('.test.js')).map(f => 'test/' + f)
    .filter(f => tryGit(dir, 'cat-file', '-e', `${tag}:api/${f}`) !== null)
  if (process.platform === 'win32') makeClean()
  let fails = (await Promise.all([
    ...[1, 2, 3].map(i => app(dir, [`--shard=${i}/3`, '--exclude', 'src/fork/**', '--maxWorkers=3'], 'app' + i)),
    server(dir, theirs, 6),
  ])).flat()
  if (fails.length) {
    const second = await again(dir, fails, 'again')
    const shaky = fails.filter(f => !second.includes(f))
    if (shaky.length) say(`   Со второго раза прошли (${shaky.length}), это не поломка.`)
    fails = second
  }
  let ours = []
  if (fails.length) {
    await makeClean()
    const same = await again(clean, fails, 'clean')
    ours = fails.filter(f => !same.includes(f))
    say(`   У чистого openGym на этом компьютере падает то же самое: ${fails.length - ours.length}.`)
  }
  if (ours.length) { red.push('тесты openGym'); say('   ✗ Только у нас:\n' + ours.map(f => '     ' + f).join('\n')) }
  else { say('   ✓ Новых падений нет.'); writeFileSync(mark, code) }
}
await rest

/* -------------------------------------------------------------------------------------------- 5. the end */

if (red.length) stop(`\nНе готово: ${red.join(', ')}.\nПоправьте в папке ${dir} и запустите ту же команду ещё раз. Подсказки: ${GUIDE}.`)
if (tryGit(dir, 'rev-parse', '-q', '--verify', 'MERGE_HEAD')) {
  git(dir, 'add', '-A')
  git(dir, '-c', 'rerere.enabled=true', 'commit', '-q', '-m', `merge: openGym ${tag}`)
} else if (git(dir, 'status', '--porcelain')) stop(`\nПроверки прошли, но в ${dir} есть незакоммиченные правки. Закоммитьте их.`)
say(`\nГотово: openGym ${baseTag(dir)} в ветке ${branch}, коммит ${git(dir, 'rev-parse', '--short', 'HEAD')}.`)
say(`Список хуков: ${HOOKS}. Дальше: ${GUIDE}, «Выложить».`)
