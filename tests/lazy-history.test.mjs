import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyGroupActionElement,
  createLazyHistoryController,
  hideMemberList,
  isMemberList,
  isRenderableSlotComponent,
} from '../src/client/lazy-history-core.js'

function element(attributes, parent = null) {
  return {
    hasAttribute(name) { return name in attributes },
    getAttribute(name) { return attributes[name] ?? null },
    closest(selector) {
      if (selector === '[data-step-process][data-chat-group-key]') return parent
      return null
    },
  }
}

test('only process-group containers are classified as visibility sources', () => {
  const root = element({ 'data-step-process': '', 'data-chat-group-key': 'g1' })
  const body = element({ 'data-step-process-body': '' }, root)
  const node = element({ 'data-step-process': '' }, root)
  assert.deepEqual(classifyGroupActionElement(root), { part: 'root', groupKey: 'g1' })
  assert.deepEqual(classifyGroupActionElement(body), { part: 'body', groupKey: 'g1' })
  assert.equal(classifyGroupActionElement(node), null, 'a member node is not a group visibility source')
  assert.equal(classifyGroupActionElement(element({})), null)
  assert.equal(classifyGroupActionElement(null), null)
})

test('a group is shown only after both containers report their committed hidden state', () => {
  const controller = createLazyHistoryController()
  let notifications = 0
  const unsubscribe = controller.subscribe(() => { notifications += 1 })
  assert.equal(controller.isShown('g1'), false, 'unknown groups start in the cheap state')

  controller.setPart('g1', 'root', false)
  assert.equal(controller.isShown('g1'), false)
  assert.equal(notifications, 0)
  controller.setPart('g1', 'body', false)
  assert.equal(controller.isShown('g1'), true)
  assert.equal(notifications, 1)
  controller.setPart('g1', 'body', false)
  assert.equal(notifications, 1, 'unchanged state does not wake subscribers')

  controller.setPart('g1', 'root', true)
  assert.equal(controller.isShown('g1'), false)
  assert.equal(notifications, 2)
  controller.setPart('g1', 'body', true)
  assert.equal(notifications, 2, 'already hidden group needs no extra notification')
  assert.deepEqual(controller.stats(), { tracked: 1, shown: 0, hidden: 1 })

  controller.clear()
  assert.equal(notifications, 3)
  assert.equal(controller.isShown('g1'), false)
  assert.deepEqual(controller.stats(), { tracked: 0, shown: 0, hidden: 0 })
  unsubscribe()
  controller.setPart('g1', 'root', false)
  controller.setPart('g1', 'body', false)
  assert.equal(notifications, 3)
})

test('the hidden member proxy preserves grouping metadata but renders an empty list', () => {
  const members = [
    { kind: 'node', key: 'member-a', content: 'a' },
    { kind: 'node', key: 'member-b', content: 'b' },
  ]
  members.context = 'metadata'
  assert.equal(isMemberList(members), true)
  assert.equal(isMemberList([{ kind: 'node', key: 42 }]), false)
  assert.equal(isMemberList('not-an-array'), false)

  const hidden = hideMemberList(members)
  assert.notEqual(hidden, members)
  assert.equal(hideMemberList(members), hidden, 'same input returns the same proxy for stable snapshots')
  assert.equal(hidden[0].key, 'member-a')
  assert.equal(hidden.length, 2)
  assert.equal(hidden.context, 'metadata')
  assert.deepEqual(hidden.map((member) => member.key), [])
  assert.deepEqual(members.map((member) => member.key), ['member-a', 'member-b'])
  assert.equal(hideMemberList({ not: 'a member list' }).not, 'a member list')
})

test('memo and forwardRef slot components are wrappable even though they are objects', () => {
  const memoComponent = { $$typeof: Symbol.for('react.memo') }
  const forwardRefComponent = { $$typeof: Symbol.for('react.forward_ref') }
  assert.equal(isRenderableSlotComponent(() => null), true)
  assert.equal(isRenderableSlotComponent(memoComponent), true)
  assert.equal(isRenderableSlotComponent(forwardRefComponent), true)
  assert.equal(isRenderableSlotComponent(null), false)
  assert.equal(isRenderableSlotComponent(undefined), false)
  assert.equal(isRenderableSlotComponent('not a component'), false)
})
