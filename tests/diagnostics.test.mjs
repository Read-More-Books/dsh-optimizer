import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createPerfMonitor,
  summarizeLatencies,
  REPORT_SCHEMA,
  SCENARIO_WINDOW,
  EVENT_DURATION_THRESHOLD,
} from '../src/client/perf-monitor.js'

const OBSERVED = ['longtask', 'event', 'long-animation-frame']

function makeWorld({ supported = OBSERVED, observer = true } = {}) {
  const state = { time: 0, nextRaf: 0 }
  const listeners = new Map()
  const rafs = new Map()
  const observers = []
  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 2.25,
    location: { href: 'https://SECRET.invalid/SECRET?id=1' },
    navigator: { userAgent: 'SECRET-UA' },
  }
  win.performance = {
    now: () => state.time,
    memory: { usedJSHeapSize: 5 * 1048576 },
    getEntriesByType(type) {
      if (type === 'navigation') return [{ domContentLoadedEventEnd: 120.4, loadEventEnd: 300.6 }]
      if (type === 'paint') return [{ name: 'first-contentful-paint', startTime: 45.1 }]
      if (type === 'resource') return [1, 2, 3]
      return []
    },
  }
  win.requestAnimationFrame = (callback) => {
    state.nextRaf += 1
    rafs.set(state.nextRaf, callback)
    return state.nextRaf
  }
  win.cancelAnimationFrame = (id) => { rafs.delete(id) }
  win.matchMedia = () => ({ matches: true })
  if (observer) {
    function PerformanceObserver(callback) {
      this.callback = callback
      this.type = null
      this.disconnected = false
      this.observed = []
    }
    PerformanceObserver.supportedEntryTypes = supported
    PerformanceObserver.prototype.observe = function observe({ type }) {
      this.type = type
      this.observed.push(type)
      observers.push(this)
    }
    PerformanceObserver.prototype.disconnect = function disconnect() { this.disconnected = true }
    win.PerformanceObserver = PerformanceObserver
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    title: 'SECRET TITLE',
    cookie: 'SECRET=1',
    referrer: 'https://SECRET.invalid/ref',
    body: { innerText: 'SECRET message body' },
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    removeEventListener(type, listener) {
      listeners.set(type, (listeners.get(type) ?? []).filter((item) => item !== listener))
    },
    getElementsByTagName() { return new Array(42) },
  }

  function frame(time) {
    state.time = time
    const callbacks = [...rafs.values()]
    rafs.clear()
    for (const callback of callbacks) callback(time)
  }

  function fire(type, event) {
    for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
  }

  function emit(type, entries) {
    for (const item of observers) {
      if (!item.disconnected && item.type === type) item.callback({ getEntries: () => entries })
    }
  }

  return {
    win,
    doc,
    state,
    rafs,
    observers,
    frame,
    fire,
    emit,
    listenerCount(type) { return (listeners.get(type) ?? []).length },
  }
}

function rowTarget(key, { button = false } = {}) {
  const row = { getAttribute: (name) => name === 'data-row-key' ? key : null }
  return {
    closest(selector) {
      if (selector === '[data-row-key]') return row
      if (selector === 'button, a, [role="button"], [role="menuitem"]') return button ? this : null
      return null
    },
  }
}

test('latency summaries ignore unusable values and expose count, mean, p95 and worst', () => {
  assert.deepEqual(summarizeLatencies([]), { count: 0, mean: 0, p95: 0, worst: 0 })
  assert.deepEqual(summarizeLatencies([0, 10, 20, NaN, -1, Infinity]), {
    count: 3, mean: 10, p95: 20, worst: 20,
  })
})

