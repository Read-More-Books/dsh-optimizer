/**
 * Returns chat space to the tail after a reader folds a disclosure again.
 *
 * DSH pages closed rows above the reader by writing an inline-height turn
 * spacer. That is useful while reading history, but after a click-collapse at
 * the tail the spacer can stay behind (and DSH's `data-chat-following-tail`
 * flag stays set), leaving a blank band above the composer.
 *
 * This fix is deliberately scoped:
 *   1. remember an expansion that started at the tail;
 *   2. after that same control collapses, keep checking briefly for DSH's
 *      deferred fold room and reclaim it, then land at the real floor;
 *   3. ask DSH's own "to bottom" button to restore following only if its flag
 *      was actually dropped;
 *   4. stand down as soon as the reader scrolls, types or clicks elsewhere.
 *
 * Controls are identified by their ARIA state, not by the thinking block's
 * private DOM shape: DSH also collapses process groups with a plain
 * `button[aria-expanded]` which has no `[data-disclosure-row]` ancestor.
 */

const DISCLOSURE_SELECTOR = '[data-disclosure-row], button[aria-expanded]'
const THINK_SELECTOR = '[data-variant="think"]'
const HEADER_SELECTOR = '[data-disclosure-row]'
const SPACER_SELECTOR = '[data-chat-turn-spacer]'
const FOLLOW_ATTRIBUTE = 'data-chat-following-tail'
const FOLLOW_THRESHOLD = 24
const SETTLE_WINDOW_MS = 1000
const SETTLE_START_MS = 48
const EXPAND_GRACE_MS = 1500

export function isNearBottom(scroller, threshold = FOLLOW_THRESHOLD) {
  return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= threshold
}

/** Retained for the pure helper API; the fix itself reads aria-expanded directly. */
export function isThinkExpanded(think) {
  const row = think?.querySelector?.(HEADER_SELECTOR)
  const aria = row?.getAttribute?.('aria-expanded')
  if (aria === 'true') return true
  if (aria === 'false') return false
  return think?.hasAttribute?.('data-expanded') === true
}

// The chat's own button is a sibling of the ChatView root, inside its frame.
// DSH ships these eight translations; matching the label keeps us away from the
// turn navigator and every other button in that frame.
const TO_BOTTOM_LABELS = new Set([
  '回到底部', 'Back to bottom', '最下部へ戻る', 'Volver al fondo',
  'Retour en bas', 'Zurück nach unten', 'Вернуться к низу', 'De volta ao fundo',
])

/**
 * Locate the chat-scoped scrollport and its ChatView root from a control.
 * A control can sit inside nested slot wrappers, so "nearest flow" alone is
 * unreliable. The always-present overscroll marker identifies the view; its
 * spacer's parent is the chat scroll box, promoted to the shared scrollport
 * when DSH wraps the conversation in one.
 */
function chatContext(node) {
  const root = node?.closest?.('[data-conversation-overscroll]')
    ?? node?.closest?.(`[${FOLLOW_ATTRIBUTE}]`)
    ?? null
  const ownScroll = root?.querySelector?.(SPACER_SELECTOR)?.parentElement ?? null
  let fallback = ownScroll
  if (!fallback) {
    let flow = node?.closest?.('[data-chat-flow]') ?? null
    for (let parent = flow?.parentElement; parent; parent = parent.parentElement) {
      if (parent.matches?.('[data-chat-flow]')) flow = parent
    }
    fallback = flow?.parentElement ?? null
  }
  const scroller = fallback?.closest?.('[data-conversation-scroll]') ?? fallback
  return { root, scroller }
}

export function findToBottomButton(node) {
  const root = chatContext(node).root
  const frame = root?.parentElement
  if (!frame?.querySelectorAll) return null
  for (const button of frame.querySelectorAll('button[aria-label]')) {
    if (root.contains?.(button)) continue
    if (!TO_BOTTOM_LABELS.has(button.getAttribute?.('aria-label')?.trim())) continue
    if (button.disabled === true) continue
    if (typeof button.getClientRects === 'function' && button.getClientRects().length === 0) continue
    return button
  }
  return null
}

function expanded(row) {
  return row?.getAttribute?.('aria-expanded') === 'true'
}

