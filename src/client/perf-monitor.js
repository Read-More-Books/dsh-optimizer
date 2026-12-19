import { createOwnCostMeter } from './own-cost.js'

const FRAME_WINDOW = 240
const EMIT_INTERVAL_MS = 500
const SCENARIO_WINDOW = 360
const SCROLL_QUIET_MS = 250
const EVENT_DURATION_THRESHOLD = 16
export const REPORT_SCHEMA = 'dsh-optimizer/diagnostics@1'
export const FACET_AREAS = ['sidebar', 'conversation', 'input', 'settings', 'overlay', 'other']
export const FACET_ACTIONS = ['press', 'click', 'key', 'input', 'scroll']
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock'])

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
 * Classify an event target into a fixed, non-identifying UI surface. Only the
 * category leaves the monitor; the element, its label and its text do not.
 */
export function classifyInteractionArea(target) {
  if (!target || typeof target.closest !== 'function') return 'other'
  try {
    if (target.closest('.dso-settings, [role="dialog"]')) return 'settings'
    if (target.closest('[data-composer-card], [data-composer-dock], [data-composer-overlay], [data-composer-input]')) return 'input'
    if (target.closest('textarea, input, [contenteditable="true"]')) return 'input'
    if (target.closest('[data-sidebar-list-area], [data-sidebar-scrollport], [data-sidebar-workspace-header], [data-sidebar-toggle], [data-sidebar-opener]')) return 'sidebar'
    if (target.closest('[data-conversation-session]')) return 'conversation'
    if (target.closest('[data-slot="shell.overlay"], [data-dso]')) return 'overlay'
  } catch { /* A detached or exotic target is simply "other". */ }
  return 'other'
}

