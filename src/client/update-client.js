/**
 * Tiny same-origin client for the host updater. Every endpoint is POST JSON;
 * the DSH Web server serves this route alongside the plugin's other assets.
 */
export const UPDATE_API = '/dsh-optimizer/api/update'

export function createUpdateClient(fetchImpl = globalThis.fetch) {
  async function call(action, body = {}) {
    if (typeof fetchImpl !== 'function') throw new Error('update service unavailable')
    let response
    try {
      response = await fetchImpl(`${UPDATE_API}/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    } catch {
      throw new Error('update service unavailable')
    }
    let payload
    try { payload = await response.json() } catch { throw new Error('update service returned invalid JSON') }
    if (!response.ok || !payload?.ok) throw new Error(payload?.error || `update service HTTP ${response.status}`)
    return payload.state
  }

  return {
    status: () => call('status'),
    setPrefs: (patch) => call('prefs', patch),
    check: () => call('check', { install: true }),
  }
}
