import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STORAGE_KEY, DEFAULT_SETTINGS, MIN_ZOOM, MAX_ZOOM,
  clampZoom, sanitizeSettings, createSettingsStore,
} from '../src/client/settings.js'

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key) => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => map.set(key, value),
    dump: () => Object.fromEntries(map),
  }
}

test('zoom is clamped to 80–160% and sits on a 5% grid', () => {
  assert.equal(MIN_ZOOM, 0.8)
  assert.equal(MAX_ZOOM, 1.6)
  assert.equal(clampZoom(0.2), 0.8)
  assert.equal(clampZoom(9), 1.6)
  assert.equal(clampZoom(1.04), 1.05)
  assert.equal(clampZoom(1.024), 1)
  assert.equal(clampZoom('1.15'), 1.15)
  assert.equal(clampZoom('not-a-number'), 1)
  assert.equal(clampZoom(NaN), 1)
})

test('settings accept only known, well-typed values', () => {
  assert.deepEqual(sanitizeSettings(null), { ...DEFAULT_SETTINGS })
  assert.deepEqual(sanitizeSettings({
    foldFix: false, lazyHistory: true, smoothZoom: 'yes', reduceMotion: true,
    diagnostics: 1, zoom: 99, injected: 'ignored',
  }), {
    foldFix: false, lazyHistory: true, smoothZoom: true, reduceMotion: true,
    diagnostics: false, rpcShare: true, sidebarUpdate: false, zoom: 1.6,
  })
})

test('new runtime effects can be switched off without disturbing existing preferences', () => {
  const store = createSettingsStore(memoryStorage())
  assert.equal(store.update({ rpcShare: false }), true)
  assert.equal(store.getSnapshot().rpcShare, false)
  assert.equal(store.getSnapshot().foldFix, true)
  assert.equal(store.update({ rpcShare: 'no' }), false)
})

test('the sidebar update entry is off by default and stays an opt-in preference', () => {
  const oldPreferences = memoryStorage({
    [STORAGE_KEY]: JSON.stringify({ zoom: 1.1, rpcShare: true }),
  })
  const oldStore = createSettingsStore(oldPreferences)
  assert.equal(oldStore.getSnapshot().sidebarUpdate, false)
  assert.equal(oldStore.getSnapshot().zoom, 1.1)

  const storage = memoryStorage()
  const store = createSettingsStore(storage)
  assert.equal(DEFAULT_SETTINGS.sidebarUpdate, false)
  assert.equal(store.update({ sidebarUpdate: true }), true)
  assert.equal(JSON.parse(storage.dump()[STORAGE_KEY]).sidebarUpdate, true)
  assert.equal(store.update({ sidebarUpdate: 'yes' }), false)
  assert.equal(store.reset(), true)
  assert.equal(store.getSnapshot().sidebarUpdate, false)
})

test('collapsed-history lazy mounting is on by default and can be turned off', () => {
  const oldPreferences = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ zoom: 1.1 }) })
  assert.equal(createSettingsStore(oldPreferences).getSnapshot().lazyHistory, true)
  const storage = memoryStorage()
  const store = createSettingsStore(storage)
  assert.equal(DEFAULT_SETTINGS.lazyHistory, true)
  assert.equal(store.update({ lazyHistory: false }), true)
  assert.equal(JSON.parse(storage.dump()[STORAGE_KEY]).lazyHistory, false)
  assert.equal(store.update({ lazyHistory: 'yes' }), false)
  assert.equal(store.reset(), true)
  assert.equal(store.getSnapshot().lazyHistory, true)
})

test('store updates, notifies, persists, and resets', () => {
  const storage = memoryStorage()
  const store = createSettingsStore(storage)
  const seen = []
  const unsubscribe = store.subscribe(() => seen.push(store.getSnapshot().zoom))

  assert.equal(store.update({ zoom: 1.25 }), true)
  assert.equal(store.update({ zoom: 1.25 }), false)
  assert.deepEqual(JSON.parse(storage.dump()[STORAGE_KEY]).zoom, 1.25)
  assert.deepEqual(seen, [1.25])

  unsubscribe()
  assert.equal(store.update({ foldFix: false }), true)
  assert.deepEqual(seen, [1.25])
  assert.equal(store.reset(), true)
  assert.deepEqual(store.getSnapshot(), { ...DEFAULT_SETTINGS })
})

test('corrupt or unavailable storage degrades without breaking settings', () => {
  const corrupt = memoryStorage({ [STORAGE_KEY]: '{broken' })
  assert.deepEqual(createSettingsStore(corrupt).getSnapshot(), { ...DEFAULT_SETTINGS })

  const broken = {
    getItem() { throw new Error('denied') },
    setItem() { throw new Error('quota') },
  }
  const store = createSettingsStore(broken)
  assert.equal(store.update({ reduceMotion: true }), true)
  assert.equal(store.getSnapshot().reduceMotion, true)
})
