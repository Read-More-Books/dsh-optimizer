/**
 * One browser-side update snapshot shared by the settings card and the
 * sidebar entry. Keeping polling here means opening either surface never adds
 * another timer or another status request.
 */
export const UPDATE_POLL_MS = 10000

function messageOf(error) {
  return String(error?.message ?? error)
}

export function createUpdateStore({
  updater,
  document: doc = globalThis.document,
  setIntervalFn = globalThis.setInterval,
  clearIntervalFn = globalThis.clearInterval,
  pollMs = UPDATE_POLL_MS,
}) {
  let snapshot = { remote: null, pending: false, error: null }
  let timer = null
  let started = false
  let active = false
  let revision = 0
  let actionInFlight = false
  const listeners = new Set()

  function publish(patch) {
    snapshot = { ...snapshot, ...patch }
    for (const listener of [...listeners]) {
      try { listener() } catch { /* A UI subscriber must never break an update check. */ }
    }
  }

  function isVisible() {
    return !doc || doc.visibilityState !== 'hidden'
  }

  async function refresh() {
    if (!updater || !isVisible()) return snapshot.remote
    if (actionInFlight) return snapshot.remote
    const at = revision
    try {
      const next = await updater.status()
      if (at === revision && !actionInFlight) publish({ remote: next, error: null })
      return next
    } catch (error) {
      if (at === revision && !actionInFlight) publish({ error: messageOf(error) })
      return snapshot.remote
    }
  }

  async function act(operation) {
    if (!updater || actionInFlight) return false
    actionInFlight = true
    revision += 1
    publish({ pending: true, error: null })
    try {
      const next = await operation()
      publish({ remote: next, error: null, pending: false })
      return true
    } catch (error) {
      publish({ error: messageOf(error), pending: false })
      return false
    } finally {
      actionInFlight = false
    }
  }

  function disarm() {
    if (timer !== null) clearIntervalFn(timer)
    timer = null
  }

  function arm() {
    disarm()
    if (started && active && isVisible()) {
      timer = setIntervalFn(() => { void refresh() }, pollMs)
    }
  }

  function onVisibility() {
    active = isVisible()
    if (active) {
      void refresh()
      arm()
    } else {
      disarm()
    }
  }

  function start() {
    if (started) return () => {}
    started = true
    active = isVisible()
    if (doc?.addEventListener) doc.addEventListener('visibilitychange', onVisibility)
    void refresh()
    arm()
    return () => {
      if (!started) return
      started = false
      active = false
      revision += 1
      disarm()
      if (doc?.removeEventListener) doc.removeEventListener('visibilitychange', onVisibility)
      for (const listener of [...listeners]) {
        // The slot components unsubscribe themselves; clearing here releases
        // anything that was missed during an abrupt host teardown.
        listeners.delete(listener)
      }
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start,
    refresh,
    check: () => act(() => updater.check()),
    setAuto: (autoUpdate) => act(() => updater.setPrefs({ autoUpdate })),
    setIntervalMinutes: (intervalMinutes) => act(() => updater.setPrefs({ intervalMinutes })),
  }
}
