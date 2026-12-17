import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyRpc, installRpcShare, STATIC_TTL_MS, MERGE_TTL_MS,
} from '../src/client/rpc-share.js'

const BASE = 'http://127.0.0.1:49400/'
const rpcId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function request(method, n, args = {}) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: rpcId(n), method, payload: { args } }),
  }
}

function makeSettings(initial = true) {
  let state = { rpcShare: initial }
  const listeners = new Set()
  return {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    set(value) { state = { rpcShare: value }; for (const listener of listeners) listener() },
  }
}

function makeHarness(settings = makeSettings()) {
  const clock = { value: 1000 }
  const calls = []
  const original = async function (input, init) {
    calls.push({ input, init })
    await Promise.resolve()
    const body = JSON.parse(init.body)
    return new Response(JSON.stringify({
      type: 'server-response', rpcId: body.rpcId, result: { method: body.method, args: body.payload.args },
    }), { status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' } })
  }
  const win = { location: { href: BASE }, fetch: original }
  const controller = installRpcShare({ window: win, settings, now: () => clock.value })
  return { win, original, calls, settings, controller, clock }
}

test('classifier accepts only same-origin POST catalog envelopes', () => {
  assert.deepEqual(classifyRpc('/api/models/catalog', request('models/catalog', 1), BASE), {
    kind: 'static', key: 'models/catalog\n{"method":"models/catalog","payload":{"args":{}},"type":"client-request"}', rpcId: rpcId(1),
  })
  assert.equal(classifyRpc('/api/credentials/describe', request('credentials/describe', 1), BASE).kind, 'merge')
  assert.equal(classifyRpc('http://another-host/api/models/catalog', request('models/catalog', 1), BASE), null)
  assert.equal(classifyRpc('/api/sessions/list', request('session/list', 1), BASE), null)
  assert.equal(classifyRpc('/api/not-models', request('models/catalog', 1), BASE), null)
  assert.equal(classifyRpc('/api/models/catalog', { ...request('models/catalog', 1), method: 'GET' }, BASE), null)
  assert.equal(classifyRpc('/api/models/catalog', { ...request('models/catalog', 1), body: 'not-json' }, BASE), null)
  assert.equal(classifyRpc('/api/models/catalog', { ...request('models/catalog', 1), signal: new AbortController().signal }, BASE).kind, 'static')
  assert.equal(classifyRpc('/api/models/catalog', request('models/catalog', 1), BASE) !== null, true)
})

test('concurrent read-only catalog calls share one network reply with per-caller rpcId', async () => {
  const h = makeHarness()
  const [a, b] = await Promise.all([
    h.win.fetch('/api/models/catalog', request('models/catalog', 1)),
    h.win.fetch('/api/models/catalog', request('models/catalog', 2)),
  ])
  assert.equal(h.calls.length, 1)
  assert.equal((await a.json()).rpcId, rpcId(1))
  const body = await b.json()
  assert.equal(body.rpcId, rpcId(2))
  assert.deepEqual(body.result, { method: 'models/catalog', args: {} })
  assert.deepEqual(h.controller.getStats(), { requests: 2, eligible: 2, shared: 1, inflightHits: 1, cacheHits: 0, network: 1 })
})

test('settled catalog is reused until the static TTL expires, then refreshed', async () => {
  const h = makeHarness()
  await h.win.fetch('/api/models/catalog', request('models/catalog', 1))
  await h.win.fetch('/api/models/catalog', request('models/catalog', 2))
  assert.equal(h.calls.length, 1)
  h.clock.value += STATIC_TTL_MS - 1
  await h.win.fetch('/api/models/catalog', request('models/catalog', 3))
  assert.equal(h.calls.length, 1)
  assert.equal(h.controller.getStats().cacheHits, 2)
  h.clock.value += 2
  await h.win.fetch('/api/models/catalog', request('models/catalog', 4))
  assert.equal(h.calls.length, 2)
})

test('only identical read-only arguments collide; changing credentials refs refreshes', async () => {
  const h = makeHarness()
  await h.win.fetch('/api/credentials/describe', request('credentials/describe', 1, { refs: ['A'] }))
  await h.win.fetch('/api/credentials/describe', request('credentials/describe', 2, { refs: ['A'] }))
  const fresh = await h.win.fetch('/api/credentials/describe', request('credentials/describe', 3, { refs: ['B'] }))
  await fresh.json()
  // Let the shared clone finish before asserting the post-response TTL state.
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(h.calls.length, 2)
  h.clock.value += MERGE_TTL_MS + 1
  const refreshed = await h.win.fetch('/api/credentials/describe', request('credentials/describe', 4, { refs: ['B'] }))
  await refreshed.json()
  assert.equal(h.calls.length, 3)
})

test('write, sync, session, and unknown requests always reach fetch untouched', async () => {
  const h = makeHarness()
  for (const method of ['dynamicCordisRunner/syncInspectManifest', 'session/create', 'account/getBalance']) {
    await h.win.fetch(`/api/${method}`, request(method, 1))
    await h.win.fetch(`/api/${method}`, request(method, 2))
  }
  assert.equal(h.calls.length, 6)
  assert.equal(h.controller.getStats().network, 0)
})

test('one aborted waiter rejects promptly without cancelling the other waiter', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const calls = []
  const win = {
    location: { href: BASE },
    async fetch(input, init) {
      calls.push(init)
      await gate
      const body = JSON.parse(init.body)
      return new Response(JSON.stringify({ type: 'server-response', rpcId: body.rpcId, result: { ok: true } }), {
        status: 200, headers: { 'content-type': 'application/json' },
      })
    },
  }
  installRpcShare({ window: win, settings: makeSettings() })
  const first = new AbortController()
  const second = new AbortController()
  const a = win.fetch('/api/models/catalog', { ...request('models/catalog', 1), signal: first.signal })
  const b = win.fetch('/api/models/catalog', { ...request('models/catalog', 2), signal: second.signal })
  first.abort()
  await assert.rejects(a, (error) => error.name === 'AbortError')
  release()
  const body = await (await b).json()
  assert.equal(body.rpcId, rpcId(2))
  assert.deepEqual(body.result, { ok: true })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].signal, undefined)
})

