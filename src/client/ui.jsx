import React, { useEffect, useState, useSyncExternalStore } from 'react'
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

function UpdateCard({ t, updater }) {
  const [remote, setRemote] = useState(null)
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState(null)

  useEffect(() => {
    let alive = true
    const refresh = async () => {
      try {
        const next = await updater.status()
        if (alive) { setRemote(next); setLocalError(null) }
      } catch (error) {
        if (alive) setLocalError(String(error?.message ?? error))
      }
    }
    void refresh()
    const timer = setInterval(() => { void refresh() }, 10000)
    return () => { alive = false; clearInterval(timer) }
  }, [updater])

  const act = async (operation) => {
    setBusy(true)
    try {
      const next = await operation()
      setRemote(next)
      setLocalError(null)
    } catch (error) {
      setLocalError(String(error?.message ?? error))
    } finally {
      setBusy(false)
    }
  }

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
    'up-to-date': t('update.upToDate').replace('{version}', latest ?? current),
    updated: t('update.updated').replace('{version}', remote?.lastInstalled?.version ?? current),
    'restart-required': t('update.restartRequired'),
  }[status]
  const errorText = localError ?? (status === 'error' ? remote?.error : null)
  const interval = remote?.intervalMinutes ?? 360
  const options = remote?.intervalOptions ?? [30, 60, 180, 360, 720, 1440]
  const busyNow = busy || remote?.busy

  return (
    <Card icon="update" title={t('update.title')} subtitle={t('update.subtitle')}>
      <Row
        labelId="dso-auto-update-label" label={t('update.autoLabel')} desc={t('update.autoDesc')}
        control={<StatusSwitch checked={remote?.autoUpdate ?? true} disabled={!remote || busyNow}
          onChange={(value) => act(() => updater.setPrefs({ autoUpdate: value }))} label={t('update.autoLabel')} />}
      />
      <Row
        labelId="dso-update-interval-label" label={t('update.intervalLabel')} desc={t('update.intervalDesc')}
        control={(
          <select className="dso-update-select" aria-labelledby="dso-update-interval-label"
            value={interval} disabled={!remote?.autoUpdate || busyNow}
            onChange={(event) => act(() => updater.setPrefs({ intervalMinutes: Number(event.target.value) }))}>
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
            onClick={() => act(() => updater.check())}>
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

export function SettingsSection({ settings, monitor, t, updater }) {
  const state = useSyncExternalStore(settings.subscribe, settings.getSnapshot, settings.getSnapshot)
  const snap = useSyncExternalStore(monitor.subscribe, monitor.getSnapshot, monitor.getSnapshot)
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
          </div>
        )}
      </Card>

      {updater && <UpdateCard t={t} updater={updater} />}

      <footer className="dso-footer">
        <span className="dso-footer-note"><Icon name="lock" />{t('footer.note')}</span>
        <button type="button" className="dso-reset" onClick={() => settings.reset()}>{t('footer.reset')}</button>
      </footer>
    </section>
  )
}
