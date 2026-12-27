#!/usr/bin/env node
// Is the fork whole? Run after every update of openGym and before every deploy: `npm run fork:check`.
//
//   1. The hooks. openGym's files carry only a few lines of ours, and docs/telegram/hooks.txt is the list of them. What
//      is in the files now is compared with it both ways: a line that is gone is red, and so is one nobody wrote down.
//   2. The fork's own tests: the app (frontend/src/fork), the server (its files in api/test) and the bot. With them go
//      openGym's tests that read every screen in src: its rules for rows, charts, glyphs and dates hold for ours too.
//   3. The build, which lays the fork's name and look over openGym's files and stops when one of those lines has moved.
//
// `npm run fork:check -- --update` writes the list anew: after reading the difference, and with the reason of every new
// line in docs/telegram/FORK_PATCHES.md. `--hooks` does only the first part (a second, needs no node_modules).
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { GUIDE, HERE, HOOKS, VITE, VITEST, baseTag, compareHooks, listedHooks, node, readHooks, tail, writeHooks } from './lib.mjs'

const flag = name => process.argv.includes('--' + name)
const failed = []
const tag = baseTag(HERE)
if (!tag) {
  console.log('Не вижу тегов openGym. Выполните: git fetch upstream --tags')
  process.exit(1)
}
const found = readHooks(HERE, tag)

if (flag('update')) {
  writeFileSync(join(HERE, HOOKS), writeHooks(found, tag))
  console.log(`${HOOKS} записан заново: ${found.hooks.size} файлов openGym с нашими строками.`)
  process.exit(0)
}

const listed = listedHooks(HERE)
const diff = listed ? compareHooks(listed, found) : [`нет файла ${HOOKS}`]
if (diff.length) {
  failed.push('хуки')
  console.log(`✗ Хуки не совпадают со списком ${HOOKS} (сверка с ${tag}):\n${diff.join('\n')}`)
  console.log('  Пропало случайно: верните строку. Поменялось нарочно: npm run fork:check -- --update и причина в FORK_PATCHES.md.')
} else console.log(`✓ Хуки на месте: ${found.hooks.size} файлов openGym, сверено с ${tag}`)

if (!flag('hooks')) {
  const missing = [['frontend', VITEST], ['api', 'node_modules']].filter(([d, f]) => !existsSync(join(HERE, d, f))).map(([d]) => d)
  if (missing.length) {
    console.log(`✗ Нет зависимостей. Выполните: ${missing.map(d => `npm --prefix ${d} ci`).join(' && ')}`)
    process.exit(1)
  }
  const readsAll = ['design-review.test.js', 'components/BodyMap.test.jsx', 'components/Glyph.test.jsx', 'components/LineChart.test.jsx', 'lib/empty-placeholder.test.js',
    'lib/i18n-plural.test.js', 'lib/ios-shake-undo.test.js', 'lib/streak-rule.test.js', 'lib/workout-at.test.js'].map(f => 'src/' + f).filter(f => existsSync(join(HERE, 'frontend', f)))
  const bot = readdirSync(join(HERE, 'integration')).filter(f => f.endsWith('.test.mjs')).map(f => 'integration/' + f)
  const jobs = [
    // The four jobs share the computer, so a test may wait longer for its turn than when it runs alone.
    ['Тесты приложения', node(join(HERE, 'frontend'), [VITEST, 'run', 'src/fork', ...readsAll, '--maxWorkers=50%', '--testTimeout=60000', '--hookTimeout=60000'])],
    ['Тесты сервера', node(join(HERE, 'api'), ['--test', '--test-concurrency=6', ...found.tests, 'test/openapi-routes.test.js'])],
    ['Тесты бота', node(HERE, ['--test', ...bot])],
    ['Сборка с именем и видом форка', node(join(HERE, 'frontend'), [VITE, 'build', '--logLevel', 'warn'])],
  ]
  await Promise.all(jobs.map(async ([name, job]) => {
    const r = await job
    console.log(`${r.ok ? '✓' : '✗'} ${name} (${r.sec} с)`)
    if (!r.ok) { failed.push(name.toLowerCase()); console.log(tail(r.out, 60)) }
  }))
}

console.log(failed.length ? `\nНЕЛЬЗЯ ВЫКЛАДЫВАТЬ: ${failed.join(', ')}. Что делать: ${GUIDE}.` : '\nФорк цел.')
process.exit(failed.length ? 1 : 0)