test('an already aborted waiter never starts or joins a network request', async () => {
  const h = makeHarness()
  const signal = new AbortController()
  signal.abort()
  await assert.rejects(h.win.fetch('/api/models/catalog', { ...request('models/catalog', 1), signal: signal.signal }), (error) => error.name === 'AbortError')
  assert.equal(h.calls.length, 0)
  assert.equal(h.controller.getStats().network, 0)
})

test('disable clears cache; dispose restores the original fetch', async () => {
  const h = makeHarness()
  await h.win.fetch('/api/models/catalog', request('models/catalog', 1))
  h.settings.set(false)
  await h.win.fetch('/api/models/catalog', request('models/catalog', 2))
  assert.equal(h.calls.length, 2)
  h.settings.set(true)
  await h.win.fetch('/api/models/catalog', request('models/catalog', 3))
  assert.equal(h.calls.length, 3)
  h.controller.dispose()
  assert.equal(h.win.fetch, h.original)
  await h.win.fetch('/api/models/catalog', request('models/catalog', 4))
  assert.equal(h.calls.length, 4)
})

test('unusable replies are not cached and concurrent waiters retry once', async () => {
  let calls = 0
  const win = {
    location: { href: BASE },
    async fetch() {
      calls += 1
      return new Response('not json', { status: 200, headers: { 'content-type': 'text/plain' } })
    },
  }
  const controller = installRpcShare({ window: win, settings: makeSettings() })
  const [a, b] = await Promise.all([
    win.fetch('/api/models/catalog', request('models/catalog', 1)),
    win.fetch('/api/models/catalog', request('models/catalog', 2)),
  ])
  assert.equal(await a.text(), 'not json')
  assert.equal(await b.text(), 'not json')
  assert.equal(calls, 2)
  assert.equal(controller.getStats().shared, 1)
})
