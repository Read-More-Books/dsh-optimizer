import test from 'node:test'
import assert from 'node:assert/strict'
import { createOwnCostMeter } from '../src/client/own-cost.js'
import { createPerfMonitor } from '../src/client/perf-monitor.js'

test('own-cost meter reports local milliseconds, bounded percentiles and nested-call accounting', () => {
  let clock = 0
  const meter = createOwnCostMeter({ now: () => clock, windowSize: 2 })
  meter.begin(0)
  const twice = meter.wrap((value) => { clock += 2.5; return value * 2 })
  assert.equal(twice(3), 6)
  assert.deepEqual({ ...meter.snapshot() }, {
    samples: 1,
    totalMs: 2.5,
    meanMs: 2.5,
    p95Ms: 2.5,
    worstMs: 2.5,
    activeMs: 2.5,
    sharePercent: 100,
    windowSamples: 1,
    windowSize: 2,
    scope: 'dsh-optimizer own synchronous callbacks (diagnostics sampling, fold fix, zoom); excludes React rendering, browser work and network waiting',
  })

  const inner = meter.wrap(() => { clock += 1 })
  const outer = meter.wrap(() => { inner(); clock += 1 })
  clock = 10
  outer()
  assert.equal(meter.snapshot(12).samples, 2, 'a nested callback is counted once in its outer callback')
  assert.equal(meter.snapshot(12).totalMs, 4.5)

  meter.record(1)
  meter.record(2)
  meter.record(3)
  const bounded = meter.snapshot(20)
  assert.equal(bounded.samples, 5)
  assert.equal(bounded.totalMs, 10.5)
  assert.equal(bounded.meanMs, 2.1)
  assert.equal(bounded.worstMs, 3)
  assert.equal(bounded.p95Ms, 3)
  assert.equal(bounded.windowSamples, 2)
  assert.equal(bounded.activeMs, 20)
  assert.equal(bounded.sharePercent, 52.5)

  meter.end()
  const stopped = meter.wrap(() => { clock += 5 })
  stopped()
  assert.equal(meter.snapshot(100).samples, 0)
  assert.equal(meter.snapshot(100).totalMs, 0)
  assert.equal(meter.snapshot(100).activeMs, 0)
  assert.equal(meter.snapshot(100).sharePercent, 0)
})

test('diagnostics snapshot and report expose independent self cost only while sampling', () => {
  const listeners = new Map()
  const rafs = new Map()
  let nextRaf = 0
  let clock = 0
  let frameNow = 0
  const win = {
    innerWidth: 1000,
    innerHeight: 700,
    performance: { now: () => clock },
  }
  win.requestAnimationFrame = (callback) => {
    nextRaf += 1
    rafs.set(nextRaf, callback)
    return nextRaf
  }
  win.cancelAnimationFrame = (id) => { rafs.delete(id) }
  const doc = {
    hidden: false,
    getElementsByTagName: () => [],
    addEventListener(type, listener) { listeners.set(type, [...(listeners.get(type) ?? []), listener]) },
    removeEventListener(type, listener) { listeners.set(type, (listeners.get(type) ?? []).filter((item) => item !== listener)) },
  }
  const monitor = createPerfMonitor({ window: win, document: doc })
  monitor.start()
  clock = 3
  for (const callback of [...rafs.values()]) {
    rafs.clear()
    callback(++frameNow)
    clock += 1
  }
  const report = monitor.getReport({ version: 'test' })
  assert.ok(report.selfCost.samples >= 1)
  assert.equal(report.selfCost.totalMs, 0)
  assert.equal(report.selfCost.activeMs, 4)
  assert.equal(report.selfCost.scope.includes('excludes React rendering'), true)
  assert.match(report.selfCost.scope, /network waiting/)
  assert.ok(monitor.getSnapshot().selfCost)
  assert.equal(typeof monitor.getSnapshot().selfCost.sharePercent, 'number')
  monitor.stop()
  assert.equal(monitor.getSnapshot().selfCost.samples, 0)
  assert.equal(monitor.getReport().selfCost.samples, 0)
  monitor.dispose()
})
