/* The fork's name and look, laid over openGym's files while the app is built.

   The files themselves stay openGym's, so a merge has nothing to resolve in them. Each replacement below has to find
   its text the stated number of times: when openGym rewrites one of these lines the build stops and says which, and
   skin.test.js says so before that. Only names, pictures and file names belong here. Anything that makes the app
   behave differently is ordinary code in src/fork/, called from a visible one-line hook.

   Under vitest none of it happens by itself: openGym's own tests check openGym's words, on openGym's code. A test of
   ours asks for a file as the build makes it with `?skin` after its name (skin.test.js). */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const NAME = 'Жимолость'
export const FILES = 'zhimolost'   // the name in downloaded files: Latin, so every phone keeps it readable
const DESCRIPTION = 'Дневник тренировок и прогресса'

const SRC = fileURLToPath(new URL('../../', import.meta.url)).replaceAll('\\', '/')
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

/** src/<file>: [text of openGym, text of the fork, how many times it is there (1)]. */
export const PATCHES = {
  // The name in every translated sentence ("openGym" becomes ours, web addresses and file names stay).
  'lib/i18n-core.ts': [
    ["import type { Exercise,", "import { brandText } from '../fork/brand.js'\nimport type { Exercise,"],
    ["  for (let i = 0; i < args.length; i++) v = v.replaceAll('{' + i + '}', args[i] as string)\n  return v\n}\n\n/* ---",
      "  v = brandText(v) as string\n  for (let i = 0; i < args.length; i++) v = v.replaceAll('{' + i + '}', args[i] as string)\n  return v\n}\n\n/* ---"],
    ['      let v = form\n      const args = [n, ...rest]', '      let v = brandText(form) as string\n      const args = [n, ...rest]'],
  ],
  'lib/card-draw.js': [
    ["import { inkIn } from './accent.js'", "import { inkIn } from './accent.js'\nimport { drawOurBrand } from '../fork/card-brand.js'"],
    ["family, size = 40, badge: forceBadge = false }) {\n", "family, size = 40, badge: forceBadge = false }) {\n  return drawOurBrand(ctx, { x, y, colors, family, size, badge: forceBadge })\n"],
    ['size * 3.6', 'size * 5.6'],   // the width the longer name takes on its badge
  ],
  'views/Home.jsx': [["user.name) : 'openGym'}", `user.name) : '${NAME}'}`]],
  'views/Settings.jsx': [
    ['>openGym v{__APP_VERSION__}<', `>${NAME} v{__APP_VERSION__}<`],
    ["'opengym-backup-'", `'${FILES}-backup-'`, 2],
  ],
  'views/Admin.jsx': [['`opengym-${u.name', `\`${FILES}-\${u.name`]],
  'sheets.jsx': [["'opengym-plan-'", `'${FILES}-plan-'`]],
  'components/RoutineShare.jsx': [["'opengym-routine-'", `'${FILES}-routine-'`]],
  'components/ServerSync.jsx': [["'opengym-kept-'", `'${FILES}-kept-'`]],
  'components/ShareWorkout.jsx': [['`opengym-workout-', `\`${FILES}-workout-`], ["w.name || 'openGym'", `w.name || '${NAME}'`]],
  'lib/backup-media.js': [['const README = `openGym backup', `const README = \`${NAME} backup`], ['bring it back: openGym ->', `bring it back: ${NAME} ->`]],
  'lib/fit-export.js': [
    ["'openGym', 16]", `'${NAME}', 32]`],   // two bytes a letter in UTF-8, and the zero at the end
    ["'opengym-workout.fit'", `'${FILES}-workout.fit'`], ['`opengym-${d.getFullYear()}', `\`${FILES}-\${d.getFullYear()}`],
  ],
}

/** Modules put in place of openGym's own. */
export const SWAPPED = { 'components/BrandLogo.jsx': 'fork/BrandLogo.jsx' }

