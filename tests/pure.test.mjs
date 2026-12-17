import test from 'node:test'
import assert from 'node:assert/strict'
import { zoomBy, createWheelZoomAccumulator, normalizeWheelDelta } from '../src/client/zoom-controller.js'
import { summarizeFrameIntervals, summarizePageLoad } from '../src/client/perf-monitor.js'
import { isNearBottom, isThinkExpanded } from '../src/client/fold-fix.js'
import { VERSION } from '../src/client/version.js'
import { readFileSync } from 'node:fs'

test('visible version stays in lockstep with the package manifest', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(VERSION, pkg.version)
})

test('zoomBy advances on the grid and never leaves its bounds', () => {
  assert.equal(zoomBy(1, 1), 1.05)
  assert.equal(zoomBy(1.6, 99), 1.6)
  assert.equal(zoomBy(0.8, -99), 0.8)
  assert.equal(zoomBy(1, 0), 1)
})

test('wheel accumulator turns a stream of small deltas into whole steps', () => {
  const accumulator = createWheelZoomAccumulator()
  accumulator.add(-10)
  accumulator.add(-40)
  assert.equal(accumulator.takeSteps(), 0)
  accumulator.add(-10)
  accumulator.add(-40)
  // 0.25 + 0.4 + 0.25 + 0.4 = 1.3: a full step and 0.3 carried forward
  assert.equal(accumulator.takeSteps(), 1)
  assert.equal(accumulator.takeSteps(), 0)
})

test('wheel accumulator spends a burst one step per frame and keeps the remainder', () => {
  const accumulator = createWheelZoomAccumulator()
  accumulator.add(-100)
  accumulator.add(-100)
  accumulator.add(-100)
  assert.equal(accumulator.takeSteps(), 1)
  assert.equal(accumulator.hasWholeStep(), true)
  assert.equal(accumulator.takeSteps(), 1)
  assert.equal(accumulator.takeSteps(), 1)
  assert.equal(accumulator.hasWholeStep(), false)
  assert.equal(accumulator.takeSteps(), 0)
  accumulator.add(100)
  accumulator.add(100)
  assert.equal(accumulator.takeSteps(), -1)
  assert.equal(accumulator.hasWholeStep(), true)
})

test('reversing or clearing wheel intent drops the remainder', () => {
  const accumulator = createWheelZoomAccumulator()
  accumulator.add(-80)
  accumulator.add(100) // reversal discards +0.8 and starts fresh at one zoom-out step
  assert.equal(accumulator.takeSteps(), -1)
  accumulator.add(50)
  accumulator.clear()
  accumulator.add(50)
  assert.equal(accumulator.takeSteps(), 0)
  assert.equal(createWheelZoomAccumulator().takeSteps(), 0)
  const invalid = createWheelZoomAccumulator()
  invalid.add(NaN)
  invalid.add(0)
  assert.equal(invalid.takeSteps(), 0)
})

test('wheel delta normalization covers lines and pages', () => {
  assert.equal(normalizeWheelDelta({ deltaY: 100, deltaMode: 0 }, 800), 100)
  assert.equal(normalizeWheelDelta({ deltaY: 3, deltaMode: 1 }, 800), 48)
  assert.equal(normalizeWheelDelta({ deltaY: 1, deltaMode: 2 }, 720), 720)
  assert.equal(normalizeWheelDelta(null, 720), 0)
})

test('frame summary ignores unusable samples and reports fps, p95 and worst', () => {
  assert.deepEqual(summarizeFrameIntervals([]), { fps: 0, p95: 0, worst: 0 })
  assert.deepEqual(summarizeFrameIntervals([0, -5, NaN, Infinity]), { fps: 0, p95: 0, worst: 0 })
  assert.deepEqual(summarizeFrameIntervals([16, 16, 16, 16]), { fps: 63, p95: 16, worst: 16 })
  const summary = summarizeFrameIntervals([10, 10, 10, 20, 110])
  assert.equal(summary.fps, 31) // 1000 / 32ms mean
  assert.equal(summary.p95, 110)
  assert.equal(summary.worst, 110)
})

test('startup baseline reports only available positive timing data', () => {
  assert.deepEqual(summarizePageLoad(null, null, undefined), {
    domReadyMs: null, loadMs: null, fcpMs: null, resources: null,
  })
  assert.deepEqual(summarizePageLoad(
    { domContentLoadedEventEnd: 124.6, loadEventEnd: 260.2 },
    { startTime: 45.2 },
    37,
  ), { domReadyMs: 125, loadMs: 260, fcpMs: 45, resources: 37 })
  assert.deepEqual(summarizePageLoad(
    { domContentLoadedEventEnd: 0, loadEventEnd: NaN },
    { startTime: -1 },
    -2,
  ), { domReadyMs: null, loadMs: null, fcpMs: null, resources: null })
})

test('near-bottom tolerance follows the distance from the tail', () => {
  assert.equal(isNearBottom({ scrollHeight: 1000, clientHeight: 400, scrollTop: 600 }), true)
  assert.equal(isNearBottom({ scrollHeight: 1000, clientHeight: 400, scrollTop: 585 }), true)
  assert.equal(isNearBottom({ scrollHeight: 1000, clientHeight: 400, scrollTop: 500 }), false)
})

test('thinking expansion prefers the header aria state and falls back to data-expanded', () => {
  const aria = (value) => ({ getAttribute: (name) => name === 'aria-expanded' ? value : null })
  assert.equal(isThinkExpanded({ querySelector: () => aria('true') }), true)
  assert.equal(isThinkExpanded({ querySelector: () => aria('false'), hasAttribute: () => true }), false)
  assert.equal(isThinkExpanded({ querySelector: () => null, hasAttribute: (name) => name === 'data-expanded' }), true)
  assert.equal(isThinkExpanded(null), false)
})
