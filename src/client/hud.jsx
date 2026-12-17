import React, { useSyncExternalStore } from 'react'
import { MAX_ZOOM, MIN_ZOOM } from './settings.js'
import { zoomBy } from './zoom-controller.js'

/**
 * Diagnostics pill, rendered through DSH's `shell.overlay` slot. The frame
 * owns mounting and lifecycle; the plugin only supplies a small component.
 */
export function Hud({ settings, monitor, t }) {
  const state = useSyncExternalStore(settings.subscribe, settings.getSnapshot, settings.getSnapshot)
  const snap = useSyncExternalStore(monitor.subscribe, monitor.getSnapshot, monitor.getSnapshot)
  if (!state.diagnostics) return null

  const fps = snap.fps > 0 ? String(Math.round(snap.fps)) : '—'
  const p95 = snap.fps > 0 ? `${Math.round(snap.p95)}ms` : '—'
  const pieces = [
    [`${fps} ${t('hud.fps')}`, 'fps'],
    [`p95 ${p95}`, 'p95'],
    [`${snap.longTasks} ${t('hud.longTasks')}`, 'longTasks'],
  ]
  const setZoom = (zoom) => settings.update({ zoom })

  return (
    <div
      className="dso-hud"
      data-dsh-optimizer-hud=""
      role="status"
      aria-live="off"
      aria-label={pieces.map(([text]) => text).join(' · ')}
    >
      <span className="dso-hud-dot" aria-hidden="true" />
      <span className="dso-hud-metrics">
        {pieces.map(([text, key], index) => (
          <React.Fragment key={key}>
            {index > 0 && <span className="dso-hud-sep" aria-hidden="true">·</span>}
            <span data-metric={key}>{text}</span>
          </React.Fragment>
        ))}
      </span>
      <span className="dso-hud-zoom">
        <button
          type="button" className="dso-hud-step" title={t('hud.zoomOut')} aria-label={t('hud.zoomOut')}
          disabled={state.zoom <= MIN_ZOOM} onClick={() => setZoom(zoomBy(state.zoom, -1))}
        >−</button>
        <button
          type="button" className="dso-hud-value" title={t('hud.zoomReset')} aria-label={t('hud.zoomReset')}
          onClick={() => setZoom(1)}
        >{Math.round(state.zoom * 100)}%</button>
        <button
          type="button" className="dso-hud-step" title={t('hud.zoomIn')} aria-label={t('hud.zoomIn')}
          disabled={state.zoom >= MAX_ZOOM} onClick={() => setZoom(zoomBy(state.zoom, 1))}
        >+</button>
      </span>
    </div>
  )
}
