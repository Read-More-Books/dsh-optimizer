import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { createFoldFix } from '../src/client/fold-fix.js'

/**
 * A small DSH-shaped DOM with a controllable scroll geometry. It reproduces the
 * part of DSH that matters here: expanding grows the flow; collapsing shrinks
 * it and leaves room below; DSH's own toBottom button restores tail following.
 */
function harness({
  expanded = true,
  following = true,
  expandedHeight = 800,
  collapsedHeight = 500,
  clientHeight = 400,
  dropFollowOnCollapse = true,
  processControl = false,
  spacerDelayFrames = 0,
} = {}) {
  const dom = new JSDOM([
    '<div id="frame">',
    '  <div id="root" data-conversation-overscroll="none">',
    '    <div id="scroller" data-conversation-scroll>',
    '      <div data-chat-flow>',
    processControl
      ? '        <div id="think" data-process-group><button id="row" type="button" data-process-activity="tools" aria-controls="process-body">thinking</button><div>details</div></div>'
      : '        <div id="think" data-variant="think"><div id="row" data-disclosure-row role="button" tabindex="0">thinking</div><div>details</div></div>',
    '      </div>',
    '      <div id="spacer" data-chat-turn-spacer></div>',
    '    </div>',
    '  </div>',
    '  <div class="toBottomSlot"><button id="toBottom" aria-label="回到底部">↓</button></div>',
    '  <input id="composer" />',
    '</div>',
  ].join('\n'), { url: 'http://dsh.local/', pretendToBeVisual: true })
  const { window: win } = dom
  const doc = win.document
  const root = doc.querySelector('#root')
  const scroller = doc.querySelector('#scroller')
  const row = doc.querySelector('#row')
  const think = doc.querySelector('#think')
  const spacer = doc.querySelector('#spacer')
  const button = doc.querySelector('#toBottom')

  let isExpanded = expanded
  let baseHeight = expanded ? expandedHeight : collapsedHeight
  let scrollTop = Math.max(0, expandedHeight - clientHeight)
  let now = 0
  let nextFrame = 1
  const frames = new Map()
  const calls = { nativeBottom: 0 }

  root.toggleAttribute('data-chat-following-tail', following)
  row.setAttribute('aria-expanded', String(expanded))
  think.toggleAttribute('data-expanded', expanded)

  const maxScroll = () => Math.max(0, scroller.scrollHeight - clientHeight)
  Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => clientHeight })
  Object.defineProperty(scroller, 'scrollHeight', {
    configurable: true,
    get: () => baseHeight + (Number.parseFloat(spacer.style.height) || 0),
  })
  Object.defineProperty(scroller, 'scrollTop', {
    configurable: true,
    get: () => Math.min(scrollTop, maxScroll()),
    set: (value) => {
      const next = Number(value)
      if (Number.isFinite(next)) scrollTop = Math.min(maxScroll(), Math.max(0, next))
    },
  })
  scrollTop = Math.min(scrollTop, maxScroll())

  spacer.getBoundingClientRect = () => ({ height: Number.parseFloat(spacer.style.height) || 0 })
  button.getClientRects = () => [{ width: 24, height: 24 }]
  Object.defineProperty(win.performance, 'now', { configurable: true, value: () => now })
  Object.defineProperty(win, 'requestAnimationFrame', {
    configurable: true,
    value: (callback) => {
      const id = nextFrame++
      frames.set(id, callback)
      return id
    },
  })
  Object.defineProperty(win, 'cancelAnimationFrame', {
    configurable: true,
    value: (id) => { frames.delete(id) },
  })

  function setExpanded(next) {
    if (next === isExpanded) return
    isExpanded = next
    think.toggleAttribute('data-expanded', next)
    row.setAttribute('aria-expanded', String(next))
    if (next) {
      // Growing content while at the tail drops DSH's following flag.
      baseHeight = expandedHeight
      root.removeAttribute('data-chat-following-tail')
      spacer.style.removeProperty('height')
    } else {
      baseHeight = collapsedHeight
      if (dropFollowOnCollapse) root.removeAttribute('data-chat-following-tail')
      const leaveFoldRoom = () => {
        if (!isExpanded) spacer.style.height = `${expandedHeight - collapsedHeight}px`
      }
      if (spacerDelayFrames === 0) {
        // The common observed defect: fold room survives after the second fold.
        leaveFoldRoom()
      } else {
        // The real Web build can write its spacer asynchronously after React
        // commits the smaller tree. A fix that stops on the first frame misses it.
        let framesLeft = spacerDelayFrames
        const later = () => {
          if (isExpanded) return
          framesLeft -= 1
          if (framesLeft <= 0) leaveFoldRoom()
          else win.requestAnimationFrame(later)
        }
        win.requestAnimationFrame(later)
      }
    }
  }

  row.addEventListener('click', (event) => {
    if (event.button === 0) setExpanded(!isExpanded)
  })
  row.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setExpanded(!isExpanded)
    }
  })
  button.addEventListener('click', () => {
    calls.nativeBottom++
    root.toggleAttribute('data-chat-following-tail', true)
    scroller.scrollTop = maxScroll()
  })

  let foldFix = true
  const subscribers = new Set()
  const settings = {
    getSnapshot: () => ({ foldFix }),
    subscribe: (callback) => {
      subscribers.add(callback)
      return () => subscribers.delete(callback)
    },
    set: (value) => {
      foldFix = value
      for (const callback of subscribers) callback()
    },
  }
  const disposer = createFoldFix({ window: win, document: doc, settings }).start()

  function click(target = row, button = 0) {
    target.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button }))
  }
  function key(key, target = row) {
    target.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  }
  function wheel(target = scroller) {
    target.dispatchEvent(new win.Event('wheel', { bubbles: true, cancelable: true }))
  }
  /** Let queued rAF callbacks run, advancing fake time by dt per frame. */
  function advance(ms, dt = 16) {
    let left = ms
    while (left > 0) {
      const step = Math.min(dt, left)
      left -= step
      now += step
      const batch = [...frames.values()]
      frames.clear()
      for (const callback of batch) callback(now)
    }
  }

  return {
    dom, win, doc, root, scroller, row, spacer, button, calls, settings, click, key, wheel, advance,
    isExpanded: () => isExpanded,
    pendingFrames: () => frames.size,
    dispose: () => disposer(),
    close() {
      disposer()
      dom.window.close()
    },
  }
}

