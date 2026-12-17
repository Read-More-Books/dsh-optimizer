/**
 * Share idempotent, read-only RPC catalog lookups made during the same screen
 * transition. Nothing here writes, streams, or caches session data. A
 * caller's AbortSignal still rejects its own promise, without cancelling the
 * shared network leg for other waiters.
 *
 * The envelope is DSH's current client-request/server-response transport:
 * callers match replies by the top-level rpcId, so a shared network reply is
 * rewritten per caller before being returned.
 */

export const STATIC_TTL_MS = 5 * 60 * 1000
export const MERGE_TTL_MS = 800

/** Lists that only change after the page is remounted (or after minutes). */
export const STATIC_RPC_METHODS = Object.freeze(new Set([
  'models/catalog',
  'agentPresets/list',
  'commands/list',
  'skills/list',
  'permissionPresets/catalog',
  'schedule/catalog',
  'web/listProviders',
  'llm/listProviders',
  'llm/listConfigurableProviders',
]))

/** Fast-changing read-only descriptions: only collapse an immediate burst. */
export const MERGE_RPC_METHODS = Object.freeze(new Set([
  'credentials/describe',
]))

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key])
    return out
  }
  return value
}

/**
 * Return null for anything we cannot prove is a safe catalog lookup. URL,
 * method, envelope type and a JSON string body must all agree.
 */
export function classifyRpc(input, init, baseUrl) {
  try {
    if (typeof input !== 'string' || !init || typeof init.body !== 'string') return null
    if (String(init.method ?? '').toUpperCase() !== 'POST') return null
    const url = new URL(input, baseUrl)
    if (url.origin !== new URL(baseUrl).origin) return null
    const request = JSON.parse(init.body)
    if (!request || request.type !== 'client-request') return null
    const { method, rpcId } = request
    if (typeof method !== 'string' || typeof rpcId !== 'string') return null
    const kind = STATIC_RPC_METHODS.has(method)
      ? 'static'
      : MERGE_RPC_METHODS.has(method) ? 'merge' : null
    if (!kind || url.pathname !== `/api/${method}`) return null
    // The caller identity is transport metadata, not part of the query.
    const { rpcId: _omit, ...query } = request
    return { kind, key: `${method}\n${JSON.stringify(canonical(query))}`, rpcId }
  } catch {
    return null
  }
}

function replay(raw, rpcId) {
  let text = raw.text
  try {
    const parsed = JSON.parse(text)
    if (parsed && typeof parsed === 'object' && typeof parsed.rpcId === 'string') {
      parsed.rpcId = rpcId
      text = JSON.stringify(parsed)
    }
  } catch {
    return new Response(raw.text, { status: raw.status, statusText: raw.statusText, headers: raw.headers })
  }
  return new Response(text, { status: raw.status, statusText: raw.statusText, headers: raw.headers })
}

function abortError(signal) {
  return signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}

/** Preserve caller cancellation without letting one caller cancel a shared reply. */
function withSignal(promise, signal) {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortError(signal))
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError(signal))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value) },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

/**
 * Wrap window.fetch while enabled. The primary caller still receives its
 * original Response; secondary callers get a fresh Response with their own
 * rpcId. Disabling or disposing clears the small lookup table immediately.
 */
export function installRpcShare({ window: win, settings, now = () => Date.now(), ttlStatic = STATIC_TTL_MS } = {}) {
  const original = win?.fetch
  if (typeof original !== 'function') return { dispose() {}, getStats: () => ({ requests: 0, eligible: 0, shared: 0 }) }
  const baseUrl = win.location?.href ?? 'http://localhost/'
  const stats = { requests: 0, eligible: 0, shared: 0, inflightHits: 0, cacheHits: 0, network: 0 }
  const entries = new Map()
  let enabled = settings?.getSnapshot ? settings.getSnapshot().rpcShare : settings?.rpcShare
  enabled = enabled !== false
  let disposed = false

  function prune() {
    const time = now()
    for (const [key, entry] of entries) if (entry.expires <= time) entries.delete(key)
  }

  function wrappedFetch(input, init) {
    stats.requests += 1
    if (!enabled || disposed) return original.call(this, input, init)
    const request = classifyRpc(input, init, baseUrl)
    if (!request) return original.call(this, input, init)
    stats.eligible += 1
    const callerSignal = init.signal
    if (callerSignal?.aborted) return Promise.reject(abortError(callerSignal))
    prune()
    const { key, kind, rpcId } = request
    const existing = entries.get(key)
    if (existing) {
      stats.shared += 1
      if (existing.inflight) stats.inflightHits += 1
      else stats.cacheHits += 1
      return withSignal(existing.result.then((raw) => raw ? replay(raw, rpcId) : original.call(this, input, init)), callerSignal)
    }

    stats.network += 1
    const startedAt = now()
    // DSH attaches a per-request AbortSignal. Passing the first caller's one
    // to a shared request would let that caller cancel every waiter, so the
    // shared network leg is deliberately signal-free; each caller still races
    // its own signal and rejects promptly on abort.
    const { signal: _callerSignal, ...sharedInit } = init
    const response = original.call(this, input, sharedInit)
    const entry = { inflight: true, expires: Infinity, result: null }
    entry.result = response.then(async (res) => {
      if (!res?.ok) return null
      try {
        const text = await res.clone().text()
        const parsed = JSON.parse(text)
        if (!parsed || typeof parsed !== 'object' || typeof parsed.rpcId !== 'string') return null
        const headers = new Headers()
        for (const [name, value] of res.headers) {
          if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(name.toLowerCase())) headers.set(name, value)
        }
        return { text, status: res.status, statusText: res.statusText, headers }
      } catch {
        return null
      }
    }).catch(() => null)
    entries.set(key, entry)
    entry.result.then((raw) => {
      if (entries.get(key) !== entry) return
      if (!raw || disposed || !enabled) {
        entries.delete(key)
        return
      }
      const ttl = kind === 'static' ? ttlStatic : MERGE_TTL_MS
      if (ttl <= 0) {
        entries.delete(key)
        return
      }
      entry.inflight = false
      // Bound the TTL from the call start so a slow reply never extends a
      // catalog's freshness window beyond its configured lifetime.
      entry.expires = startedAt + ttl
    })
    // The primary caller already owns the original Response. If its clone
    // could not be cached (non-JSON, HTTP error, abort), hand that same
    // response back instead of issuing a second request.
    return withSignal(entry.result.then((raw) => raw ? replay(raw, rpcId) : response), callerSignal)
  }

  const unsubscribe = settings?.subscribe?.(() => {
    const next = settings.getSnapshot().rpcShare !== false
    if (next !== enabled) {
      enabled = next
      entries.clear()
    }
  })
  win.fetch = wrappedFetch
  return {
    getStats: () => ({ ...stats }),
    dispose() {
      if (disposed) return
      disposed = true
      enabled = false
      entries.clear()
      unsubscribe?.()
      if (win.fetch === wrappedFetch) win.fetch = original
    },
  }
}
