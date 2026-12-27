export const APP_NAME = 'Жимолость'
export const SOURCE_URL = 'https://github.com/tehnalive/openGym/tree/telegram-mini-app'

// Keep upstream translation keys and persisted formats compatible. Only product copy changes.
// What is no text goes back as it came: t(undefined) answers undefined upstream (a custom exercise with no body part).
// The character before the name is matched and put back, not looked behind at: Safari before 16.4 cannot read a
// lookbehind, and one in this file, which every t() runs through, kept the app from starting on iOS 15 and 16.0 to 16.3.
export const brandText = text => (typeof text !== 'string' ? text : text.replace(/\ban opengym(?![\w.-])/gi, `a ${APP_NAME}`)
  .replace(/(^|[^/\w.-])opengym(?![\w.-])/gi, (_, before) => before + APP_NAME))
