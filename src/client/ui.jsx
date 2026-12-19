import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from './settings.js'
import { zoomBy } from './zoom-controller.js'
import { VERSION } from './version.js'

function Icon({ name }) {
  const common = {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7,
    strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false,
  }
  if (name === 'gauge') return (
    <svg {...common}>
      <path d="M4.2 17a8.8 8.8 0 1 1 15.6 0" />
      <path d="M12 14l3.7-4.7" />
      <circle cx="12" cy="14" r="1.45" fill="currentColor" stroke="none" />
      <path d="M5.8 19.3h12.4" opacity=".45" />
    </svg>
  )
  if (name === 'fold') return (
    <svg {...common}>
      <path d="M6.5 8.2L12 13.2l5.5-5" />
      <path d="M6.5 13.5L12 18.5l5.5-5" />
      <path d="M5 4.5h14" opacity=".45" />
    </svg>
  )
  if (name === 'history') return (
    <svg {...common}>
      <path d="M5 6.5h14M5 11.5h14M5 16.5h8" opacity=".65" />
      <path d="M17 14.5v5M14.5 17h5" />
    </svg>
  )
  if (name === 'zoom') return (
    <svg {...common}>
      <circle cx="10.8" cy="10.8" r="5.6" />
      <path d="M15 15l4.3 4.3M8.4 10.8h4.8M10.8 8.4v4.8" />
    </svg>
  )
  if (name === 'motion') return (
    <svg {...common}>
      <path d="M4 8.5h11.5a2.5 2.5 0 1 0-2.3-3.5" />
      <path d="M4 12.5h15a2.2 2.2 0 1 1-2 3" />
      <path d="M4 16.5h8.5a2 2 0 1 1-1.8 2.8" opacity=".6" />
    </svg>
  )
  if (name === 'pulse') return (
    <svg {...common}>
      <path d="M3.5 12h4l2.1-5.2 4 10.4 2.2-5.2h4.7" />
    </svg>
  )
  if (name === 'network') return (
    <svg {...common}>
      <path d="M5 7.2h14M5 12h14M5 16.8h14" opacity=".5" />
      <circle cx="8.2" cy="7.2" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="15.8" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="10" cy="16.8" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
  if (name === 'update') return (
    <svg {...common}>
      <path d="M19 8.5a7.6 7.6 0 0 0-13.2-2.8L4 7.5" />
      <path d="M4 4v3.6h3.6M5 15.5a7.6 7.6 0 0 0 13.2 2.8L20 16.5" />
      <path d="M20 20v-3.6h-3.6" />
    </svg>
  )
  if (name === 'lock') return (
    <svg {...common}>
      <rect x="5" y="10.2" width="14" height="9.6" rx="2.2" />
      <path d="M8.2 10.2V7.7a3.8 3.8 0 0 1 7.6 0v2.5" />
      <path d="M12 14.2v2" opacity=".6" />
    </svg>
  )
  return null
}

function StatusSwitch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label}
      className="dso-switch" disabled={disabled} onClick={() => onChange(!checked)}
    >
      <span aria-hidden="true" />
    </button>
  )
}

function Row({ labelId, label, desc, control }) {
  return (
    <div className="dso-row">
      <div className="dso-row-copy">
        <span className="dso-row-label" id={labelId}>{label}</span>
        <p className="dso-row-desc">{desc}</p>
      </div>
      <div className="dso-row-control">{control}</div>
    </div>
  )
}

function Card({ icon, title, subtitle, children }) {
  return (
    <section className="dso-card">
      <header className="dso-card-head">
        <div className="dso-card-icon"><Icon name={icon} /></div>
        <div className="dso-card-titles">
          <h3 className="dso-card-title">{title}</h3>
          <p className="dso-card-subtitle">{subtitle}</p>
        </div>
      </header>
      <div className="dso-card-body">{children}</div>
    </section>
  )
}

function formatUpdateTime(value, t) {
  if (!Number.isFinite(value)) return '—'
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return t('update.unknownTime')
  }
}

