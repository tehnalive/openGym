// Shared by check.mjs and merge.mjs: git, running things side by side, and what our files say about openGym's.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const HERE = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const HOOKS = 'docs/telegram/hooks.txt'
export const GUIDE = 'docs/telegram/UPDATING.md'

/** git, its output without the last newline. Throws with git's own words. */
export function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'core.quotepath=off', ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.status !== 0) throw Object.assign(new Error((r.stderr || r.stdout || 'git ' + args.join(' ')).trim()), { out: r.stdout || '' })
  return r.stdout.replace(/\s+$/, '')
}
export const tryGit = (cwd, ...args) => { try { return git(cwd, ...args) } catch { return null } }

/** The release of openGym this copy stands on; while a merge is open, the one being merged. */
export function baseTag(cwd) {
  const head = tryGit(cwd, 'rev-parse', '-q', '--verify', 'MERGE_HEAD') ? 'MERGE_HEAD' : 'HEAD'
  return tryGit(cwd, 'describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', head)
}

/** Runs one program without a shell and keeps what it said. */
export function run(cwd, cmd, args, { env } = {}) {
  const t0 = Date.now()
  return new Promise(done => {
    let out = ''
    const p = spawn(cmd, args, { cwd, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...env }, windowsHide: true })
    p.stdout.on('data', d => { out += d })
    p.stderr.on('data', d => { out += d })
    p.on('error', e => done({ ok: false, code: -1, out: out + e.message, sec: 0 }))
    p.on('close', code => done({ ok: code === 0, code, out, sec: Math.round((Date.now() - t0) / 1000) }))
  })
}
export const node = (cwd, args, opts) => run(cwd, process.execPath, args, opts)
/** npm is a .cmd on Windows, which only a shell can start. The arguments are fixed words of ours. */
export const npm = (cwd, words) => (process.platform === 'win32' ? run(cwd, 'cmd.exe', ['/d', '/s', '/c', 'npm ' + words]) : run(cwd, 'npm', words.split(' ')))

export const VITEST = 'node_modules/vitest/vitest.mjs'
export const VITE = 'node_modules/vite/bin/vite.js'

/* ------------------------------------------------------------------------------------------------- the hooks */

const GENERATED = /(^|\/)package-lock\.json$/

/** What stands in openGym's files that is not openGym's: { hooks: Map(file → ['+ line', '- line']), own: [files] }.
 *  Reads the files on disk, so it works in the middle of a merge too. */
export function readHooks(cwd, tag) {
  const hooks = new Map()
  let file = null
  for (const l of git(cwd, 'diff', '--no-renames', '--no-color', '--no-ext-diff', '-U0', '--diff-filter=MDT', tag, '--').split('\n')) {
    if (l.startsWith('diff --git ')) { file = l.slice(l.lastIndexOf(' b/') + 3); hooks.set(file, []); continue }
    if (!/^[+-]/.test(l) || /^(--- (a\/|\/dev\/null)|\+\+\+ (b\/|\/dev\/null))/.test(l) || GENERATED.test(file)) continue
    const text = l.slice(1).trim()
    if (text) hooks.get(file).push(l[0] + ' ' + text)
  }
  // Files openGym does not have. In the fork's own folders they need no list; anywhere else each is named.
  const own = git(cwd, 'diff', '--no-renames', '--name-only', '--diff-filter=A', tag, '--').split('\n').filter(Boolean)
  const left = own.filter(f => !/^(api\/fork|frontend\/src\/fork|docs\/telegram|integration|scripts\/fork|designs)\//.test(f))
  return { hooks, own: left, tests: own.filter(f => /^api\/test\/.*\.test\.js$/.test(f)).map(f => f.slice(4)) }
}

export function writeHooks({ hooks, own }, tag) {
  const out = ['# Что форк меняет в файлах openGym (сверено с ' + tag + ').',
    '# Пишет `npm run fork:check -- --update`, сверяет `npm run fork:check`. Зачем нужна каждая строка: FORK_PATCHES.md.', '']
  for (const [f, lines] of [...hooks].sort(([a], [b]) => (a < b ? -1 : 1))) out.push(f, ...lines.map(l => '  ' + l), '')
  out.push('# Свои файлы вне папок форка', '', ...own.sort(), '')
  return out.join('\n')
}

export function parseHooks(text) {
  const hooks = new Map(), own = []
  let file = null, mine = false
  for (const l of text.replaceAll('\r\n', '\n').split('\n')) {
    if (l.startsWith('# Свои файлы')) { mine = true; file = null; continue }
    if (!l.trim() || l.startsWith('#')) continue
    if (l.startsWith('  ')) hooks.get(file).push(l.slice(2))
    else if (mine) own.push(l)
    else hooks.set(file = l, [])
  }
  return { hooks, own }
}

export const listedHooks = cwd => (existsSync(join(cwd, HOOKS)) ? parseHooks(readFileSync(join(cwd, HOOKS), 'utf8')) : null)

const minus = (a, b) => { const left = [...b]; return a.filter(x => { const i = left.indexOf(x); if (i < 0) return true; left.splice(i, 1); return false }) }

/** Words for every difference between the list and the files; empty when they agree. */
export function compareHooks(listed, found) {
  const say = []
  for (const f of [...new Set([...listed.hooks.keys(), ...found.hooks.keys()])].sort()) {
    const was = listed.hooks.get(f) || [], is = found.hooks.get(f) || []
    const lost = minus(was, is), extra = minus(is, was)
    if (listed.hooks.has(f) !== found.hooks.has(f) || lost.length || extra.length) {
      say.push(f, ...lost.map(l => '   пропало:   ' + l), ...extra.map(l => '   появилось: ' + l))
    }
  }
  for (const f of minus(listed.own, found.own)) say.push('   пропал свой файл: ' + f)
  for (const f of minus(found.own, listed.own)) say.push('   новый файл вне папок форка: ' + f)
  return say
}

/** The end of what a program said; of node's test runner only the failures, which it lists last. */
export function tail(text, n = 40) {
  const at = text.lastIndexOf('failing tests:')
  return (at < 0 ? text : text.slice(at)).trimEnd().split('\n').slice(-n).join('\n')
}
