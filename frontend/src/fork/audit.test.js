// Every event the fork's half of the server writes has words on the admin dashboard, and lands under a known heading.
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { auditCat, auditLabel, auditReason } from '../lib/audit.js'
import { FORK_LABELS, FORK_REASONS } from './audit.js'

const dir = new URL('../../../api/fork/', import.meta.url)
const server = readdirSync(dir).filter(f => /\.m?js$/.test(f)).map(f => readFileSync(new URL(f, dir), 'utf8')).join('\n')
const events = [...new Set([...server.matchAll(/['"`]((?:auth|admin|media|trainer)\.[a-z0-9-]+(?:\.[a-z0-9-]+)*)['"`]/g)].map(m => m[1]))]

describe('the events of the fork', () => {
  it('are found in api/fork, and each has a label', () => {
    expect(events.length).toBeGreaterThan(20)
    for (const ev of events) expect(auditLabel(ev), ev).not.toBe(ev)
  })
  it('no label is left of an event the server no longer writes', () => {
    expect(Object.keys(FORK_LABELS).filter(ev => !events.includes(ev))).toEqual([])
  })
  it('are filed under auth or trainer', () => {
    expect([...new Set(events.map(auditCat))].sort()).toEqual(['auth', 'trainer'])
  })
  it('say why something was refused', () => {
    for (const [msg, words] of Object.entries(FORK_REASONS)) expect(auditReason(msg)).toBe(words)
  })
})