test('expand then collapse at the tail reclaims the spacer and follows again through DSH own button', () => {
  const h = harness({ expanded: false })
  try {
    h.click()
    assert.equal(h.isExpanded(), true)
    assert.equal(h.root.hasAttribute('data-chat-following-tail'), false)
    h.advance(200)
    assert.equal(h.spacer.style.height, '')

    h.click()
    assert.equal(h.isExpanded(), false)
    assert.equal(h.spacer.style.height, '300px', 'DSH keeps fold room before our repair')
    h.advance(1100) // keep the short guard window to catch deferred DSH spacer writes

    assert.equal(h.spacer.style.height, '')
    assert.equal(h.scroller.scrollTop, 100)
    assert.equal(h.root.hasAttribute('data-chat-following-tail'), true)
    assert.equal(h.calls.nativeBottom, 1)
    assert.equal(h.pendingFrames(), 0)
  } finally {
    h.close()
  }
})

test('process-group button with aria-expanded and no disclosure-row is repaired', () => {
  const h = harness({ expanded: false, processControl: true })
  try {
    assert.equal(h.doc.querySelector('[data-disclosure-row]'), null)
    h.click() // open the plain button used by DSH process groups
    assert.equal(h.isExpanded(), true)
    h.click()
    h.advance(1100)

    assert.equal(h.spacer.style.height, '')
    assert.equal(h.scroller.scrollTop, 100)
    assert.equal(h.root.hasAttribute('data-chat-following-tail'), true)
    assert.equal(h.pendingFrames(), 0)
  } finally {
    h.close()
  }
})

test('reclaims room written several frames after collapse while following is still marked', () => {
  const h = harness({
    expanded: true,
    dropFollowOnCollapse: false,
    spacerDelayFrames: 5,
  })
  try {
    h.scroller.scrollTop = 400
    h.click()
    h.advance(32)
    assert.equal(h.spacer.style.height, '', 'DSH has not written its deferred room yet')
    h.advance(1100)

    assert.equal(h.spacer.style.height, '')
    assert.equal(h.scroller.scrollTop, 100)
    assert.equal(h.root.hasAttribute('data-chat-following-tail'), true)
    assert.equal(h.calls.nativeBottom, 0)
    assert.equal(h.pendingFrames(), 0)
  } finally {
    h.close()
  }
})

test('near-bottom is enough even when DSH has already dropped its following flag', () => {
  const h = harness({ expanded: false, following: false })
  try {
    h.click() // expanded, reader is still at the old tail position
    h.click() // collapse
    h.advance(1100)

    assert.equal(h.spacer.style.height, '')
    assert.equal(h.scroller.scrollTop, 100)
    assert.equal(h.root.hasAttribute('data-chat-following-tail'), true)
    assert.equal(h.calls.nativeBottom, 1)
  } finally {
    h.close()
  }
})

