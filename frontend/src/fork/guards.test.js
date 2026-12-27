// Two things no other test of the fork would notice. The hooks in openGym's files are compared line by line by
// `npm run fork:check` (scripts/fork-check.mjs, docs/telegram/FORK_PATCHES.md).
import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

const repo = new URL('../../../', import.meta.url)
const read = p => readFileSync(new URL(p, repo), 'utf8')

it('the server of the Mini App lets nobody in but through Telegram (compose.telegram.yml)', () => {
  expect(read('compose.telegram.yml')).toMatch(/^ {6}TELEGRAM_ONLY: 1$/m)
})

// Safari before 16.4 throws on a regular expression with a lookbehind, and one in the start-up path is a blank
// screen. scripts/check-bundle-syntax.mjs reads the built files but misses one the minifier wrote as a template.
it('no source file has a lookbehind, which would keep the app from starting on an older iPhone', () => {
  const files = readdirSync(new URL('frontend/src', repo), { recursive: true }).map(f => String(f).replace(/\\/g, '/'))
    .filter(f => /\.(js|jsx|ts|tsx)$/.test(f) && !/\.test\./.test(f))
  const found = files.filter(f => read('frontend/src/' + f).split('\n')
    .some(l => !/^\s*(\/\/|\*|\/\*)/.test(l) && /\(\?<[=!]/.test(l)))
  expect(files.length).toBeGreaterThan(300)
  expect(found).toEqual([])
}, 30000)   // some 700 files, read while the other tests load theirs
