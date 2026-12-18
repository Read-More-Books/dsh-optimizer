import test from 'node:test'
import assert from 'node:assert/strict'
import { createUpdateStore } from '../src/client/update-store.js'

const tick = () => new Promise((resolve) => setImmediate(resolve))

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function makeDocument() {
  const listeners = new Map()
  return {
    visibilityState: 'visible',
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    removeEventListener(type, listener) {
      listeners.set(type, (listeners.get(type) ?? []).filter((item) => item !== listener))
    },
    fire(type) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener()
    },
    listenerCount(type) { return (listeners.get(type) ?? []).length },
  }
}

function makeClock() {
  let next = 0
  const timers = new Map()
  return {
    setIntervalFn(fn, ms) {
      next += 1
      timers.set(next, { fn, ms })
      return next
    },
    clearIntervalFn(id) { timers.delete(id) },
    tick() { for (const timer of [...timers.values()]) timer.fn() },
    size() { return timers.size },
    delay() { return [...timers.values()][0]?.ms },
  }
}

test('shared update status polls once and pauses while the page is hidden', async () => {
  const doc = makeDocument()
  const clock = makeClock()
  const remote = { status: 'up-to-date', currentVersion: '0.5.0', latestVersion: '0.5.0' }
  let statusCalls = 0
  const store = createUpdateStore({
    updater: {
      status: async () => { statusCalls += 1; return remote },
      check: async () => remote,
      setPrefs: async () => remote,
    },
    document: doc,
    setIntervalFn: clock.setIntervalFn,
    clearIntervalFn: clock.clearIntervalFn,
    pollMs: 4321,
  })

  const stop = store.start()
  await tick()
  assert.equal(statusCalls, 1)
  assert.deepEqual(store.getSnapshot(), { remote, pending: false, error: null })
  assert.equal(clock.size(), 1)
  assert.equal(clock.delay(), 4321)

  clock.tick()
  await tick()
  assert.equal(statusCalls, 2)

  doc.visibilityState = 'hidden'
  doc.fire('visibilitychange')
  assert.equal(clock.size(), 0)
  clock.tick()
  await tick()
  assert.equal(statusCalls, 2)

  doc.visibilityState = 'visible'
  doc.fire('visibilitychange')
  await tick()
  assert.equal(statusCalls, 3)
  assert.equal(clock.size(), 1)

  stop()
  assert.equal(clock.size(), 0)
  assert.equal(doc.listenerCount('visibilitychange'), 0)
  clock.tick()
  await tick()
  assert.equal(statusCalls, 3)
})

test('an action blocks overlapping status refreshes and discards stale replies', async () => {
  const doc = makeDocument()
  const status = deferred()
  const preference = deferred()
  let statusCalls = 0
  let prefCalls = 0
  const store = createUpdateStore({
    updater: {
      status() { statusCalls += 1; return status.promise },
      check() { prefCalls += 1; return preference.promise },
      setPrefs(patch) {
        prefCalls += 1
        assert.deepEqual(patch, { autoUpdate: false })
        return preference.promise
      },
    },
    document: doc,
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  })

  const stop = store.start()
  const auto = store.setAuto(false)
  assert.equal(store.getSnapshot().pending, true)
  assert.equal(store.getSnapshot().remote, null)

  assert.equal(await store.setAuto(true), false)
  assert.equal(await store.refresh(), null)
  assert.equal(prefCalls, 1)
  assert.equal(statusCalls, 1)

  status.resolve({ status: 'available', currentVersion: '0.4.0' })
  await tick()
  assert.equal(store.getSnapshot().remote, null)
  assert.equal(store.getSnapshot().pending, true)

  const fresh = { status: 'up-to-date', currentVersion: '0.5.0', autoUpdate: false }
  preference.resolve(fresh)
  assert.equal(await auto, true)
  assert.equal(store.getSnapshot().pending, false)
  assert.deepEqual(store.getSnapshot(), { remote: fresh, pending: false, error: null })
  assert.equal(statusCalls, 1)
  stop()
})

test('a failed action exposes its message, keeps the last snapshot and can be retried', async () => {
  const doc = makeDocument()
  let attempts = 0
  let notices = 0
  const store = createUpdateStore({
    updater: {
      status: async () => ({ status: 'up-to-date' }),
      check: async () => ({ status: 'idle' }),
      setPrefs: async () => {
        attempts += 1
        if (attempts === 1) throw new Error('disk full')
        return { status: 'up-to-date', autoUpdate: true }
      },
    },
    document: doc,
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  })
  const unsubscribe = store.subscribe(() => { notices += 1 })

  await store.refresh()
  assert.equal(store.getSnapshot().remote.status, 'up-to-date')
  assert.equal(await store.setAuto(true), false)
  assert.equal(store.getSnapshot().error, 'disk full')
  assert.equal(store.getSnapshot().pending, false)
  assert.equal(store.getSnapshot().remote.status, 'up-to-date')
  assert.equal(notices, 3)

  assert.equal(await store.setAuto(true), true)
  assert.equal(store.getSnapshot().error, null)
  assert.equal(store.getSnapshot().remote.autoUpdate, true)
  assert.equal(notices, 5)
  unsubscribe()
})
