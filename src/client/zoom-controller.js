import { clampZoom, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from './settings.js'

/** Return the next zoom on the same 5% grid the settings store uses. */
export function zoomBy(zoom, steps = 1) {
  return clampZoom(Number(zoom) + steps * ZOOM_STEP)
}

/**
 * Collects fractional wheel zoom intent and returns whole steps. A mouse notch
 * (about 100px) is one step; a trackpad pinch (a stream of tiny deltas) adds up
 * to one step instead of being dropped.
 */
export function createWheelZoomAccumulator() {
  let pending = 0
  return {
    add(deltaPx) {
      if (!Number.isFinite(deltaPx) || deltaPx === 0) return
      const direction = deltaPx < 0 ? 1 : -1
      if (pending !== 0 && Math.sign(pending) !== direction) pending = 0
      const weight = Math.max(0.25, Math.min(1, Math.abs(deltaPx) / 100))
      pending += direction * weight
    },
    takeSteps() {
      // One whole step per animation frame. A burst of wheel events may
      // accumulate several steps; the remainder is spent one frame at a time
      // instead of turning into one large layout jump.
      if (Math.abs(pending) < 1) return 0
      const step = Math.sign(pending)
      pending = Number((pending - step).toFixed(6))
      return step
    },
    hasWholeStep() {
      return Math.abs(pending) >= 1
    },
    clear() {
      pending = 0
    },
  }
}

export function normalizeWheelDelta(event, viewportHeight = 800) {
  const raw = Number(event?.deltaY) || 0
  if (event?.deltaMode === 1) return raw * 16
  if (event?.deltaMode === 2) return raw * viewportHeight
  return raw
}

/**
 * Applies browser-local zoom and handles its input sources.
 *
 * - CSS zoom lives on <html>, so the whole app is scaled and stays usable.
 * - Wheel work is paced to one 5% step and at most one store update per frame.
 * - Ctrl/Cmd+plus/minus/0 are deliberately NOT claimed: those stay native.
 */
export function createZoomController({ window: win, document: doc, settings, ownCost }) {
  const root = doc.documentElement
  let disposed = false
  let frame = 0
  let keyboardFrame = 0
  let keyboardSteps = 0
  const accumulator = createWheelZoomAccumulator()

  function apply() {
    const zoom = settings.getSnapshot().zoom
    if (zoom === 1) {
      root.removeAttribute('data-dsh-optimizer-zoom')
      root.style.removeProperty('--dsh-optimizer-zoom')
    } else {
      root.setAttribute('data-dsh-optimizer-zoom', '')
      root.style.setProperty('--dsh-optimizer-zoom', String(zoom))
    }
  }

  function flushWheel() {
    frame = 0
    if (disposed) return
    const steps = accumulator.takeSteps()
    if (steps === 0) return
    const current = settings.getSnapshot().zoom
    const next = zoomBy(current, steps)
    if (next === current) {
      accumulator.clear()
      return
    }
    settings.update({ zoom: next })
    if (next === MIN_ZOOM || next === MAX_ZOOM) {
      accumulator.clear()
    } else if (accumulator.hasWholeStep()) {
      frame = win.requestAnimationFrame(tracked.flushWheel)
    }
  }

  function flushKeyboard() {
    keyboardFrame = 0
    if (disposed) return
    const steps = keyboardSteps
    keyboardSteps = 0
    if (steps === 0) return
    settings.update({ zoom: zoomBy(settings.getSnapshot().zoom, steps) })
  }

  function queueKeyboardStep(steps) {
    keyboardSteps += steps
    if (!keyboardFrame) keyboardFrame = win.requestAnimationFrame(tracked.flushKeyboard)
  }

  function onWheel(event) {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey) return
    if (!event.deltaY) return
    event.preventDefault()
    const delta = normalizeWheelDelta(event, win.innerHeight)
    if (!settings.getSnapshot().smoothZoom) {
      accumulator.clear()
      if (frame) win.cancelAnimationFrame(frame)
      frame = 0
      settings.update({ zoom: zoomBy(settings.getSnapshot().zoom, delta < 0 ? 1 : -1) })
      return
    }
    accumulator.add(delta)
    if (!frame) frame = win.requestAnimationFrame(tracked.flushWheel)
  }

  function onKeyDown(event) {
    if (event.defaultPrevented || event.repeat) return
    if (!(event.ctrlKey || event.metaKey) || !event.altKey) return
    if (event.getModifierState?.('AltGraph')) return
    const code = event.code
    let steps = 0
    let reset = false
    if (code === 'Equal' || code === 'NumpadAdd' || event.key === '=' || event.key === '+') steps = 1
    else if (code === 'Minus' || code === 'NumpadSubtract' || event.key === '-' || event.key === '_') steps = -1
    else if (code === 'Digit0' || code === 'Numpad0' || event.key === '0') reset = true
    if (!steps && !reset) return
    event.preventDefault()
    if (reset) {
      keyboardSteps = 0
      accumulator.clear()
      if (frame) win.cancelAnimationFrame(frame)
      frame = 0
      settings.update({ zoom: 1 })
    } else {
      queueKeyboardStep(steps)
    }
  }

  function onVisibility() {
    if (doc.hidden) accumulator.clear()
  }

  const tracked = {
    onWheel: ownCost ? ownCost.wrap(onWheel) : onWheel,
    onKeyDown: ownCost ? ownCost.wrap(onKeyDown) : onKeyDown,
    onVisibility: ownCost ? ownCost.wrap(onVisibility) : onVisibility,
    flushWheel: ownCost ? ownCost.wrap(flushWheel) : flushWheel,
    flushKeyboard: ownCost ? ownCost.wrap(flushKeyboard) : flushKeyboard,
  }

  function start() {
    win.addEventListener('wheel', tracked.onWheel, { capture: true, passive: false })
    win.addEventListener('keydown', tracked.onKeyDown, true)
    doc.addEventListener('visibilitychange', tracked.onVisibility)
    const unsubscribe = settings.subscribe(apply)
    apply()
    return () => {
      disposed = true
      unsubscribe()
      win.removeEventListener('wheel', tracked.onWheel, { capture: true })
      win.removeEventListener('keydown', tracked.onKeyDown, true)
      doc.removeEventListener('visibilitychange', tracked.onVisibility)
      if (frame) win.cancelAnimationFrame(frame)
      if (keyboardFrame) win.cancelAnimationFrame(keyboardFrame)
      frame = 0
      keyboardFrame = 0
      accumulator.clear()
      root.removeAttribute('data-dsh-optimizer-zoom')
      root.style.removeProperty('--dsh-optimizer-zoom')
    }
  }

  return { start }
}