test('diagnostics record bounded scenarios, interaction timing, LoAF and a metadata-only report', () => {
  const world = makeWorld()
  const monitor = createPerfMonitor({ window: world.win, document: world.doc })
  monitor.start()
  assert.equal(world.observers.length, 3)
  for (const type of ['visibilitychange', 'click', 'input', 'scroll']) {
    assert.equal(world.listenerCount(type), 1)
  }
  assert.deepEqual(world.observers.find((item) => item.type === 'event').observed, ['event'])

  world.frame(16)
  world.frame(32)

  world.state.time = 1000
  world.fire('click', { button: 0, target: rowTarget('workspace:SecretWorkspace') })
  world.frame(1016)
  world.frame(1032)
  world.state.time = 1100
  world.fire('click', { button: 0, target: rowTarget('session:SecretSession') })
  world.frame(1116)
  world.frame(1132)
  world.fire('click', { button: 0, target: rowTarget('workspace:button', { button: true }) })
  world.state.time = 1200
  world.fire('input', { target: { tagName: 'TEXTAREA', isContentEditable: false } })
  world.frame(1216)
  world.frame(1232)

  world.state.time = 1248
  world.fire('scroll', {})
  world.frame(1264)
  world.frame(1280)

  world.emit('longtask', [{ duration: 60 }, { duration: 40 }])
  world.emit('event', [
    { interactionId: 42, duration: 24 },
    { interactionId: 42, duration: 16 },
    { interactionId: 43, duration: 80 },
    { interactionId: 0, duration: 300 },
  ])
  world.emit('long-animation-frame', [
    { duration: 120, blockingDuration: 40 },
    { duration: 60, blockingDuration: 10 },
  ])

  const report = monitor.getReport({ version: '9.9.9', capturedAt: '2026-01-01T00:00:00.000Z' })
  assert.equal(report.schema, REPORT_SCHEMA)
  assert.deepEqual(report.tool, { name: 'dsh-optimizer', version: '9.9.9' })
  assert.equal(report.capturedAt, '2026-01-01T00:00:00.000Z')
  assert.deepEqual(report.environment, {
    viewport: { width: 1280, height: 720, devicePixelRatio: 2.25 },
    prefersReducedMotion: true,
  })
  assert.equal(report.sampling.diagnosticsEnabled, true)
  assert.equal(report.sampling.sampleLimitPerScenario, 360)
  assert.equal(report.sampling.eventTimingThresholdMs, 16)
  assert.equal(EVENT_DURATION_THRESHOLD, 16)
  assert.deepEqual(report.startup, { domReadyMs: 120, loadMs: 301, fcpMs: 45, resources: 3 })
  assert.deepEqual(report.live.longTasks, 2)
  assert.equal(report.live.longTaskMs, 100)
  assert.equal(report.live.nodes, 42)
  assert.equal(report.live.heapMb, 5)
  assert.deepEqual(report.capabilities, { longTasks: true, eventTiming: true, longAnimationFrames: true })
  assert.deepEqual(report.eventTiming.summary, { count: 2, mean: 52, p95: 80, worst: 80 })
  assert.deepEqual(report.longAnimationFrames, { count: 2, durationMs: 180, blockingMs: 50, worstMs: 120 })
  assert.deepEqual(report.scenarios.workspace, { summary: { count: 1, mean: 32, p95: 32, worst: 32 }, samples: [32] })
  assert.deepEqual(report.scenarios.session.samples, [32])
  assert.deepEqual(report.scenarios.typing.samples, [32])
  assert.equal(report.scenarios.scroll.sessions, 1)
  assert.deepEqual(report.scenarios.scroll.samples, [32, 16])

  const serialized = JSON.stringify(report)
  for (const secret of ['SECRET', 'SecretWorkspace', 'SecretSession', 'message body']) {
    assert.equal(serialized.includes(secret), false)
  }

  monitor.stop()
  assert.equal(world.rafs.size, 0)
  assert.equal(world.observers.every((item) => item.disconnected), true)
  for (const type of ['visibilitychange', 'click', 'input', 'scroll']) {
    assert.equal(world.listenerCount(type), 0)
  }
  assert.equal(monitor.getSnapshot().running, false)
  assert.deepEqual(monitor.getReport({ version: '9.9.9' }).scenarios.workspace.samples, [])
  world.fire('click', { button: 0, target: rowTarget('workspace:ignored') })
  world.frame(2000)
  assert.deepEqual(monitor.getReport({ version: '9.9.9' }).scenarios.workspace.samples, [])
})

test('per-scenario sample windows stay bounded and missing observers degrade safely', () => {
  const world = makeWorld({ supported: [], observer: false })
  const monitor = createPerfMonitor({ window: world.win, document: world.doc })
  monitor.start()
  assert.equal(world.observers.length, 0)
  for (let index = 0; index < 365; index += 1) {
    const base = 1000 + index * 40
    world.state.time = base
    world.fire('click', { button: 0, target: rowTarget('workspace:many') })
    world.frame(base + 16)
    world.frame(base + 32)
  }
  const report = monitor.getReport({ version: '9.9.9' })
  assert.equal(report.scenarios.workspace.samples.length, SCENARIO_WINDOW)
  assert.equal(report.scenarios.workspace.samples.length, 360)
  assert.deepEqual(report.capabilities, { longTasks: false, eventTiming: false, longAnimationFrames: false })
  assert.equal(report.sampling.diagnosticsEnabled, true)
  monitor.dispose()
})