function interactiveAncestor(target, row) {
  let node = target
  if (!node?.closest) return null
  const interactive = node.closest('button, a, input, textarea, select, [role="button"], [role="link"]')
  return interactive && interactive !== row && row.contains(interactive) ? interactive : null
}

/**
 * Find the disclosure's own activation control inside a ChatView.
 * A button without aria-expanded is ordinary chrome and is ignored.
 */
function disclosureOf(node) {
  if (!node?.closest) return null
  const row = node.closest(DISCLOSURE_SELECTOR)
  if (!row?.hasAttribute?.('aria-expanded')) return null
  if (interactiveAncestor(node, row)) return null
  const { root, scroller } = chatContext(row)
  if (!root || !scroller) return null
  return { row, root, scroller }
}

export function createFoldFix({ window: win, document: doc, settings, ownCost }) {
  let disposed = false
  let started = false
  let frame = 0
  let opened = null
  let settle = null
  let unsubscribe = null

  const clock = () => win.performance?.now?.() ?? Date.now()
  const enabled = () => settings.getSnapshot().foldFix

  function isFollowing(scroller, row) {
    // DSH marks the ChatView root, which is always an ancestor of the control.
    if (!row?.closest) return false
    return row.closest(`[${FOLLOW_ATTRIBUTE}]`) !== null
  }

  function wasPinned(scroller, row) {
    return isFollowing(scroller, row) || isNearBottom(scroller)
  }

  function clearOpened() {
    opened = null
  }

  function endSettle() {
    if (!settle) return
    settle = null
    if (frame) win.cancelAnimationFrame(frame)
    frame = 0
  }

  function schedule() {
    if (!frame && settle) frame = win.requestAnimationFrame(tracked.tick)
  }

  function reclaim(s) {
    const scroller = s.scroller
    const spacer = s.root?.querySelector?.(SPACER_SELECTOR)
      ?? scroller?.querySelector?.(SPACER_SELECTOR)
    if (spacer?.style.height) {
      // Empty is DSH's canonical zero for its turn spacer. Removing the
      // property (rather than pinning 0px) also makes disable/unload clean.
      spacer.style.removeProperty('height')
    }
    const floor = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    if (Math.abs(scroller.scrollTop - floor) > 0.5) scroller.scrollTop = floor
    return { spacer, spacerHeight: Number.parseFloat(spacer?.style.height) || 0 }
  }

  function tick() {
    frame = 0
    if (disposed || !settle) return
    const s = settle
    if (!s.row.isConnected || !s.scroller.isConnected) {
      endSettle()
      return
    }

    const now = clock()
    if (expanded(s.row)) {
      if (s.collapsedAt !== null) {
        // DSH has reopened it (for example the user clicked again): not a
        // collapse any more. The click handler starts a new intent if needed.
        endSettle()
        return
      }
      // React/DOM work can be delayed after the click event; don't start the
      // reclaim clock until the control has actually become collapsed.
      if (now - s.startedAt > EXPAND_GRACE_MS) endSettle()
      else schedule()
      return
    }

    if (s.collapsedAt === null) s.collapsedAt = now
    const collapsedFor = now - s.collapsedAt
    if (collapsedFor >= SETTLE_START_MS) {
      const { spacerHeight } = reclaim(s)
      // DSH may leave its following flag set while still writing fold room
      // asynchronously (the real Web build does). Therefore seeing the flag is
      // NOT a reason to stop: keep watching until this short window closes.
      if (!s.clickedNative && spacerHeight <= 1 && !isFollowing(s.scroller, s.row)) {
        const button = findToBottomButton(s.row)
        if (button) {
          s.clickedAt = now
          try {
            button.click()
            s.clickedNative = true
          } catch { /* retry on the next frame; layout is still fixed */ }
        }
      }
    }

    if (collapsedFor >= SETTLE_WINDOW_MS) {
      // Final reclaim after transitions and any async DSH layout work.
      if (!expanded(s.row)) reclaim(s)
      endSettle()
      return
    }
    schedule()
  }

  function beginSettle({ row, scroller, root }) {
    if (!row || !scroller) return
    endSettle()
    settle = {
      row,
      scroller,
      root: root ?? null,
      startedAt: clock(),
      collapsedAt: null,
      clickedNative: false,
      clickedAt: 0,
    }
    schedule()
  }

  /** Input decision shared by keydown and click. */
  function inspectActivation(event) {
    if (event?.defaultPrevented) return null
    const target = event.target
    const hit = disclosureOf(target)
    if (!hit) return null
    return { ...hit, expanded: expanded(hit.row) }
  }

  function onKeyDown(event) {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
    const isActivation = event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar'
    if (!isActivation) return
    handleActivation(event)
  }

  function onClick(event) {
    if (typeof event.button === 'number' && event.button !== 0) return
    handleActivation(event)
  }

  function handleActivation(event) {
    if (!enabled() || disposed) return
    const hit = inspectActivation(event)
    if (!hit) return
    const { row, scroller, root, expanded: isExpanded } = hit

    if (isExpanded) {
      // Clicking an expanded control is a collapse. Act only for a control the
      // reader opened from the tail, or one visibly pinned right now.
      const known = opened?.row === row && opened.scroller === scroller
      if (settle) endSettle()
      if (opened && !known) opened = null
      if (known || wasPinned(scroller, row)) {
        opened = null
        beginSettle({ row, scroller, root })
      }
      return
    }

    // Clicking a collapsed control is an expansion. Remember only tail reads.
    // A quick re-expand during our short settle is the same reading session.
    const wasSettling = settle?.row === row
    if (settle) endSettle()
    opened = wasSettling || wasPinned(scroller, row)
      ? { row, scroller, root, openedAt: clock() }
      : null
  }

  function onPointerDown(event) {
    if (!opened && !settle) return
    const target = event.target
    if (!target?.closest) return
    // The header pointerdown precedes its collapse click: keep the intent.
    // Every other pointer action is the reader taking over; stand down fully.
    const header = settle ? settle.row : opened ? opened.row : null
    if (header && target.closest(DISCLOSURE_SELECTOR) === header) return
    clearOpened()
    endSettle()
  }

  function onWheel() {
    if (!opened && !settle) return
    clearOpened()
    endSettle()
  }

  function onScrollIntent(event) {
    if (!opened && !settle) return
    const target = event.target
    if (!target?.closest) return
    // Typing anywhere, including the composer, ends the pending intent.
    if (target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
      clearOpened()
      endSettle()
      return
    }
    const scrollKeys = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])
    if (!scrollKeys.has(event.key)) return
    clearOpened()
    endSettle()
  }

  function onSettings() {
    if (!enabled()) {
      clearOpened()
      endSettle()
    }
  }

  const tracked = {
    tick: ownCost ? ownCost.wrap(tick) : tick,
    onClick: ownCost ? ownCost.wrap(onClick) : onClick,
    onKeyDown: ownCost ? ownCost.wrap(onKeyDown) : onKeyDown,
    onPointerDown: ownCost ? ownCost.wrap(onPointerDown) : onPointerDown,
    onWheel: ownCost ? ownCost.wrap(onWheel) : onWheel,
    onScrollIntent: ownCost ? ownCost.wrap(onScrollIntent) : onScrollIntent,
  }

  function start() {
    if (started || disposed) return
    started = true
    win.addEventListener('click', tracked.onClick, true)
    win.addEventListener('keydown', tracked.onKeyDown, true)
    win.addEventListener('pointerdown', tracked.onPointerDown, true)
    win.addEventListener('wheel', tracked.onWheel, { capture: true, passive: true })
    win.addEventListener('keydown', tracked.onScrollIntent, true)
    unsubscribe = settings.subscribe(onSettings)
    return () => {
      disposed = true
      started = false
      win.removeEventListener('click', tracked.onClick, true)
      win.removeEventListener('keydown', tracked.onKeyDown, true)
      win.removeEventListener('pointerdown', tracked.onPointerDown, true)
      win.removeEventListener('wheel', tracked.onWheel, true)
      win.removeEventListener('keydown', tracked.onScrollIntent, true)
      unsubscribe?.()
      unsubscribe = null
      clearOpened()
      endSettle()
    }
  }

  return { start }
}

export { FOLLOW_THRESHOLD, SETTLE_WINDOW_MS, SETTLE_START_MS }