test('not following and away from the tail: never moves or changes the fold room', () => {
  const h = harness({ expanded: true, following: false })
  try {
    h.scroller.scrollTop = 100
    h.click()
    assert.equal(h.isExpanded(), false)
    h.advance(1100)

    assert.equal(h.scroller.scrollTop, 100)
    assert.equal(h.spacer.style.height, '300px')
    assert.equal(h.root.hasAttribute('data-chat-following-tail'), false)
    assert.equal(h.calls.nativeBottom, 0)
    assert.equal(h.pendingFrames(), 0)
  } finally {
    h.close()
  }
})

test('a wheel gesture after opening a tail block forgets the reading intent', () => {
  const h = harness({ expanded: false })
  try {
    h.click() // expand at tail: remembered
    h.wheel()
    h.click() // collapse
    h.advance(1100)

    assert.equal(h.scroller.scrollTop, 100) // still at the old floor, not the new one
    assert.equal(h.spacer.style.height, '300px')
    assert.equal(h.calls.nativeBottom, 0)
  } finally {
    h.close()
  }
})

test('a wheel gesture during collapse wins before the first repair frame', () => {
  const h = harness({ expanded: true })
  try {
    h.scroller.scrollTop = 400
    h.click()
    h.advance(32) // crossed the first tick, not yet SETTLE_START_MS
    h.wheel()
    h.advance(1100)

    assert.equal(h.scroller.scrollTop, 400)
    assert.equal(h.spacer.style.height, '300px')
    assert.equal(h.calls.nativeBottom, 0)
    assert.equal(h.pendingFrames(), 0)
  } finally {
    h.close()
  }
})

test('keyboard activation follows the same path and repairs a keyboard collapse', () => {
  const h = harness({ expanded: false })
  try {
    h.key('Enter')
    assert.equal(h.isExpanded(), true)
    h.key(' ')
    assert.equal(h.isExpanded(), false)
    h.advance(1100)

    assert.equal(h.spacer.style.height, '')
    assert.equal(h.scroller.scrollTop, 100)
    assert.equal(h.root.hasAttribute('data-chat-following-tail'), true)
    assert.equal(h.calls.nativeBottom, 1)
  } finally {
    h.close()
  }
})

test('typing or clicking elsewhere cancels a remembered expansion', () => {
  for (const interrupt of ['typing', 'pointerdown']) {
    const h = harness({ expanded: false })
    try {
      h.click()
      if (interrupt === 'typing') {
        h.key('a', h.doc.querySelector('#composer'))
      } else {
        h.doc.querySelector('#composer').dispatchEvent(new h.win.MouseEvent('pointerdown', { bubbles: true }))
      }
      h.click()
      h.advance(1100)
      assert.equal(h.spacer.style.height, '300px', interrupt)
      assert.equal(h.scroller.scrollTop, 100, interrupt)
      assert.equal(h.calls.nativeBottom, 0, interrupt)
    } finally {
      h.close()
    }
  }
})

test('turning the feature off cancels pending work; turning it back on does not revive it', () => {
  const h = harness({ expanded: false })
  try {
    h.click()
    h.settings.set(false)
    h.click()
    h.advance(1100)
    assert.equal(h.spacer.style.height, '300px')
    assert.equal(h.scroller.scrollTop, 100)

    h.settings.set(true)
    h.advance(1100)
    assert.equal(h.spacer.style.height, '300px')
    assert.equal(h.calls.nativeBottom, 0)
  } finally {
    h.close()
  }
})

test('if DSH is still following, only reclaim room and do not press its button', () => {
  const h = harness({ expanded: true, dropFollowOnCollapse: false })
  try {
    h.scroller.scrollTop = 400
    h.click()
    h.advance(1100)

    assert.equal(h.spacer.style.height, '')
    assert.equal(h.scroller.scrollTop, 100)
    assert.equal(h.root.hasAttribute('data-chat-following-tail'), true)
    assert.equal(h.calls.nativeBottom, 0)
  } finally {
    h.close()
  }
})

test('dispose removes listeners and cancels an in-flight settle without writing layout', () => {
  const h = harness({ expanded: true })
  try {
    h.scroller.scrollTop = 400
    h.click()
    assert.equal(h.pendingFrames() > 0, true, 'repair is deferred to a frame')
    h.dispose()
    h.advance(1100)
    assert.equal(h.spacer.style.height, '300px')
    assert.equal(h.scroller.scrollTop, 400)
    assert.equal(h.calls.nativeBottom, 0)
    assert.equal(h.pendingFrames(), 0)
    h.click() // listeners must be gone after dispose
    assert.equal(h.isExpanded(), true)
    assert.equal(h.spacer.style.height, '')
  } finally {
    h.close()
  }
})
