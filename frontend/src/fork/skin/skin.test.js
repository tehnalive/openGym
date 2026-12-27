// The fork's name and look over openGym's files (plugin.js). Red here after an update means openGym rewrote a line the
// skin replaces: the message names it, and the way out is docs/telegram/UPDATING.md.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FILES, HTML, NAME, PATCHES, SWAPPED, forkSkin, patched, skinHtml } from './plugin.js'

const repo = p => readFileSync(new URL('../../../../' + p, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const src = f => new URL('../../' + f, import.meta.url)

beforeEach(() => { vi.resetModules(); vi.stubEnv('VITE_APP_NAME', NAME) })
afterEach(() => vi.unstubAllEnvs())

describe('the replacements still fit the files of openGym', () => {
  it.each(Object.keys(PATCHES))('%s', file => {
    const text = readFileSync(src(file), 'utf8')
    expect(patched(file, text, PATCHES[file])).not.toBe(text.replaceAll('\r\n', '\n'))
  })
  it('a line that is gone stops with the name of the file, not with a page that is half ours', () => {
    expect(() => patched('views/Home.jsx', 'something else', PATCHES['views/Home.jsx'])).toThrow(/views\/Home\.jsx.*UPDATING\.md/s)
  })
  it.each(Object.entries(SWAPPED))('%s is still there to be replaced', (theirs, ours) => {
    expect(existsSync(src(theirs)) && existsSync(src(ours))).toBe(true)
  })
})

describe('the name in the app', () => {
  it('is in every translated sentence and in the English fallbacks, and never in what a person wrote', async () => {
    const { t, tn, _setLangState } = await import('../../lib/i18n-core.ts?skin')
    const { default: ru } = await import('../../locales/ru.js')
    _setLangState('ru', ru, null, null)
    expect(t('Made with openGym')).toBe('Сделано в Жимолости')
    expect(t('Reload openGym')).not.toContain('openGym')
    expect(t('New fallback for openGym')).toBe('New fallback for ' + NAME)
    expect(t('Hi {0}', 'openGym')).toContain('openGym')
    expect(t('Documents/openGym and https://opengym.ch are paths')).toBe('Documents/openGym and https://opengym.ch are paths')
    expect(tn).toBeTypeOf('function')
    _setLangState('en', {}, null, null)
  })
  it('is in the files a person downloads', async () => {
    const { fitFileName } = await import('../../lib/fit-export.js?skin')
    expect(fitFileName({ start: new Date(2026, 9, 9, 18, 5).getTime() })).toBe(FILES + '-2026-10-09-1805.fit')
    expect(fitFileName({})).toBe(FILES + '-workout.fit')
  })
  it('is on the share card, on a badge wide enough for it', async () => {
    const { drawBrand } = await import('../../lib/card-draw.js?skin')
    const said = []
    const ctx = new Proxy({ measureText: s => ({ width: s.length * 20 }), fillText: s => said.push(s) }, { get: (o, k) => o[k] ?? (() => {}), set: () => true })
    drawBrand(ctx, { x: 0, y: 0, colors: { bg: '#101010', acc: '#a855f7' }, family: 'Inter' })
    expect(said).toEqual([NAME])
  })
})

describe('the start page', () => {
  const html = skinHtml(repo('frontend/index.html'))
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1])

  it('has the name and the boot screen of the fork', () => {
    expect(html).toContain(`<title>${NAME}</title>`)
    expect(html).toContain('src="boot-mascot.webp"')
    expect(existsSync(new URL('../../../public/boot-mascot.webp', import.meta.url))).toBe(true)
    expect(html.replace(/https?:\S+|<!--[\s\S]*?-->/g, '')).not.toContain('openGym')
    expect(HTML.length).toBeGreaterThan(3)
  })

  // The watchdog says "could not start" when a script of the app fails. Cloudflare adds an analytics beacon that the
  // policy refuses, and that alone used to put this screen up for a moment on every launch.
  const boot = () => {
    const listeners = {}
    const b = { className: '', getAttribute: () => null, removeAttribute() {}, setAttribute() {}, appendChild() {}, set innerHTML(v) {} }
    const doc = { getElementById: () => b, readyState: 'complete', createElement: () => ({ appendChild() {}, setAttribute() {} }) }
    new Function('window', 'document', 'location', 'navigator', 'setTimeout', inline.find(s => s.includes("addEventListener('error'")))(
      { addEventListener: (type, fn) => { listeners[type] = fn } }, doc, { origin: 'https://gym.example.test' }, { userAgent: 'test' }, () => 0)
    return { failed: from => { listeners.error({ target: { tagName: 'SCRIPT', src: from } }); return b.className === 'fail' } }
  }
  it('ignores a blocked script of somebody else, and still reports one of its own', () => {
    expect(boot().failed('https://static.cloudflareinsights.com/beacon.min.js')).toBe(false)
    expect(boot().failed('https://gym.example.test/assets/index-abc.js')).toBe(true)
  })

  it('the policy in compose.telegram.yml is the one of openGym, plus Telegram and this page\'s own script', () => {
    const theirs = repo('web/Dockerfile').match(/^ENV CONTENT_SECURITY_POLICY="([^"]*)"$/m)[1]
    const scripts = inline.map(body => `'sha256-${createHash('sha256').update(body).digest('base64')}'`).join(' ')
    const wanted = theirs
      .replace(/script-src [^;]*/, `script-src 'self' https://telegram.org ${scripts}`)
      .replace(/frame-ancestors [^;]*/, "frame-ancestors 'self' https://web.telegram.org")
    const ours = repo('compose.telegram.yml').match(/^ {6}CONTENT_SECURITY_POLICY: "([^"]*)"$/m)?.[1]
    // Red after an update of openGym: put the line vitest prints as "expected" into compose.telegram.yml.
    expect(ours).toBe(wanted)
    expect(wanted).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/)
  })
})

describe('the build', () => {
  const plugin = () => forkSkin({ testing: false })[0]
  const before = { ...process.env }
  afterEach(() => { for (const k of ['APP_HOST', 'VITE_APP_NAME']) before[k] === undefined ? delete process.env[k] : (process.env[k] = before[k]) })

  it('the dev server lets in the tunnel named in APP_HOST, and nothing else', () => {
    delete process.env.APP_HOST
    expect(plugin().config()).toEqual({})
    process.env.APP_HOST = 'gym.example.test'
    expect(plugin().config()).toEqual({ server: { allowedHosts: ['gym.example.test'] } })
  })
  it('stops when a file it should have dressed was not in the build', () => {
    const p = plugin()
    p.configResolved({ command: 'build', root: '.', build: { outDir: 'dist' } })
    const error = vi.fn()
    p.buildEnd.call({ error })
    expect(error).toHaveBeenCalledWith(expect.stringContaining('views/Home.jsx'))
  })
  it('leaves openGym\'s own tests alone', () => {
    const [quiet] = forkSkin()
    expect(quiet.transform("user.name) : 'openGym'}", src('views/Home.jsx').pathname.replace(/^\/(?=\w:)/, ''))).toBe(null)
  })
})
