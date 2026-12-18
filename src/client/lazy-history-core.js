/**
 * React-free bookkeeping for hiding collapsed process-group members.
 *
 * The group component keeps its header and body containers mounted; only the
 * expensive member list becomes empty while both containers report hidden.
 * Visibility is read from the committed DOM (after DSH's collapse motion), not
 * from React props, so an in-progress animation is never cut short.
 */

const proxies = new WeakMap()

export function isRenderableSlotComponent(value) {
  return value !== null && (typeof value === 'function' || typeof value === 'object')
}

export function isMemberList(value) {
  return Array.isArray(value)
    && value.every((member) => member?.kind === 'node' && typeof member?.key === 'string')
}

/**
 * Keep indexing, length and metadata intact for grouping decisions while
 * replacing the only rendering walk (GroupMembers' members.map).
 */
export function hideMemberList(members) {
  if (!isMemberList(members)) return members
  const cached = proxies.get(members)
  if (cached) return cached
  const proxy = new Proxy(members, {
    get(target, property, receiver) {
      if (property === 'map') return () => []
      return Reflect.get(target, property, receiver)
    },
  })
  proxies.set(members, proxy)
  return proxy
}

export function classifyGroupActionElement(element) {
  if (!element || typeof element.hasAttribute !== 'function') return null
  try {
    if (element.hasAttribute('data-step-process') && element.hasAttribute('data-chat-group-key')) {
      return { part: 'root', groupKey: element.getAttribute('data-chat-group-key') }
    }
    if (element.hasAttribute('data-step-process-body')) {
      const root = element.closest?.('[data-step-process][data-chat-group-key]')
      const groupKey = root?.getAttribute?.('data-chat-group-key')
      if (groupKey) return { part: 'body', groupKey }
    }
  } catch { /* A detached or exotic element is never worth breaking chat for. */ }
  return null
}

export function createLazyHistoryController() {
  const groups = new Map()
  const listeners = new Set()

  function state(groupKey) {
    let record = groups.get(groupKey)
    if (!record) {
      record = { rootHidden: null, bodyHidden: null }
      groups.set(groupKey, record)
    }
    return record
  }

  function isShown(groupKey) {
    return groups.get(groupKey)?.rootHidden === false && groups.get(groupKey)?.bodyHidden === false
  }

  function emit() {
    for (const listener of [...listeners]) {
      try { listener() } catch { /* A visibility listener must not break chat. */ }
    }
  }

  function setPart(groupKey, part, hidden) {
    if (typeof groupKey !== 'string' || (part !== 'root' && part !== 'body')) return
    const record = state(groupKey)
    const key = part === 'root' ? 'rootHidden' : 'bodyHidden'
    const next = hidden === true
    if (record[key] === next) return
    const before = isShown(groupKey)
    record[key] = next
    if (isShown(groupKey) !== before) emit()
  }

  function clear() {
    if (groups.size === 0) return
    groups.clear()
    emit()
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    isShown,
    setPart,
    clear,
    stats() {
      let shown = 0
      let hidden = 0
      for (const key of groups.keys()) {
        if (isShown(key)) shown += 1
        else hidden += 1
      }
      return { tracked: groups.size, shown, hidden }
    },
  }
}