function updateView(remote, pending, localError, t) {
  const status = remote?.status ?? 'idle'
  const current = remote?.currentVersion ?? VERSION
  const latest = remote?.latestVersion
  const statusText = {
    idle: t('update.status.idle'),
    checking: t('update.status.checking'),
    available: t('update.status.available'),
    'up-to-date': t('update.status.upToDate'),
    installing: t('update.status.installing'),
    updated: t('update.status.updated'),
    'restart-required': t('update.status.restartRequired'),
    error: t('update.status.error'),
  }[status] ?? t('update.status.idle')
  const statusDesc = {
    available: t('update.available').replace('{version}', latest ?? '—').replace('{current}', current),
    'up-to-date': t('update.upToDate').replace('{version}', current),
    updated: t('update.updated').replace('{version}', remote?.lastInstalled?.version ?? current),
    'restart-required': t('update.restartRequired'),
  }[status]
  const errorText = localError ?? (status === 'error' ? remote?.error : null)
  return { status, current, latest, statusText, statusDesc, errorText }
}

function UpdateCard({ t, updateStore, settings }) {
  const { remote, pending, error: localError } = useSyncExternalStore(
    updateStore.subscribe, updateStore.getSnapshot, updateStore.getSnapshot,
  )
  const state = useSyncExternalStore(settings.subscribe, settings.getSnapshot, settings.getSnapshot)
  const { status, current, latest, statusText, statusDesc, errorText } = updateView(remote, pending, localError, t)
  const interval = remote?.intervalMinutes ?? 360
  const options = remote?.intervalOptions ?? [30, 60, 180, 360, 720, 1440]
  const busyNow = pending || remote?.busy

  return (
    <Card icon="update" title={t('update.title')} subtitle={t('update.subtitle')}>
      <Row
        labelId="dso-sidebar-update-label" label={t('sidebar.visibilityLabel')} desc={t('sidebar.visibilityDesc')}
        control={<StatusSwitch checked={state.sidebarUpdate} onChange={(value) => settings.update({ sidebarUpdate: value })} label={t('sidebar.visibilityLabel')} />}
      />
      <Row
        labelId="dso-auto-update-label" label={t('update.autoLabel')} desc={t('update.autoDesc')}
        control={<StatusSwitch checked={remote?.autoUpdate ?? true} disabled={!remote || busyNow}
          onChange={(value) => { void updateStore.setAuto(value) }} label={t('update.autoLabel')} />}
      />
      <Row
        labelId="dso-update-interval-label" label={t('update.intervalLabel')} desc={t('update.intervalDesc')}
        control={(
          <select className="dso-update-select" aria-labelledby="dso-update-interval-label"
            value={interval} disabled={!remote?.autoUpdate || busyNow}
            onChange={(event) => { void updateStore.setIntervalMinutes(Number(event.target.value)) }}>
            {options.map((minutes) => (
              <option key={minutes} value={minutes}>{t('update.every').replace('{n}', String(minutes))}</option>
            ))}
          </select>
        )}
      />
      <div className="dso-update-panel" aria-live="polite">
        <div className="dso-update-line">
          <span className="dso-update-current">{t('update.current').replace('{version}', current)}</span>
          <span className={`dso-update-state is-${status}`}>{statusText}</span>
        </div>
        {statusDesc && <p className="dso-update-desc">{statusDesc}</p>}
        {errorText && <p className="dso-update-error">{errorText}</p>}
        <div className="dso-update-actions">
          <button type="button" className="dso-update-button" disabled={busyNow || !remote}
            onClick={() => { void updateStore.check() }}>
            {busyNow ? t('update.checking') : t('update.checkNow')}
          </button>
          <span className="dso-update-time">
            {remote?.autoUpdate && Number.isFinite(remote?.nextCheckAt)
              ? t('update.next').replace('{time}', formatUpdateTime(remote.nextCheckAt, t))
              : t('update.autoOff')}
          </span>
        </div>
        {Number.isFinite(remote?.checkedAt) && (
          <p className="dso-update-meta">
            {t('update.lastCheck').replace('{time}', formatUpdateTime(remote.checkedAt, t))}
            {' · '}<a href={remote.repoUrl} target="_blank" rel="noreferrer">GitHub</a>
          </p>
        )}
      </div>
    </Card>
  )
}

