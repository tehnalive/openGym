// The fork's own words. openGym's 30 language packs stay openGym's (a string of ours in them was a conflict in
// every one of them at every merge); what only this app says is in strings.json, keyed by the English string.
// A language without a translation shows the English one, as t() does.
import { getLang, baseLang } from '../lib/i18n.js'
import STRINGS from './strings.json'

export function ft(s) {
  const of = STRINGS[s]
  const l = getLang() || 'en'
  return (of && (of[l] || of[baseLang(l)] || of[l.split('-')[0]])) || s
}
