import { exerciseMuscleSnapshot } from '../lib/muscles.ts'

/** What a finished set keeps of a catalogue exercise. The bot's card (api/fork/telegram-card.mjs) has no exercise
 *  library to look the muscles up in. `mv` says which muscle model the weights are in: without it they read as the one
 *  before 1.4.5. */
export function cardSnapshot(ex) {
  const { mv, muscleWeights } = (ex && exerciseMuscleSnapshot(ex)) || {}
  return muscleWeights ? { mv, muscleWeights } : null
}