function sidebarUpdateSummary(remote, pending, localError, t) {
  if (localError || remote?.status === 'error') return t('sidebar.failed')
  if (pending) return t('sidebar.checking')
  switch (remote?.status) {
    case 'checking': return t('sidebar.checking')
    case 'installing': return t('update.status.installing')
    case 'available': return t('sidebar.available').replace('{version}', remote?.latestVersion ?? '—')
    case 'updated': return t('update.status.updated').replace('{version}', remote?.lastInstalled?.version ?? remote?.latestVersion ?? '')
    case 'restart-required': return t('sidebar.restart')
    case 'up-to-date': return t('update.status.upToDate')
    case 'idle': return remote ? (remote.autoUpdate === false ? t('update.autoOff') : t('sidebar.idle')) : t('sidebar.idle')
    default: return t('update.status.idle')
  }
}

/**
 * Footer action shared with the settings update card. Wide sidebars show a
 * compact two-line row; the 56px rail keeps only the icon and state dot.
 * The detail panel is fixed-positioned so it is never clipped by the rail.
 */
export function SidebarUpdateEntry({ wide, t, updateStore, settings }) {
  const { remote, pending, error: localError } = useSyncExternalStore(
    updateStore.subscribe, updateStore.getSnapshot, updateStore.getSnapshot,
  )
  const state = useSyncExternalStore(settings.subscribe, settings.getSnapshot, settings.getSnapshot)
  const [open, setOpen] = useState(false)
  const triggerRef = useRef(null)
  const summary = sidebarUpdateSummary(remote, pending, localError, t)
  const busyNow = pending || remote?.busy
  const { status, current, latest, statusText, statusDesc, errorText } = updateView(remote, pending, localError, t)
  const logicalStatus = pending ? 'checking' : localError ? 'error' : status
  const tone = logicalStatus === 'error' || logicalStatus === 'restart-required'
    ? 'warn'
    : logicalStatus === 'available' || logicalStatus === 'updated'
      ? 'accent'
      : logicalStatus === 'checking' || logicalStatus === 'installing'
        ? 'busy'
        : logicalStatus === 'up-to-date' ? 'ok' : 'idle'

  useEffect(() => {
    if (!state.sidebarUpdate) setOpen(false)
  }, [state.sidebarUpdate])

  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      triggerRef.current?.focus?.()
    }
    globalThis.window?.addEventListener('keydown', onKeyDown)
    return () => globalThis.window?.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (!state.sidebarUpdate) return null

  const interval = remote?.intervalMinutes ?? 360
  const options = remote?.intervalOptions ?? [30, 60, 180, 360, 720, 1440]
  const ariaLabel = `${t('sidebar.title')}：${summary}`

  return (
    <div className={`dso-side-update${wide ? '' : ' is-rail'}`}>
      <button
        ref={triggerRef} type="button" className="dso-side-update-trigger"
        aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} title={wide ? summary : ariaLabel}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={`dso-side-update-icon is-${tone}`} aria-hidden="true">
          <Icon name="update" />
          <span className={`dso-side-update-dot is-${tone}`} />
        </span>
        {wide && (
          <>
            <span className="dso-side-update-copy">
              <span className="dso-side-update-label">{t('sidebar.title')}</span>
              <span className="dso-side-update-summary">{summary}</span>
            </span>
            {remote?.updateAvailable && latest && <span className="dso-side-update-badge">{latest}</span>}
          </>
        )}
      </button>

      {open && (
        <>
          <div className="dso-side-update-scrim" aria-hidden="true" onClick={() => setOpen(false)} />
          <div className="dso-side-update-pop" role="dialog" aria-modal="false" aria-label={t('sidebar.dialogTitle')}>
            <div className="dso-side-update-pop-head">
              <span className="dso-side-update-pop-title">{t('sidebar.dialogTitle')}</span>
              <button type="button" className="dso-side-update-close" aria-label={t('sidebar.close')}
                onClick={() => { setOpen(false); triggerRef.current?.focus?.() }}>×</button>
            </div>
            <div className="dso-update-line">
              <span className="dso-update-current">{t('update.current').replace('{version}', current)}</span>
              <span className={`dso-update-state is-${status}`}>{statusText}</span>
            </div>
            {statusDesc && <p className="dso-update-desc">{statusDesc}</p>}
            {errorText && <p className="dso-update-error">{errorText}</p>}
            <div className="dso-side-update-pref">
              <div className="dso-side-update-pref-row">
                <span>{t('update.autoLabel')}</span>
                <StatusSwitch checked={remote?.autoUpdate ?? true} disabled={!remote || busyNow}
                  onChange={(value) => { void updateStore.setAuto(value) }} label={t('update.autoLabel')} />
              </div>
              <div className="dso-side-update-pref-row">
                <label htmlFor="dso-side-update-interval">{t('update.intervalLabel')}</label>
                <select id="dso-side-update-interval" className="dso-update-select"
                  value={interval} disabled={!remote?.autoUpdate || busyNow}
                  onChange={(event) => { void updateStore.setIntervalMinutes(Number(event.target.value)) }}>
                  {options.map((minutes) => (
                    <option key={minutes} value={minutes}>{t('update.every').replace('{n}', String(minutes))}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="dso-update-actions">
              <button type="button" className="dso-update-button" disabled={busyNow || !remote}
                onClick={() => { void updateStore.check() }}>
                {busyNow ? t('update.checking') : t('update.checkNow')}
              </button>
              {remote?.autoUpdate && Number.isFinite(remote?.nextCheckAt) && (
                <span className="dso-update-time">{t('update.next').replace('{time}', formatUpdateTime(remote.nextCheckAt, t))}</span>
              )}
            </div>
            {Number.isFinite(remote?.checkedAt) && (
              <p className="dso-update-meta">
                {t('update.lastCheck').replace('{time}', formatUpdateTime(remote.checkedAt, t))}
                {' · '}<a href={remote.repoUrl} target="_blank" rel="noreferrer">GitHub</a>
              </p>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export function SettingsSection({ settings, monitor, t, updateStore }) {
  const state = useSyncExternalStore(settings.subscribe, settings.getSnapshot, settings.getSnapshot)
  const snap = useSyncExternalStore(monitor.subscribe, monitor.getSnapshot, monitor.getSnapshot)
  const [exportError, setExportError] = useState(null)
  const percent = Math.round(state.zoom * 100)
  const live = state.diagnostics && snap.running
  const update = (patch) => settings.update(patch)
  const onRange = (event) => update({ zoom: Number(event.target.value) / 100 })
  const rangeFill = `${Math.round(((state.zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * 100)}%`

  const speed = snap.fps > 0 ? String(Math.round(snap.fps)) : '—'
  const p95 = snap.fps > 0 ? `${Math.round(snap.p95)} ms` : '—'
  const worst = snap.fps > 0 ? `${Math.round(snap.worst)} ms` : '—'
  const long = snap.longTasksSupported ? String(snap.longTasks) : '—'
  const longMs = snap.longTasksSupported ? `${Math.round(snap.longTaskMs)} ms` : '—'
  const heap = snap.heapMb == null ? '—' : `${snap.heapMb} MB`
  const nodes = snap.nodes ? snap.nodes.toLocaleString('en-US') : '—'
  const startup = snap.startup ?? {}
  const bootMs = (value) => value == null ? '—' : `${value} ms`
  const bootResources = startup.resources == null ? '—' : startup.resources.toLocaleString('en-US')
  const scenarios = snap.scenarios ?? {}
  const scenarioValue = (key) => {
    const summary = scenarios[key]?.summary
    if (!summary?.count) return t('diag.noSamples')
    return t('diag.sceneValue')
      .replace('{count}', String(summary.count))
      .replace('{p95}', String(Math.round(summary.p95)))
      .replace('{worst}', String(Math.round(summary.worst)))
  }
  const scroll = scenarios.scroll
  const scrollValue = scroll?.sessions > 0
    ? t('diag.scrollValue')
      .replace('{sessions}', String(scroll.sessions))
      .replace('{fps}', String(scroll.summary?.fps ?? 0))
      .replace('{p95}', String(Math.round(scroll.summary?.p95 ?? 0)))
    : t('diag.noSamples')
  const facetRows = []
  for (const area of ['sidebar', 'conversation', 'input', 'settings', 'overlay', 'other']) {
    for (const action of ['press', 'click', 'key', 'input', 'scroll']) {
      const entry = snap.facets?.[area]?.[action]
      const summary = entry?.summary
      if (!summary) continue
      if (action === 'scroll') {
        if (!entry.sessions) continue
        facetRows.push({
          key: `${area}:${action}`,
          worst: Number(summary.worst) || 0,
          title: `${t(`diag.area.${area}`)} · ${t(`diag.action.${action}`)}`,
          value: t('diag.facetScrollValue')
            .replace('{sessions}', String(entry.sessions))
            .replace('{fps}', String(summary.fps ?? 0))
            .replace('{p95}', String(Math.round(summary.p95 ?? 0)))
            .replace('{worst}', String(Math.round(summary.worst ?? 0))),
        })
      } else if (summary.count) {
        facetRows.push({
          key: `${area}:${action}`,
          worst: Number(summary.worst) || 0,
          title: `${t(`diag.area.${area}`)} · ${t(`diag.action.${action}`)}`,
          value: t('diag.facetValue')
            .replace('{count}', String(summary.count))
            .replace('{p95}', String(Math.round(summary.p95)))
            .replace('{worst}', String(Math.round(summary.worst))),
        })
      }
    }
  }
  facetRows.sort((a, b) => b.worst - a.worst)
  const interactions = snap.interactions ?? { count: 0, p95: 0, worst: 0 }
  const incidentText = !snap.eventTimingSupported
    ? t('diag.eventUnsupported')
    : interactions.count > 0
      ? t('diag.eventValue').replace('{p95}', String(Math.round(interactions.p95)))
        .replace('{worst}', String(Math.round(interactions.worst)))
      : t('diag.noSamples')
  const loaf = snap.longAnimationFrames ?? { count: 0, durationMs: 0, blockingMs: 0 }
  const loafText = !snap.loafSupported
    ? t('diag.loafUnsupported')
    : loaf.count > 0
      ? t('diag.loafValue').replace('{count}', String(loaf.count))
        .replace('{duration}', String(Math.round(loaf.durationMs)))
        .replace('{blocking}', String(Math.round(loaf.blockingMs)))
      : t('diag.noSamples')
  const selfCost = snap.selfCost ?? { samples: 0 }
  const selfCostText = selfCost.samples > 0
    ? t('diag.selfCostValue')
      .replace('{count}', String(selfCost.samples))
      .replace('{total}', String(selfCost.totalMs))
      .replace('{p95}', String(selfCost.p95Ms))
      .replace('{worst}', String(selfCost.worstMs))
      .replace('{share}', String(selfCost.sharePercent))
    : t('diag.noSamples')
  const exportReport = () => {
    try {
      const report = monitor.getReport({ version: VERSION })
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `dsh-optimizer-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExportError(null)
    } catch (error) {
      setExportError(String(error?.message ?? error))
    }
  }

  return (
    <section className="dso-settings" aria-label={t('section.title')}>
      <header className="dso-hero">
        <div className="dso-mark"><Icon name="gauge" /></div>
        <div className="dso-hero-copy">
          <h2 className="dso-hero-title">{t('section.title')}<span className="dso-version">v{VERSION}</span></h2>
          <p className="dso-hero-desc">{t('section.description')}</p>
        </div>
      </header>
      <div className="dso-meta" aria-hidden="true">
        <span className="dso-meta-item"><span className="dso-meta-dot" />{t('section.local')}</span>
        <span className="dso-meta-item">{t('section.immediate')}</span>
        <span className="dso-meta-item">{t('section.private')}</span>
      </div>

      <Card icon="fold" title={t('fold.title')} subtitle={t('fold.subtitle')}>
        <Row
          labelId="dso-fold-label" label={t('fold.label')} desc={t('fold.desc')}
          control={<StatusSwitch checked={state.foldFix} onChange={(value) => update({ foldFix: value })} label={t('fold.label')} />}
        />
      </Card>

      <Card icon="history" title={t('lazy.title')} subtitle={t('lazy.subtitle')}>
        <Row
          labelId="dso-lazy-label" label={t('lazy.label')} desc={t('lazy.desc')}
          control={<StatusSwitch checked={state.lazyHistory} onChange={(value) => update({ lazyHistory: value })} label={t('lazy.label')} />}
        />
      </Card>

      <Card icon="zoom" title={t('zoom.title')} subtitle={t('zoom.subtitle')}>
        <div className="dso-zoom-row">
          <div className="dso-stepper" role="group" aria-label={t('zoom.controls')}>
            <button type="button" className="dso-step" aria-label={t('zoom.out')} title={t('zoom.out')}
              disabled={state.zoom <= MIN_ZOOM} onClick={() => update({ zoom: zoomBy(state.zoom, -1) })}>−</button>
            <button type="button" className="dso-step dso-step-value" aria-label={t('zoom.reset')} title={t('zoom.reset')}
              onClick={() => update({ zoom: 1 })}>{percent}%</button>
            <button type="button" className="dso-step" aria-label={t('zoom.in')} title={t('zoom.in')}
              disabled={state.zoom >= MAX_ZOOM} onClick={() => update({ zoom: zoomBy(state.zoom, 1) })}>+</button>
          </div>
          <span className="dso-zoom-caption">{t('zoom.caption')}</span>
        </div>
        <div className="dso-range-wrap">
          <input
            className="dso-range" type="range" min={Math.round(MIN_ZOOM * 100)} max={Math.round(MAX_ZOOM * 100)}
            step={Math.round(ZOOM_STEP * 100)} value={percent} onChange={onRange} aria-label={t('zoom.controls')}
            style={{ '--dso-fill': rangeFill }}
          />
          <div className="dso-range-scale" aria-hidden="true"><span>80%</span><span>100%</span><span>120%</span><span>140%</span><span>160%</span></div>
        </div>
        <Row
          labelId="dso-smooth-label" label={t('zoom.smoothLabel')} desc={t('zoom.smoothDesc')}
          control={<StatusSwitch checked={state.smoothZoom} onChange={(value) => update({ smoothZoom: value })} label={t('zoom.smoothLabel')} />}
        />
      </Card>

      <Card icon="motion" title={t('motion.title')} subtitle={t('motion.subtitle')}>
        <Row
          labelId="dso-motion-label" label={t('motion.label')} desc={t('motion.desc')}
          control={<StatusSwitch checked={state.reduceMotion} onChange={(value) => update({ reduceMotion: value })} label={t('motion.label')} />}
        />
      </Card>

      <Card icon="network" title={t('rpc.title')} subtitle={t('rpc.subtitle')}>
        <Row
          labelId="dso-rpc-label" label={t('rpc.label')} desc={t('rpc.desc')}
          control={<StatusSwitch checked={state.rpcShare} onChange={(value) => update({ rpcShare: value })} label={t('rpc.label')} />}
        />
      </Card>

      <Card icon="pulse" title={t('diag.title')} subtitle={t('diag.subtitle')}>
        <Row
          labelId="dso-diag-label" label={t('diag.label')} desc={t('diag.desc')}
          control={<StatusSwitch checked={state.diagnostics} onChange={(value) => update({ diagnostics: value })} label={t('diag.label')} />}
        />
        {state.diagnostics && (
          <div className="dso-diag">
            <div className="dso-diag-head">
              <span className={`dso-live${live ? '' : ' is-idle'}`} aria-hidden="true" />
              {live ? t('diag.live') : t('diag.idle')}
            </div>
            <dl className="dso-stats">
              <div className="dso-stat"><dt>{t('diag.fps')}</dt><dd>{speed}</dd></div>
              <div className="dso-stat"><dt>{t('diag.p95')}</dt><dd>{p95}</dd></div>
              <div className="dso-stat"><dt>{t('diag.worst')}</dt><dd>{worst}</dd></div>
              <div className="dso-stat"><dt>{t('diag.longTasks')}</dt><dd>{long}</dd></div>
              <div className="dso-stat"><dt>{t('diag.longMs')}</dt><dd>{longMs}</dd></div>
              <div className="dso-stat"><dt>{t('diag.heap')}</dt><dd>{heap}</dd></div>
            </dl>
            <p className="dso-diag-note">
              {t('diag.nodes')} {nodes} · {t('diag.updated')}
              {snap.running && !snap.longTasksSupported ? ` · ${t('diag.longtaskUnsupported')}` : ''}
            </p>
            <p className="dso-diag-load">
              <span>{t('diag.startup')}</span>
              {' · '}{t('diag.domReady')} {bootMs(startup.domReadyMs)}
              {' · '}{t('diag.fcp')} {bootMs(startup.fcpMs)}
              {' · '}{t('diag.load')} {bootMs(startup.loadMs)}
              {' · '}{t('diag.resources')} {bootResources}
            </p>
            <div className="dso-diag-selfcost">
              <span className="dso-diag-selfcost-title">{t('diag.selfCost')}</span>
              <span className="dso-diag-selfcost-value">{selfCostText}</span>
            </div>
            <p className="dso-diag-note">{t('diag.selfCostNote')}</p>
            <div className="dso-diag-scenarios">
              <div className="dso-diag-scenarios-title">{t('diag.scenariosTitle')}</div>
              <dl className="dso-scenarios">
                <div className="dso-scenario"><dt>{t('diag.scene.workspace')}</dt><dd>{scenarioValue('workspace')}</dd></div>
                <div className="dso-scenario"><dt>{t('diag.scene.session')}</dt><dd>{scenarioValue('session')}</dd></div>
                <div className="dso-scenario"><dt>{t('diag.scene.scroll')}</dt><dd>{scrollValue}</dd></div>
                <div className="dso-scenario"><dt>{t('diag.scene.typing')}</dt><dd>{scenarioValue('typing')}</dd></div>
              </dl>
              <p className="dso-diag-observation"><span>{t('diag.eventTiming')}</span> {incidentText}</p>
              <p className="dso-diag-observation"><span>{t('diag.loaf')}</span> {loafText}</p>
              <div className="dso-diag-facets">
                <div className="dso-diag-facets-title">{t('diag.facetsTitle')}</div>
                {facetRows.length === 0
                  ? <p className="dso-diag-note">{t('diag.noSamples')}</p>
                  : (
                    <ul className="dso-facets">
                      {facetRows.slice(0, 8).map((row) => (
                        <li className="dso-facet" key={row.key}>
                          <span className="dso-facet-name">{row.title}</span>
                          <span>{row.value}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                {facetRows.length > 8 && (
                  <p className="dso-diag-note">{t('diag.facetMore').replace('{count}', String(facetRows.length - 8))}</p>
                )}
                <p className="dso-diag-note">{t('diag.facetNote')}</p>
              </div>
              <div className="dso-diag-actions">
                <button type="button" className="dso-update-button" onClick={exportReport}>{t('diag.export')}</button>
                <span className="dso-diag-hint">{t('diag.exportHint')}</span>
              </div>
              {exportError && <p className="dso-update-error">{t('diag.exportFailed')}: {exportError}</p>}
              <p className="dso-diag-note">{t('diag.privacyNote')}</p>
            </div>
          </div>
        )}
      </Card>

      {updateStore && <UpdateCard t={t} updateStore={updateStore} settings={settings} />}

      <footer className="dso-footer">
        <span className="dso-footer-note"><Icon name="lock" />{t('footer.note')}</span>
        <button type="button" className="dso-reset" onClick={() => settings.reset()}>{t('footer.reset')}</button>
      </footer>
    </section>
  )
}
