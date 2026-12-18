/** Versioned, sanitized browser-local settings for dsh-optimizer. */

export const STORAGE_KEY = 'dsh-optimizer:v1:settings'
export const MIN_ZOOM = 0.8
export const MAX_ZOOM = 1.6
export const ZOOM_STEP = 0.05

export const DEFAULT_SETTINGS = Object.freeze({
  foldFix: true,
  lazyHistory: false,
  smoothZoom: true,
  reduceMotion: false,
  diagnostics: false,
  rpcShare: true,
  sidebarUpdate: false,
  zoom: 1,
})

/** Keep zoom on a predictable 5% grid and inside a safe layout range. */
export function clampZoom(value) {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return 1
  const stepped = Math.round(numeric / ZOOM_STEP) * ZOOM_STEP
  return Number(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, stepped)).toFixed(2))
}

/** Accept only known fields and their expected primitive types. */
export function sanitizeSettings(raw) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  const bool = (key, fallback) => typeof input[key] === 'boolean' ? input[key] : fallback
  return {
    foldFix: bool('foldFix', DEFAULT_SETTINGS.foldFix),
    lazyHistory: bool('lazyHistory', DEFAULT_SETTINGS.lazyHistory),
    smoothZoom: bool('smoothZoom', DEFAULT_SETTINGS.smoothZoom),
    reduceMotion: bool('reduceMotion', DEFAULT_SETTINGS.reduceMotion),
    diagnostics: bool('diagnostics', DEFAULT_SETTINGS.diagnostics),
    rpcShare: bool('rpcShare', DEFAULT_SETTINGS.rpcShare),
    sidebarUpdate: bool('sidebarUpdate', DEFAULT_SETTINGS.sidebarUpdate),
    zoom: clampZoom(input.zoom ?? DEFAULT_SETTINGS.zoom),
  }
}

/**
 * Tiny external store. Storage failures (private mode, quota, missing
 * localStorage) degrade to in-memory preferences without breaking chat.
 */
export function createSettingsStore(storage = globalThis.localStorage) {
  function read() {
    try {
      const raw = storage?.getItem(STORAGE_KEY)
      if (raw) return sanitizeSettings(JSON.parse(raw))
    } catch {
      // A corrupt or unavailable settings entry must never block the page.
    }
    return sanitizeSettings(DEFAULT_SETTINGS)
  }

  let state = read()
  const listeners = new Set()

  function persist() {
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // Preferences still work for this page when persistence is unavailable.
    }
  }

  function emit() {
    for (const listener of [...listeners]) listener()
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    update(patch) {
      const candidate = { ...state }
      // A wrongly typed field in a patch is ignored, not allowed to reset the
      // value the user already chose. Unknown fields are dropped below.
      for (const [key, value] of Object.entries(patch ?? {})) {
        if (key in candidate && typeof value === typeof candidate[key]) candidate[key] = value
      }
      const next = sanitizeSettings(candidate)
      if (Object.keys(next).every((key) => next[key] === state[key])) return false
      state = next
      persist()
      emit()
      return true
    },
    reset() {
      state = sanitizeSettings(DEFAULT_SETTINGS)
      persist()
      emit()
      return true
    },
  }
}