/** Summary for click/input response samples and Event Timing entries. */
export function summarizeLatencies(values) {
  const samples = Array.from(values).filter((value) => Number.isFinite(value) && value >= 0)
  if (samples.length === 0) return { count: 0, mean: 0, p95: 0, worst: 0 }
  const sorted = [...samples].sort((a, b) => a - b)
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length
  return {
    count: samples.length,
    mean: Number(mean.toFixed(1)),
    p95: Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(1)),
    worst: Number(Math.max(...samples).toFixed(1)),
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

const round = (value) => Number(Number(value).toFixed(1))
const samplesForReport = (values) => Array.from(values)
  .filter((value) => Number.isFinite(value) && value >= 0)
  .map(round)

function emptyScenarios() {
  const empty = summarizeLatencies([])
  return {
    workspace: { summary: { ...empty } },
    session: { summary: { ...empty } },
    typing: { summary: { ...empty } },
    scroll: { sessions: 0, summary: summarizeFrameIntervals([]) },
  }
}

function pushBounded(list, value) {
  list.push(value)
  if (list.length > SCENARIO_WINDOW) list.splice(0, list.length - SCENARIO_WINDOW)
}

/**
 * Opt-in, page-local performance sampling. Nothing runs until start() is
 * called; stop() cancels the rAF loop, disconnects observers and removes
 * every listener. Samples are bounded in memory and never leave the page
 * unless the user explicitly exports the report.
 */
export function createPerfMonitor({ window: win, document: doc, ownCost }) {
  let running = false
  let disposed = false
  let rafId = 0
  let lastFrame = 0
  let lastEmit = 0
  let intervals = []
  let longTasks = 0
  let longTaskMs = 0
  let observations = []
  let longTasksSupported = false
  let eventTimingSupported = false
  let loafSupported = false
  let interactionDurations = new Map()
  let loafCount = 0
  let loafDurationMs = 0
  let loafBlockingMs = 0
  let loafWorstMs = 0
  let workspaceSamples = []
  let sessionSamples = []
  let typingSamples = []
  let scrollFrames = []
  let scrollSessions = 0
  let scrollUntil = 0
  let scrollArea = 'other'
  let facetSamples = new Map()
  let facetScrollSessions = new Map()
  let generation = 0
  let visibilityBound = false
  const listeners = new Set()
  const startup = readPageLoad()
  const cost = ownCost ?? createOwnCostMeter({ now: () => now() })
  let tracked

  let snapshot = {
    running: false,
    fps: 0,
    p95: 0,
    worst: 0,
    longTasks: 0,
    longTaskMs: 0,
    longTasksSupported: false,
    eventTimingSupported: false,
    interactions: summarizeLatencies([]),
    loafSupported: false,
    longAnimationFrames: { count: 0, durationMs: 0, blockingMs: 0, worstMs: 0 },
    scenarios: emptyScenarios(),
    facets: facetsSnapshot(),
    nodes: 0,
    heapMb: null,
    startup,
    selfCost: cost.snapshot(),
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

  function now() {
    try {
      return win.performance?.now?.() ?? Date.now()
    } catch {
      return Date.now()
    }
  }

  function emit() {
    snapshot = { ...snapshot }
    for (const listener of [...listeners]) {
      try { listener() } catch { /* A diagnostic listener must not break chat. */ }
    }
  }

  function scenariosSnapshot() {
    return {
      workspace: { summary: summarizeLatencies(workspaceSamples) },
      session: { summary: summarizeLatencies(sessionSamples) },
      typing: { summary: summarizeLatencies(typingSamples) },
      scroll: { sessions: scrollSessions, summary: summarizeFrameIntervals(scrollFrames) },
    }
  }

  function facetList(area, action) {
    const key = `${area}:${action}`
    let list = facetSamples.get(key)
    if (!list) {
      list = []
      facetSamples.set(key, list)
    }
    return list
  }

  function facetsSnapshot(includeSamples = false) {
    const result = {}
    for (const area of FACET_AREAS) {
      const entry = {}
      for (const action of FACET_ACTIONS) {
        const samples = facetSamples.get(`${area}:${action}`) ?? []
        if (action === 'scroll') {
          entry[action] = {
            sessions: facetScrollSessions.get(area) ?? 0,
            summary: summarizeFrameIntervals(samples),
            ...(includeSamples ? { samples: samplesForReport(samples) } : {}),
          }
        } else {
          entry[action] = {
            summary: summarizeLatencies(samples),
            ...(includeSamples ? { samples: samplesForReport(samples) } : {}),
          }
        }
      }
      result[area] = entry
    }
    return result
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
      eventTimingSupported,
      interactions: summarizeLatencies([...interactionDurations.values()]),
      loafSupported,
      longAnimationFrames: {
        count: loafCount,
        durationMs: round(loafDurationMs),
        blockingMs: round(loafBlockingMs),
        worstMs: round(loafWorstMs),
      },
      scenarios: scenariosSnapshot(),
      facets: facetsSnapshot(),
      nodes,
      heapMb,
      startup,
      selfCost: cost.snapshot(now()),
    }
    lastEmit = now()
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
        if (scrollUntil > 0 && timestamp <= scrollUntil) {
          pushBounded(scrollFrames, delta)
          pushBounded(facetList(scrollArea, 'scroll'), delta)
        }
      }
    }
    lastFrame = timestamp
    if (now() - lastEmit >= EMIT_INTERVAL_MS) read()
    rafId = win.requestAnimationFrame(onFrame)
  }

  function onVisibility() {
    lastFrame = 0
    if (doc.hidden) intervals = []
  }

  function observe(type, onEntries, extra = {}) {
    try {
      if (typeof win.PerformanceObserver !== 'function') return false
      const supported = win.PerformanceObserver.supportedEntryTypes
      if (Array.isArray(supported) && !supported.includes(type)) return false
      const observer = new win.PerformanceObserver(cost.wrap((list) => onEntries(list.getEntries())))
      observer.observe({ type, buffered: false, ...extra })
      observations.push(observer)
      return true
    } catch {
      return false
    }
  }

  function onLongTask(entries) {
    for (const entry of entries) {
      longTasks += 1
      longTaskMs += Number(entry.duration) || 0
    }
  }

  function onEventTimings(entries) {
    for (const entry of entries) {
      const id = Number(entry.interactionId)
      const duration = Number(entry.duration)
      if (!(id > 0) || !Number.isFinite(duration) || duration < 0) continue
      if (duration > (interactionDurations.get(id) ?? 0)) interactionDurations.set(id, duration)
    }
    while (interactionDurations.size > SCENARIO_WINDOW) {
      const oldest = interactionDurations.keys().next().value
      interactionDurations.delete(oldest)
    }
  }

  function onLongAnimationFrame(entries) {
    for (const entry of entries) {
      const duration = Number(entry.duration)
      if (!Number.isFinite(duration) || duration < 0) continue
      loafCount += 1
      loafDurationMs += duration
      loafBlockingMs += Number(entry.blockingDuration) || 0
      loafWorstMs = Math.max(loafWorstMs, duration)
    }
  }

  function startObservers() {
    longTasksSupported = observe('longtask', onLongTask)
    eventTimingSupported = observe('event', onEventTimings, { durationThreshold: EVENT_DURATION_THRESHOLD })
    loafSupported = observe('long-animation-frame', onLongAnimationFrame)
  }

  /**
   * A scenario marks the next two animation frames: the first callback runs
   * before rendering, the second after the browser has had a frame to paint.
   */
  function measureNextPaint(kind, area = null, action = null) {
    if (!running) return
    const startedAt = now()
    const mine = generation
    const list = kind === 'workspace' ? workspaceSamples
      : kind === 'session' ? sessionSamples
        : kind === 'typing' ? typingSamples : null
    const facet = area && action ? facetList(area, action) : null
    try {
      win.requestAnimationFrame(cost.wrap(() => {
        if (!running || mine !== generation) return
        win.requestAnimationFrame(cost.wrap(() => {
          if (!running || mine !== generation) return
          const duration = now() - startedAt
          if (list && Number.isFinite(duration) && duration >= 0) pushBounded(list, duration)
          if (facet && Number.isFinite(duration) && duration >= 0) pushBounded(facet, duration)
        }))
      }))
    } catch { /* Diagnostics never block the interaction it measures. */ }
  }

  function isInteractiveTarget(target, row) {
    if (!target?.closest || target === row) return true
    return target.closest('button, a, [role="button"], [role="menuitem"]') === null
  }

  function onClick(event) {
    try {
      if (!running || (Number.isFinite(event?.button) && event.button !== 0)) return
      const target = event?.target
      if (!target?.closest) return
      const area = classifyInteractionArea(target)
      measureNextPaint(null, area, 'click')
      const row = target.closest('[data-row-key]')
      if (!row || !isInteractiveTarget(target, row)) return
      const key = row.getAttribute?.('data-row-key') ?? ''
      if (key.startsWith('workspace:')) measureNextPaint('workspace')
      else if (key.startsWith('session:')) measureNextPaint('session')
    } catch { /* Never let attribution break a click. */ }
  }

  function onInput(event) {
    try {
      if (!running) return
      const target = event?.target
      if (!target) return
      const tag = String(target.tagName ?? '').toUpperCase()
      const editable = tag === 'TEXTAREA' || tag === 'INPUT' || target.isContentEditable === true
        || (typeof target.closest === 'function' && target.closest('[contenteditable="true"]') !== null)
      if (editable) measureNextPaint('typing', classifyInteractionArea(target), 'input')
    } catch { /* Never let attribution break typing. */ }
  }

  function onPointerDown(event) {
    try {
      if (!running || event?.isPrimary === false) return
      if (Number.isFinite(event?.button) && event.button !== 0) return
      measureNextPaint(null, classifyInteractionArea(event?.target), 'press')
    } catch { /* Never let attribution break pointer input. */ }
  }

  function onKeyDown(event) {
    try {
      const key = String(event?.key ?? '')
      if (!running || event?.repeat || !key || MODIFIER_KEYS.has(key)) return
      measureNextPaint(null, classifyInteractionArea(event?.target), 'key')
    } catch { /* Never let attribution break keyboard input. */ }
  }

  function onScroll(event) {
    if (!running) return
    const current = now()
    const area = classifyInteractionArea(event?.target)
    if (current > scrollUntil) {
      scrollSessions += 1
      facetScrollSessions.set(area, (facetScrollSessions.get(area) ?? 0) + 1)
    }
    scrollArea = area
    scrollUntil = current + SCROLL_QUIET_MS
  }

  function addListeners() {
    if (visibilityBound) return
    doc.addEventListener('visibilitychange', tracked.onVisibility)
    doc.addEventListener('click', tracked.onClick, true)
    doc.addEventListener('pointerdown', tracked.onPointerDown, true)
    doc.addEventListener('keydown', tracked.onKeyDown, true)
    doc.addEventListener('input', tracked.onInput, true)
    doc.addEventListener('scroll', tracked.onScroll, { capture: true, passive: true })
    visibilityBound = true
  }

  function removeListeners() {
    if (!visibilityBound) return
    doc.removeEventListener('visibilitychange', tracked.onVisibility)
    doc.removeEventListener('click', tracked.onClick, true)
    doc.removeEventListener('pointerdown', tracked.onPointerDown, true)
    doc.removeEventListener('keydown', tracked.onKeyDown, true)
    doc.removeEventListener('input', tracked.onInput, true)
    doc.removeEventListener('scroll', tracked.onScroll, { capture: true, passive: true })
    visibilityBound = false
  }

  function start() {
    if (running || disposed) return
    generation += 1
    running = true
    cost.begin(now())
    intervals = []
    longTasks = 0
    longTaskMs = 0
    observations = []
    longTasksSupported = false
    eventTimingSupported = false
    loafSupported = false
    interactionDurations = new Map()
    loafCount = 0
    loafDurationMs = 0
    loafBlockingMs = 0
    loafWorstMs = 0
    workspaceSamples = []
    sessionSamples = []
    typingSamples = []
    scrollFrames = []
    scrollSessions = 0
    scrollUntil = 0
    scrollArea = 'other'
    facetSamples = new Map()
    facetScrollSessions = new Map()
    lastFrame = 0
    startObservers()
    addListeners()
    read()
    rafId = win.requestAnimationFrame(tracked.onFrame)
  }

  function stop() {
    generation += 1
    if (!running) {
      snapshot = { ...snapshot, running: false }
      return
    }
    running = false
    cost.end()
    if (rafId) {
      try { win.cancelAnimationFrame(rafId) } catch { /* already gone */ }
    }
    rafId = 0
    for (const observer of observations) {
      try { observer.disconnect() } catch { /* already gone */ }
    }
    observations = []
    removeListeners()
    longTasksSupported = false
    eventTimingSupported = false
    loafSupported = false
    interactionDurations = new Map()
    loafCount = 0
    loafDurationMs = 0
    loafBlockingMs = 0
    loafWorstMs = 0
    workspaceSamples = []
    sessionSamples = []
    typingSamples = []
    scrollFrames = []
    scrollSessions = 0
    scrollUntil = 0
    scrollArea = 'other'
    facetSamples = new Map()
    facetScrollSessions = new Map()
    intervals = []
    snapshot = {
      ...snapshot,
      running: false,
      fps: 0,
      p95: 0,
      worst: 0,
      longTasks: 0,
      longTaskMs: 0,
      longTasksSupported: false,
      eventTimingSupported: false,
      interactions: summarizeLatencies([]),
      loafSupported: false,
      longAnimationFrames: { count: 0, durationMs: 0, blockingMs: 0, worstMs: 0 },
      scenarios: emptyScenarios(),
      facets: facetsSnapshot(),
      selfCost: cost.snapshot(),
    }
    emit()
  }

  /**
   * Deliberately metadata-only: no URL, query, title, message text, session or
   * workspace identifier, cookie or user-agent enters this object.
   */
  function getReport(meta = {}) {
    const viewport = {
      width: Number.isFinite(win.innerWidth) ? Math.round(win.innerWidth) : null,
      height: Number.isFinite(win.innerHeight) ? Math.round(win.innerHeight) : null,
      devicePixelRatio: Number.isFinite(win.devicePixelRatio) ? Number(win.devicePixelRatio.toFixed(2)) : null,
    }
    let prefersReducedMotion = null
    try {
      if (typeof win.matchMedia === 'function') prefersReducedMotion = win.matchMedia('(prefers-reduced-motion: reduce)').matches
    } catch { /* optional environment detail */ }
    return {
      schema: REPORT_SCHEMA,
      capturedAt: meta.capturedAt ?? new Date().toISOString(),
      tool: { name: 'dsh-optimizer', version: String(meta.version ?? 'unknown') },
      environment: { viewport, prefersReducedMotion },
      sampling: {
        diagnosticsEnabled: running,
        frameSamples: intervals.length,
        sampleLimitPerScenario: SCENARIO_WINDOW,
        eventTimingThresholdMs: EVENT_DURATION_THRESHOLD,
        scenarioLatency: 'capture-event-to-second-animation-frame',
        scenarioScroll: 'animation-frame gaps while a scroll burst is active',
      },
      startup: { ...startup },
      live: {
        fps: doc.hidden ? 0 : summarizeFrameIntervals(intervals).fps,
        p95: doc.hidden ? 0 : summarizeFrameIntervals(intervals).p95,
        worst: doc.hidden ? 0 : summarizeFrameIntervals(intervals).worst,
        longTasks,
        longTaskMs: round(longTaskMs),
        nodes: snapshot.nodes,
        heapMb: snapshot.heapMb,
      },
      capabilities: { longTasks: longTasksSupported, eventTiming: eventTimingSupported, longAnimationFrames: loafSupported },
      selfCost: cost.snapshot(now()),
      eventTiming: { summary: summarizeLatencies([...interactionDurations.values()]) },
      longAnimationFrames: {
        count: loafCount,
        durationMs: round(loafDurationMs),
        blockingMs: round(loafBlockingMs),
        worstMs: round(loafWorstMs),
      },
      scenarios: {
        workspace: { summary: summarizeLatencies(workspaceSamples), samples: samplesForReport(workspaceSamples) },
        session: { summary: summarizeLatencies(sessionSamples), samples: samplesForReport(sessionSamples) },
        typing: { summary: summarizeLatencies(typingSamples), samples: samplesForReport(typingSamples) },
        scroll: { sessions: scrollSessions, summary: summarizeFrameIntervals(scrollFrames), samples: samplesForReport(scrollFrames) },
      },
      facets: facetsSnapshot(true),
    }
  }

  tracked = {
    onFrame: cost.wrap(onFrame),
    onVisibility: cost.wrap(onVisibility),
    onClick: cost.wrap(onClick),
    onPointerDown: cost.wrap(onPointerDown),
    onKeyDown: cost.wrap(onKeyDown),
    onInput: cost.wrap(onInput),
    onScroll: cost.wrap(onScroll),
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start,
    stop,
    getReport,
    dispose() {
      stop()
      disposed = true
      listeners.clear()
    },
  }
}

export { FRAME_WINDOW, EMIT_INTERVAL_MS, SCENARIO_WINDOW, SCROLL_QUIET_MS, EVENT_DURATION_THRESHOLD }
