const FRAME_WINDOW = 240
const EMIT_INTERVAL_MS = 500

/** Pure summary so frame math is unit-testable without a browser. */
export function summarizeFrameIntervals(intervals) {
  const frames = Array.from(intervals).filter((value) => Number.isFinite(value) && value > 0)
  if (frames.length === 0) return { fps: 0, p95: 0, worst: 0 }
  const sorted = [...frames].sort((a, b) => a - b)
  const mean = frames.reduce((sum, value) => sum + value, 0) / frames.length
  return {
    fps: Math.round(1000 / mean),
    p95: Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(1)),
    worst: Number(Math.max(...frames).toFixed(1)),
  }
}

/**
 * Reduce Navigation Timing and First Contentful Paint entries to a tiny,
 * read-only startup baseline. Missing browser data is reported as null rather
 * than as a misleading zero. This describes the page, not an individual plugin.
 */
export function summarizePageLoad(navigation, firstPaint, resourceCount) {
  const duration = (value) => {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null
  }
  return {
    domReadyMs: duration(navigation?.domContentLoadedEventEnd),
    loadMs: duration(navigation?.loadEventEnd),
    fcpMs: duration(firstPaint?.startTime ?? firstPaint),
    resources: Number.isFinite(resourceCount) && resourceCount >= 0 ? Math.round(resourceCount) : null,
  }
}

/**
 * Opt-in, page-local performance sampling. Nothing runs until start() is
 * called; stop() cancels the rAF loop and disconnects observers.
 */
export function createPerfMonitor({ window: win, document: doc }) {
  let running = false
  let disposed = false
  let rafId = 0
  let lastFrame = 0
  let lastEmit = 0
  let intervals = []
  let longTasks = 0
  let longTaskMs = 0
  let longTaskObserver = null
  let longTasksSupported = false
  let visibilityBound = false
  const listeners = new Set()
  const startup = readPageLoad()

  let snapshot = {
    running: false,
    fps: 0,
    p95: 0,
    worst: 0,
    longTasks: 0,
    longTaskMs: 0,
    longTasksSupported: false,
    nodes: 0,
    heapMb: null,
    startup,
  }

  function readPageLoad() {
    try {
      const perf = win.performance
      const navigation = perf?.getEntriesByType?.('navigation')?.[0]
      const paints = perf?.getEntriesByType?.('paint') ?? []
      const firstPaint = paints.find((entry) => entry.name === 'first-contentful-paint')
      const resources = perf?.getEntriesByType?.('resource')?.length
      return summarizePageLoad(navigation, firstPaint, resources)
    } catch {
      return summarizePageLoad(null, null, undefined)
    }
  }

  function emit() {
    snapshot = { ...snapshot }
    for (const listener of [...listeners]) {
      try { listener() } catch { /* A diagnostic listener must not break chat. */ }
    }
  }

  function read() {
    let nodes = 0
    let heapMb = null
    try { nodes = doc.getElementsByTagName('*').length } catch { /* detached document */ }
    const bytes = win.performance?.memory?.usedJSHeapSize
    if (typeof bytes === 'number' && Number.isFinite(bytes)) heapMb = Number((bytes / 1048576).toFixed(1))
    const frames = summarizeFrameIntervals(intervals)
    snapshot = {
      running,
      fps: doc.hidden ? 0 : frames.fps,
      p95: doc.hidden ? 0 : frames.p95,
      worst: doc.hidden ? 0 : frames.worst,
      longTasks,
      longTaskMs: Number(longTaskMs.toFixed(1)),
      longTasksSupported,
      nodes,
      heapMb,
      startup,
    }
    lastEmit = win.performance?.now?.() ?? Date.now()
    emit()
  }

  function onFrame(timestamp) {
    rafId = 0
    if (!running) return
    if (lastFrame !== 0) {
      const delta = timestamp - lastFrame
      // A tab switch, throttled window, or debugger pause is not a frame.
      if (delta > 0 && delta < 2000) {
        intervals.push(delta)
        if (intervals.length > FRAME_WINDOW) intervals.splice(0, intervals.length - FRAME_WINDOW)
      }
    }
    lastFrame = timestamp
    if (timestamp - lastEmit >= EMIT_INTERVAL_MS) read()
    rafId = win.requestAnimationFrame(onFrame)
  }

  function onVisibility() {
    lastFrame = 0
    if (doc.hidden) {
      intervals = []
    }
  }

  function startObserver() {
    if (longTasksSupported) return
    try {
      if (typeof win.PerformanceObserver !== 'function') return
      const supported = win.PerformanceObserver.supportedEntryTypes
      if (Array.isArray(supported) && !supported.includes('longtask')) return
      longTaskObserver = new win.PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          longTasks += 1
          longTaskMs += Number(entry.duration) || 0
        }
      })
      longTaskObserver.observe({ type: 'longtask', buffered: false })
      longTasksSupported = true
    } catch {
      longTaskObserver = null
      longTasksSupported = false
    }
  }

  function start() {
    if (running || disposed) return
    running = true
    intervals = []
    longTasks = 0
    longTaskMs = 0
    lastFrame = 0
    startObserver()
    if (!visibilityBound) {
      doc.addEventListener('visibilitychange', onVisibility)
      visibilityBound = true
    }
    read()
    rafId = win.requestAnimationFrame(onFrame)
  }

  function stop() {
    if (!running) {
      snapshot = { ...snapshot, running: false }
      return
    }
    running = false
    if (rafId) win.cancelAnimationFrame(rafId)
    rafId = 0
    if (longTaskObserver) {
      try { longTaskObserver.disconnect() } catch { /* already gone */ }
      longTaskObserver = null
    }
    longTasksSupported = false
    if (visibilityBound) {
      doc.removeEventListener('visibilitychange', onVisibility)
      visibilityBound = false
    }
    intervals = []
    snapshot = { ...snapshot, running: false, fps: 0, p95: 0, worst: 0, longTasks: 0, longTaskMs: 0 }
    emit()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start,
    stop,
    dispose() {
      stop()
      disposed = true
      listeners.clear()
    },
  }
}

export { FRAME_WINDOW, EMIT_INTERVAL_MS }
