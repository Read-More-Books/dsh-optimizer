import React from 'react'
import {
  classifyGroupActionElement,
  createLazyHistoryController,
  hideMemberList,
  isRenderableSlotComponent,
} from './lazy-history-core.js'

const LazyHistoryContext = React.createContext(null)

function createHooks(originalUseChatGroup, originalUseGroupAction, controller) {
  function useLazyChatGroup(groupKey, selector) {
    const context = React.useContext(LazyHistoryContext)
    const enabled = context?.enabled === true && context.controller === controller
    const shown = React.useSyncExternalStore(
      controller.subscribe,
      () => enabled ? controller.isShown(groupKey) : true,
      () => true,
    )
    const wrappedSelector = React.useMemo(() => {
      if (!enabled || shown || typeof selector !== 'function') return selector
      return (group) => hideMemberList(selector(group))
    }, [selector, enabled, shown])
    return originalUseChatGroup(groupKey, wrappedSelector)
  }

  function useLazyGroupAction(hidden, reveal) {
    const ref = originalUseGroupAction(hidden, reveal)
    const context = React.useContext(LazyHistoryContext)
    const enabled = context?.enabled === true && context.controller === controller
    React.useLayoutEffect(() => {
      if (!enabled) return undefined
      const element = ref?.current
      if (!element) return undefined
      const part = classifyGroupActionElement(element)
      if (!part) return undefined
      const report = () => controller.setPart(part.groupKey, part.part, element.hasAttribute('hidden'))
      report()
      let observer
      try {
        const View = element.ownerDocument?.defaultView
        const MutationObserver = View?.MutationObserver ?? globalThis.MutationObserver
        if (typeof MutationObserver === 'function') {
          observer = new MutationObserver(report)
          observer.observe(element, { attributes: true, attributeFilter: ['hidden'] })
        }
      } catch { /* A missing observer must not stop basic visibility reporting. */ }
      return () => { observer?.disconnect() }
    }, [enabled, ref])
    return ref
  }

  return { useChatGroup: useLazyChatGroup, useGroupAction: useLazyGroupAction }
}

export function createLazyHistoryFlow(Original, { settings, controller }) {
  function LazyHistoryFlow(props) {
    const enabled = React.useSyncExternalStore(
      settings.subscribe,
      () => settings.getSnapshot().lazyHistory === true,
      () => false,
    )
    const originalUseChatGroup = props.useChatGroup
    const originalUseGroupAction = props.useGroupAction
    const hooks = React.useMemo(
      () => typeof originalUseChatGroup === 'function' && typeof originalUseGroupAction === 'function'
        ? createHooks(originalUseChatGroup, originalUseGroupAction, controller)
        : null,
      [originalUseChatGroup, originalUseGroupAction, controller],
    )
    React.useEffect(() => {
      if (!enabled) controller.clear()
    }, [enabled])
    const context = React.useMemo(() => ({ enabled: enabled && hooks !== null, controller }), [enabled, hooks])
    if (!hooks) return React.createElement(Original, props)
    return React.createElement(
      LazyHistoryContext.Provider,
      { value: context },
      React.createElement(Original, {
        ...props,
        useChatGroup: hooks.useChatGroup,
        useGroupAction: hooks.useGroupAction,
      }),
    )
  }
  return LazyHistoryFlow
}

/**
 * Wrap the winning conversation.chat.flow component in place, without
 * re-registering it, and restore the original component(s) on unload.
 */
export function installLazyHistory(slots, settings) {
  const controller = createLazyHistoryController()
  const patched = new Map()

  function restore(entry, saved) {
    if (entry.component === saved.wrapped) entry.component = saved.original
    patched.delete(entry)
  }

  function restoreAll() {
    for (const [entry, saved] of [...patched]) restore(entry, saved)
  }

  function sync() {
    const entries = slots.entriesOfSlot?.('conversation.chat.flow') ?? []
    const winners = new Set(entries)
    for (const [entry, saved] of [...patched]) {
      if (!winners.has(entry)) restore(entry, saved)
    }
    for (const entry of entries) {
      if (patched.has(entry) || !isRenderableSlotComponent(entry?.component)) continue
      const original = entry.component
      const wrapped = createLazyHistoryFlow(original, { settings, controller })
      try {
        entry.component = wrapped
      } catch {
        continue
      }
      if (entry.component === wrapped) patched.set(entry, { original, wrapped })
    }
  }

  const disposeInjection = slots.inject('conversation.chat.flow', () => {
    let unsubscribe = () => {}
    try {
      sync()
      unsubscribe = slots.subscribe?.('conversation.chat.flow', sync) ?? unsubscribe
    } catch (error) {
      restoreAll()
      throw error
    }
    return () => {
      unsubscribe()
      restoreAll()
    }
  })

  return () => {
    try { disposeInjection?.() } catch { /* already disposed by the slot owner */ }
    restoreAll()
    controller.clear()
  }
}

export { createLazyHistoryController }
