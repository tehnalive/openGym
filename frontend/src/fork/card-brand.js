/* The footer of a share card (lib/card-draw.js drawBrand): the mark and the fork's name in the accent, instead of
   openGym's lockup and site. Put in place of it by the skin while the app is built (skin/plugin.js). */
import { APP_NAME } from './brand.js'
import { BRAND, MARK_ASPECT, brandNeedsBadge, drawMark, roundRect } from '../lib/card-draw.js'

export function drawOurBrand(ctx, { x, y, colors, family, size = 40, badge: forceBadge = false }) {
  const markH = size * 1.07
  const gap = size * 0.2
  const badge = forceBadge || !colors.bg || brandNeedsBadge(colors.bg)
  // On the dark badge both are the brand green, which always reads there.
  const ink = badge ? BRAND.green : colors.accText || colors.acc
  ctx.direction = 'ltr'
  ctx.textAlign = 'left'
  ctx.font = `800 ${size}px ${family}`
  let left = x
  if (badge) {
    const padX = size * 0.5, padY = size * 0.28
    const w = markH * MARK_ASPECT + gap + ctx.measureText(APP_NAME).width + padX * 2
    ctx.fillStyle = BRAND.ink
    roundRect(ctx, x, y - size * 0.36 - markH / 2 - padY, w, markH + padY * 2, (markH + padY * 2) / 2)
    ctx.fill()
    left = x + padX
  }
  drawMark(ctx, left, y - size * 0.36, markH, ink)
  ctx.fillStyle = ink
  ctx.fillText(APP_NAME, left + markH * MARK_ASPECT + gap, y)
}
