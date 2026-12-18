const DEFAULT_WINDOW = 240

const rounded = (value, digits = 3) => Number(value.toFixed(digits))

/**
 * Local millisecond accounting for dsh-optimizer's own synchronous hot-path
 * callbacks. It deliberately does not include React rendering, browser layout
 * or network waiting, so it cannot be mistaken for total page latency.
 */
export function createOwnCostMeter({ now = () => globalThis.performance?.now?.() ?? Date.now(), windowSize = DEFAULT_WINDOW } = {}) {
  let active = false
  let startedAt = 0
  let count = 0
  let totalMs = 0
  let worstMs = 0
  let cursor = 0
  let ring = []
  let depth = 0

  function begin(at = now()) {
    active = true
    startedAt = Number.isFinite(at) ? at : 0
    count = 0
    totalMs = 0
    worstMs = 0
    cursor = 0
    ring = []
    depth = 0
  }

  function end() {
    active = false
    count = 0
    totalMs = 0
    worstMs = 0
    cursor = 0
    ring = []
    depth = 0
  }

  function record(duration) {
    if (!active || !Number.isFinite(duration) || duration < 0) return
    count += 1
    totalMs += duration
    worstMs = Math.max(worstMs, duration)
    if (ring.length < windowSize) ring.push(duration)
    else {
      ring[cursor] = duration
      cursor = (cursor + 1) % windowSize
    }
  }

  function wrap(fn) {
    return function measuredCallback(...args) {
      // A tracked callback may invoke another tracked callback synchronously.
      // Count that nested work in the outer sample once, not twice.
      if (!active || depth > 0) return fn.apply(this, args)
      const started = now()
      depth = 1
      try {
        return fn.apply(this, args)
      } finally {
        depth = 0
        record(now() - started)
      }
    }
  }

  function snapshot(at = now()) {
    const sorted = [...ring].sort((a, b) => a - b)
    const activeMs = active && Number.isFinite(at) ? Math.max(0, at - startedAt) : 0
    const p95 = sorted.length > 0
      ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
      : 0
    return {
      samples: count,
      totalMs: rounded(totalMs),
      meanMs: count > 0 ? rounded(totalMs / count) : 0,
      p95Ms: rounded(p95),
      worstMs: rounded(worstMs),
      activeMs: rounded(activeMs),
      sharePercent: activeMs > 0 ? rounded((totalMs / activeMs) * 100, 2) : 0,
      windowSamples: ring.length,
      windowSize,
      scope: 'dsh-optimizer own synchronous callbacks (diagnostics sampling, fold fix, zoom); excludes React rendering, browser work and network waiting',
    }
  }

  return { begin, end, record, wrap, snapshot, get active() { return active } }
}

export { DEFAULT_WINDOW }
