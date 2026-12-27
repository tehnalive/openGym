// @vitest-environment happy-dom
// The mark «written by the trainer» on a workout (TG14, section 16) is in what a person takes with them.
import { expect, it } from 'vitest'
import { exportBackupZip, readBackupFile } from '../lib/backup-media.js'
import { createMediaStore, memoryBackend } from '../lib/media-store.js'

it('a backup keeps who wrote a workout, as JSON and as a zip', async () => {
  const S = { workouts: [{ id: 'w1', d: '2026-01-01', entries: [], via: 'coach' }, { id: 'w2', d: '2026-01-02', entries: [] }], routines: [] }
  const json = await readBackupFile(new File([JSON.stringify(S)], 'b.json', { type: 'application/json' }))
  expect(json.state.workouts.map(w => w.via)).toEqual(['coach', undefined])
  const out = await exportBackupZip(S, { media: createMediaStore(memoryBackend()) })
  const zip = await readBackupFile(new File([out.blob], 'b.zip'))
  expect(zip.state.workouts.map(w => w.via)).toEqual(['coach', undefined])
})
