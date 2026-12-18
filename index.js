/**
 * Host half of dsh-optimizer.
 *
 * Chat fixes and diagnostics live in the page because they need its layout
 * handle. The small updater lives on the host instead: it can fetch the
 * signed/trusted HTTPS release from the repository, verify its layout, write
 * the linked package with a backup, and ask DSH to recompose the plugin.
 */
import { createUpdateRoute, createUpdateService } from './lib/update-host.js'

export const inject = ['webServer']

export function apply(ctx) {
  const updater = createUpdateService({ ctx })
  ctx.effect(() => {
    const stop = updater.start()
    const unregister = ctx.webServer.register({
      kind: 'prefix',
      path: '/dsh-optimizer/api/update',
      handler: createUpdateRoute(updater),
    })
    return () => {
      unregister()
      stop()
    }
  }, 'dsh-optimizer: auto-update service')
}
