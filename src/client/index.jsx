import React from 'react'
import zh from '../../locale/zh.json'
import en from '../../locale/en.json'
import { createSettingsStore } from './settings.js'
import { installStyles } from './styles.js'
import { createFoldFix } from './fold-fix.js'
import { installLazyHistory } from './lazy-history.js'
import { createZoomController } from './zoom-controller.js'
import { createPerfMonitor } from './perf-monitor.js'
import { createOwnCostMeter } from './own-cost.js'
import { installRpcShare } from './rpc-share.js'
import { createUpdateClient } from './update-client.js'
import { createUpdateStore } from './update-store.js'
import { Hud } from './hud.jsx'
import { SettingsSection, SidebarUpdateEntry } from './ui.jsx'

export const inject = ['slots', 'locale']

const NS = 'dsh-optimizer'

/**
 * Client entry. Every piece is an effect: unloading the plugin removes the
 * stylesheet, listeners, HUD, DOM flags, observers and rAF loops.
 */
export function apply(ctx) {
  const win = globalThis.window
  const doc = win?.document
  if (!win || !doc) return

  if (ctx.locale?.register) {
    ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-optimizer: locale dictionaries')
  }
  const t = ctx.locale?.bind ? ctx.locale.bind(NS) : (key) => zh[key] ?? en[key] ?? key

  let storage
  try { storage = win.localStorage } catch { /* memory-only preferences */ }
  const settings = createSettingsStore(storage)
  const ownCost = createOwnCostMeter()
  const monitor = createPerfMonitor({ window: win, document: doc, ownCost })

  ctx.effect(() => installStyles(doc), 'dsh-optimizer: styles')
  ctx.effect(() => createZoomController({ window: win, document: doc, settings, ownCost }).start(), 'dsh-optimizer: zoom')
  ctx.effect(() => createFoldFix({ window: win, document: doc, settings, ownCost }).start(), 'dsh-optimizer: fold fix')
  ctx.effect(() => installLazyHistory(ctx.slots, settings), 'dsh-optimizer: collapsed history lazy mount')
  ctx.effect(() => {
    const controller = installRpcShare({ window: win, settings })
    return () => controller.dispose()
  }, 'dsh-optimizer: share read-only catalog lookups')
  const updater = createUpdateClient()
  const updateStore = createUpdateStore({ updater, document: doc })
  const viewProps = { settings, monitor, t, updateStore }

  ctx.effect(() => updateStore.start(), 'dsh-optimizer: shared update status polling')

  ctx.effect(() => {
    const root = doc.documentElement
    const applyMotion = () => root.toggleAttribute('data-dsh-optimizer-reduce-motion', settings.getSnapshot().reduceMotion)
    applyMotion()
    const unsubscribe = settings.subscribe(applyMotion)
    return () => {
      unsubscribe()
      root.removeAttribute('data-dsh-optimizer-reduce-motion')
    }
  }, 'dsh-optimizer: motion preference')

  ctx.effect(() => {
    const syncSampling = () => {
      if (settings.getSnapshot().diagnostics) monitor.start()
      else monitor.stop()
    }
    syncSampling()
    const unsubscribe = settings.subscribe(syncSampling)
    return () => {
      unsubscribe()
      monitor.stop()
      monitor.dispose()
    }
  }, 'dsh-optimizer: diagnostics sampling')

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'dsh-optimizer',
    order: 35,
    locale: NS,
    label: () => t('section.title'),
  }, (props) => React.createElement(SettingsSection, { ...props, ...viewProps })))

  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'dsh-optimizer-update',
    order: 35,
    locale: NS,
    label: () => t('sidebar.title'),
  }, (props) => React.createElement(SidebarUpdateEntry, { ...props, ...viewProps })))

  // `shell.overlay` is DSH's frame-wide floating seat for status pills and
  // badges. Registering the HUD here avoids appending foreign DOM to <body>
  // and gives unload/destroy lifecycle handling back to the slot owner.
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'dsh-optimizer-hud',
    order: 20,
  }, (props) => React.createElement(Hud, { ...props, ...viewProps })))
}