const COULD_NOT = 'could not start on this browser.'
export const HTML = [
  // Only the app's own scripts: a blocked third-party one (Cloudflare's analytics beacon, which the policy refuses)
  // is no reason to say the app could not start.
  [`if (t && t.tagName === 'SCRIPT') return fail(`, `if (t && t.tagName === 'SCRIPT' && t.src && t.src.indexOf(location.origin + '/') !== 0) return;\n      if (t && t.tagName === 'SCRIPT') return fail(`],
  [`'openGym ${COULD_NOT}'`, `'${NAME} ${COULD_NOT}'`, 3],
  [`'openGym is taking too long to start.'`, `'${NAME} is taking too long to start.'`],
  ['<title>openGym</title>', `<title>${NAME}</title>`],
  ['name="apple-mobile-web-app-title" content="openGym"', `name="apple-mobile-web-app-title" content="${NAME}"`],
]
const BOOT = /<!-- The boot screen:[\s\S]*?(?=<div id="root">)/

const count = (text, part) => text.split(part).length - 1

/** `text` with the replacements made, or an error that names the file and the line openGym has changed. */
export function patched(name, text, list) {
  let out = text.replaceAll('\r\n', '\n')
  for (const [from, to, times = 1] of list) {
    const found = count(out, from)
    if (found !== times) throw new Error(`fork skin: ${name} has ${found} of the expected ${times} «${from.trim().split('\n')[0]}». openGym changed that line: update src/fork/skin/plugin.js (docs/telegram/UPDATING.md).`)
    out = out.split(from).join(to)
  }
  return out
}

export function skinHtml(html) {
  const out = patched('index.html', html, HTML)
  if (!BOOT.test(out)) throw new Error('fork skin: index.html has no boot screen where it was. Update src/fork/skin/plugin.js.')
  return out.replace(BOOT, () => read('boot.html'))
}

const inSrc = id => { const p = id.split('?')[0].replaceAll('\\', '/'); return p.startsWith(SRC) ? p.slice(SRC.length) : null }

const skinned = (code, id) => {
  const file = inSrc(id)
  return file && PATCHES[file] ? { code: patched(file, code, PATCHES[file]), map: null } : null
}

/** The Vite plugins of the fork (frontend/vite.config.js). */
export function forkSkin({ testing = !!process.env.VITEST } = {}) {
  if (testing) return [{ name: 'fork-skin', enforce: 'pre', transform: (code, id) => (id.endsWith('?skin') ? skinned(code, id) : null) }]
  process.env.VITE_APP_NAME = NAME   // read by src/fork/brand.js
  const met = new Set()
  let out = null
  return [{
    name: 'fork-skin',
    enforce: 'pre',
    // A tunnel to the dev server (integration/LOCAL_DEV.md) has a generated host name. The one in .env is let in by
    // name instead of switching off Vite's check of the Host header.
    config: () => (process.env.APP_HOST ? { server: { allowedHosts: [process.env.APP_HOST] } } : {}),
    configResolved(c) { if (c.command === 'build') out = resolve(c.root, c.build.outDir) },
    async resolveId(source, importer, opts) {
      if (!importer || !Object.keys(SWAPPED).some(f => source.endsWith(f.split('/').pop()))) return null
      const found = await this.resolve(source, importer, { ...opts, skipSelf: true })
      const ours = found && SWAPPED[inSrc(found.id)]
      return ours ? SRC + ours : null
    },
    transform(code, id) {
      const done = skinned(code, id)
      if (done) met.add(inSrc(id))
      return done
    },
    buildEnd(err) {
      const left = err || !out ? [] : Object.keys(PATCHES).filter(f => !met.has(f))
      if (left.length) this.error(`fork skin: not in the build any more: ${left.join(', ')}. openGym moved it: update src/fork/skin/plugin.js.`)
    },
    transformIndexHtml: { order: 'pre', handler: skinHtml },
    closeBundle() {
      const file = out && join(out, 'manifest.json')
      if (!file || !existsSync(file)) return
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), name: NAME, short_name: NAME, description: DESCRIPTION }, null, 2) + '\n')
      const sw = join(out, 'sw.js')
      writeFileSync(sw, patched('sw.js', readFileSync(sw, 'utf8'), [["data.title || 'openGym'", `data.title || '${NAME}'`]]))
    },
  }]
}
