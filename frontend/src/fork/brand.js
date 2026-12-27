// The product's name. openGym's own unless the build says otherwise: the fork's Vite plugin (skin/plugin.js) sets
// VITE_APP_NAME. openGym's tests run without it, so they check openGym's words, not ours.
export const APP_NAME = import.meta.env?.VITE_APP_NAME || 'openGym'
// Where the source of the running version is (AGPL-3.0, section 13): shown in Settings → About.
export const SOURCE_URL = 'https://github.com/tehnalive/openGym/tree/telegram-mini-app'

// Keep upstream translation keys and persisted formats compatible. Only product copy changes.
// What is no text goes back as it came: t(undefined) answers undefined upstream (a custom exercise with no body part).
// The character before the name is matched and put back, not looked behind at: Safari before 16.4 cannot read a
// lookbehind, and one in this file, which every t() runs through, kept the app from starting on iOS 15 and 16.0 to 16.3.
export const brandText = APP_NAME === 'openGym' ? text => text
  : text => (typeof text !== 'string' ? text : text.replace(/\ban opengym(?![\w.-])/gi, `a ${APP_NAME}`)
    .replace(/(^|[^/\w.-])opengym(?![\w.-])/gi, (_, before, at, all) => before + formAfter(all.slice(0, at + before.length))))

// A Russian name changes with the word before it: "Твой год в Жимолости", "для Жимолости", "с Жимолостью". Only the words
// openGym's Russian sentences put there; anywhere else the name stands as it is.
const FORMS = { Жимолость: ['Жимолости', 'Жимолостью'] }[APP_NAME]
function formAfter(text) {
  if (!FORMS) return APP_NAME
  return /(^|[\s(«])(в|о|из|для|от|до|без|у|версии|плана|копия|копии) $/i.test(text) ? FORMS[0] : /(^|[\s(«])с $/i.test(text) ? FORMS[1] : APP_NAME
}
