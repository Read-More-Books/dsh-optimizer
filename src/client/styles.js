/**
 * One scoped stylesheet. The settings section uses DSH's semantic tokens where
 * they exist and neutral fallbacks elsewhere. The HUD is deliberately bare
 * chrome: it should read as a measurement tool, not as part of the conversation.
 */
export const STYLE_ID = 'dsh-optimizer-style'

export const STYLES = `
/* ---- runtime effects (opt-in / user-controlled) ---- */
html[data-dsh-optimizer-zoom] {
  zoom: var(--dsh-optimizer-zoom, 1);
}
html[data-dsh-optimizer-reduce-motion] [data-chat-flow],
html[data-dsh-optimizer-reduce-motion] [data-chat-flow] * {
  animation-duration: 1ms !important;
  animation-delay: 0s !important;
  animation-iteration-count: 1 !important;
  transition-duration: 1ms !important;
  transition-delay: 0s !important;
  scroll-behavior: auto !important;
}
/* ---- settings section ---- */
.dso-settings {
  --dso-accent: var(--dsw-alias-brand-primary, #4d6bfe);
  --dso-text: var(--dsw-alias-label-primary, #1c2028);
  --dso-muted: var(--dsw-alias-label-secondary, #6b7280);
  --dso-faint: var(--dsw-alias-label-tertiary, #9198a5);
  --dso-layer: var(--dsw-alias-bg-layer-1, #ffffff);
  --dso-layer-2: var(--dsw-alias-bg-layer-2, #f6f7f9);
  --dso-border: var(--dsw-alias-border-l2, rgba(120, 130, 148, 0.22));
  --dso-hover: var(--dsw-alias-interactive-bg-hover, rgba(120, 130, 148, 0.1));
  box-sizing: border-box;
  width: 100%;
  max-width: 860px;
  min-width: 0;
  padding: 4px 0 36px;
  color: var(--dso-text);
  font: inherit;
  font-size: 13px;
  line-height: 1.55;
}
.dso-settings *, .dso-settings *::before, .dso-settings *::after { box-sizing: border-box; }
.dso-settings button, .dso-settings input, .dso-settings select { font: inherit; }
.dso-settings button { color: inherit; }
.dso-settings :focus-visible { outline: 2px solid var(--dso-accent); outline-offset: 2px; }

.dso-hero { display: flex; align-items: flex-start; gap: 13px; padding: 4px 2px 16px; }
.dso-mark {
  flex: none; width: 42px; height: 42px; border-radius: 13px;
  display: grid; place-items: center; color: var(--dso-accent);
  background: color-mix(in srgb, var(--dso-accent) 11%, transparent);
  border: 1px solid color-mix(in srgb, var(--dso-accent) 22%, transparent);
}
.dso-mark svg { width: 25px; height: 25px; display: block; }
.dso-hero-copy { min-width: 0; flex: 1; }
.dso-hero-title { display: flex; align-items: center; flex-wrap: wrap; gap: 7px 9px; margin: 0; font-size: 19px; line-height: 1.3; font-weight: 650; letter-spacing: -0.01em; }
.dso-version { font-size: 10px; font-weight: 600; letter-spacing: 0.03em; color: var(--dso-muted); border: 1px solid var(--dso-border); border-radius: 999px; padding: 1px 7px; line-height: 1.55; }
.dso-hero-desc { margin: 4px 0 0; color: var(--dso-muted); max-width: 65ch; font-size: 12px; line-height: 1.65; }
.dso-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 14px; padding: 0 2px 15px; color: var(--dso-faint); font-size: 11px; }
.dso-meta-item { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.dso-meta-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--dso-accent); flex: none; }

.dso-card { background: var(--dso-layer); border: 1px solid var(--dso-border); border-radius: 14px; margin-bottom: 11px; overflow: hidden; }
.dso-card-head { display: flex; align-items: flex-start; gap: 11px; padding: 15px 17px 7px; }
.dso-card-icon { width: 28px; height: 28px; flex: none; border-radius: 8px; display: grid; place-items: center; background: var(--dso-layer-2); color: var(--dso-muted); }
.dso-card-icon svg { width: 16px; height: 16px; display: block; }
.dso-card-titles { min-width: 0; }
.dso-card-title { margin: 0; font-size: 13px; font-weight: 650; line-height: 1.5; }
.dso-card-subtitle { margin: 1px 0 0; color: var(--dso-muted); font-size: 11px; line-height: 1.55; }
.dso-card-body { padding: 0 17px 7px 56px; }
.dso-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 12px 0; }
.dso-row + .dso-row { border-top: 1px solid color-mix(in srgb, var(--dso-border) 62%, transparent); }
.dso-row-copy { min-width: 0; flex: 1; }
.dso-row-label { display: block; font-size: 12.5px; font-weight: 600; line-height: 1.5; cursor: default; }
.dso-row-desc { margin: 2px 0 0; color: var(--dso-muted); font-size: 11.5px; line-height: 1.65; }
.dso-row-desc code { font: 0.95em ui-monospace, SFMono-Regular, Consolas, monospace; padding: 1px 4px; border-radius: 4px; background: var(--dso-layer-2); color: var(--dso-text); }
.dso-row-control { flex: none; padding-top: 1px; }

.dso-switch { position: relative; width: 36px; height: 21px; border: 0; border-radius: 999px; padding: 0; margin: 1px 0 0; cursor: pointer; background: color-mix(in srgb, var(--dso-muted) 30%, transparent); transition: background 150ms ease; }
.dso-switch span { position: absolute; top: 3px; left: 3px; width: 15px; height: 15px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22); transition: transform 160ms cubic-bezier(.2, .7, .2, 1); }
.dso-switch[aria-checked="true"] { background: var(--dso-accent); }
.dso-switch[aria-checked="true"] span { transform: translateX(15px); }
.dso-switch:active span { width: 17px; }
.dso-switch[aria-checked="true"]:active span { transform: translateX(13px); }
.dso-switch:disabled { opacity: .45; cursor: not-allowed; }

.dso-zoom-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 12px; padding: 8px 0 5px; }
.dso-stepper { display: inline-flex; align-items: center; border: 1px solid var(--dso-border); border-radius: 10px; background: var(--dso-layer); overflow: hidden; }
.dso-step { width: 31px; height: 31px; display: grid; place-items: center; border: 0; background: transparent; cursor: pointer; padding: 0; font-size: 17px !important; line-height: 1; color: var(--dso-muted) !important; }
.dso-step:hover:not(:disabled) { background: var(--dso-hover); color: var(--dso-text) !important; }
.dso-step:disabled { opacity: .32; cursor: not-allowed; }
.dso-step-value { min-width: 58px; text-align: center; font-size: 13px; font-weight: 650; font-variant-numeric: tabular-nums; }
.dso-step-value:hover { color: var(--dso-accent) !important; }
.dso-zoom-caption { color: var(--dso-muted); font-size: 11px; line-height: 1.6; flex: 1; min-width: 150px; }
.dso-range-wrap { padding: 0 0 4px; }
.dso-range { --dso-fill: 0%; display: block; width: 100%; height: 18px; margin: 0; cursor: pointer; accent-color: var(--dso-accent); }
.dso-range:disabled { opacity: .45; cursor: not-allowed; }
.dso-range-scale { display: flex; justify-content: space-between; color: var(--dso-faint); font-size: 10px; line-height: 1.4; padding: 0 2px; margin-bottom: 11px; font-variant-numeric: tabular-nums; }

.dso-split { margin-top: 0; }
.dso-diag { margin: 0 0 6px; padding: 11px 12px; border: 1px solid color-mix(in srgb, var(--dso-border) 72%, transparent); border-radius: 10px; background: var(--dso-layer-2); }
.dso-diag-head { display: flex; align-items: center; gap: 7px; margin-bottom: 8px; font-size: 10.5px; font-weight: 600; letter-spacing: .035em; color: var(--dso-muted); }
.dso-live { width: 6px; height: 6px; border-radius: 50%; background: #30a46c; box-shadow: 0 0 0 3px color-mix(in srgb, #30a46c 16%, transparent); flex: none; }
.dso-live.is-idle { background: var(--dso-faint); box-shadow: none; }
.dso-stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 1px; margin: 0; background: var(--dso-border); border: 1px solid var(--dso-border); border-radius: 8px; overflow: hidden; }
.dso-stat { min-width: 0; background: var(--dso-layer); padding: 8px 8px 7px; }
.dso-stat dt { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--dso-muted); font-size: 10px; line-height: 1.4; }
.dso-stat dd { margin: 2px 0 0; color: var(--dso-text); font-size: 15px; line-height: 1.3; font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dso-stat dd.is-small { font-size: 11.5px; font-weight: 500; padding-top: 3px; color: var(--dso-muted); }
.dso-diag-note { margin: 7px 0 0; color: var(--dso-faint); font-size: 10.5px; line-height: 1.55; }
.dso-diag-load { margin: 6px 0 0; color: var(--dso-muted); font-size: 10.5px; line-height: 1.55; font-variant-numeric: tabular-nums; }
.dso-diag-selfcost { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 9px; margin-top: 8px; padding-top: 7px; border-top: 1px dashed var(--dso-line); font-size: 10.5px; line-height: 1.55; font-variant-numeric: tabular-nums; }
.dso-diag-selfcost-title { font-weight: 600; color: var(--dso-text); }
.dso-diag-selfcost-value { color: var(--dso-accent); font-weight: 600; }
.dso-diag-scenarios { margin-top: 10px; padding-top: 10px; border-top: 1px solid color-mix(in srgb, var(--dso-border) 62%, transparent); }
.dso-diag-scenarios-title { margin-bottom: 6px; color: var(--dso-muted); font-size: 10.5px; font-weight: 600; }
.dso-scenarios { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin: 0; }
.dso-scenario { min-width: 0; padding: 7px 8px; border: 1px solid color-mix(in srgb, var(--dso-border) 55%, transparent); border-radius: 7px; background: var(--dso-layer); }
.dso-scenario dt { color: var(--dso-muted); font-size: 10px; line-height: 1.4; }
.dso-scenario dd { margin: 2px 0 0; color: var(--dso-text); font-size: 10.5px; font-weight: 550; line-height: 1.5; font-variant-numeric: tabular-nums; }
.dso-diag-observation { margin: 7px 0 0; color: var(--dso-muted); font-size: 10.5px; line-height: 1.55; }
.dso-diag-observation span { font-weight: 600; color: var(--dso-text); }
.dso-diag-facets { margin-top: 9px; padding-top: 9px; border-top: 1px dashed var(--dso-line); }
.dso-diag-facets-title { margin-bottom: 5px; color: var(--dso-muted); font-size: 10.5px; font-weight: 600; }
.dso-facets { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.dso-facet { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; color: var(--dso-muted); font-size: 10.5px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.dso-facet-name { min-width: 0; overflow: hidden; color: var(--dso-text); font-weight: 550; text-overflow: ellipsis; white-space: nowrap; }
.dso-diag-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 9px; margin-top: 9px; }
.dso-diag-hint { color: var(--dso-faint); font-size: 10px; line-height: 1.5; }

.dso-update-select {
  height: 32px; min-width: 112px; padding: 0 9px; border: 1px solid var(--dso-border); border-radius: 8px;
  background: var(--dso-layer); color: var(--dso-text); font-size: 12px; cursor: pointer;
}
.dso-update-select:hover:not(:disabled) { background: var(--dso-hover); }
.dso-update-select:disabled { opacity: .45; cursor: not-allowed; }
.dso-update-panel {
  margin: 0 0 12px; padding: 11px 12px; border: 1px solid color-mix(in srgb, var(--dso-border) 72%, transparent);
  border-radius: 10px; background: var(--dso-layer-2);
}
.dso-update-line { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 5px 12px; }
.dso-update-current { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
.dso-update-state { font-size: 10.5px; font-weight: 600; color: var(--dso-muted); }
.dso-update-state.is-available, .dso-update-state.is-installing { color: var(--dso-accent); }
.dso-update-state.is-updated, .dso-update-state.is-up-to-date { color: #2b8a5a; }
.dso-update-state.is-error, .dso-update-state.is-restart-required { color: #c94a4a; }
.dso-update-desc { margin: 5px 0 0; color: var(--dso-muted); font-size: 11px; line-height: 1.6; }
.dso-update-error { margin: 5px 0 0; color: #c94a4a; font-size: 11px; line-height: 1.6; overflow-wrap: anywhere; }
.dso-update-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 7px 11px; margin-top: 10px; }
.dso-update-button {
  border: 1px solid color-mix(in srgb, var(--dso-accent) 45%, var(--dso-border));
  border-radius: 8px; padding: 5px 11px; background: var(--dso-layer); color: var(--dso-text) !important;
  font-size: 11.5px !important; font-weight: 600; line-height: 1.5; cursor: pointer;
}
.dso-update-button:hover:not(:disabled) { background: color-mix(in srgb, var(--dso-accent) 10%, var(--dso-layer)); }
.dso-update-button:disabled { opacity: .5; cursor: not-allowed; }
.dso-update-time { color: var(--dso-muted); font-size: 10.5px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.dso-update-meta { margin: 7px 0 0; color: var(--dso-faint); font-size: 10.5px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.dso-update-meta a { color: var(--dso-accent); text-decoration: none; }
.dso-update-meta a:hover { text-decoration: underline; }

/* ---- sidebar update entry ---- */
.dso-side-update {
  --dso-accent: var(--dsw-alias-brand-primary, #4d6bfe);
  --dso-text: var(--dsw-alias-label-primary, #1c2028);
  --dso-muted: var(--dsw-alias-label-secondary, #6b7280);
  --dso-faint: var(--dsw-alias-label-tertiary, #9198a5);
  --dso-layer: var(--dsw-alias-bg-layer-1, #ffffff);
  --dso-layer-2: var(--dsw-alias-bg-layer-2, #f6f7f9);
  --dso-border: var(--dsw-alias-border-l2, rgba(120, 130, 148, 0.22));
  --dso-hover: var(--dsw-alias-interactive-bg-hover, rgba(120, 130, 148, 0.1));
  position: relative;
  min-width: 0;
  color: var(--dso-text);
  font: inherit;
  line-height: 1.45;
}
.dso-side-update *, .dso-side-update *::before, .dso-side-update *::after { box-sizing: border-box; }
.dso-side-update button, .dso-side-update select { font: inherit; }
.dso-side-update-trigger {
  display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0;
  margin: 0; padding: 7px 12px; border: 0; border-radius: 9px;
  background: transparent; color: inherit; text-align: left; cursor: pointer;
}
.dso-side-update-trigger:hover { background: var(--dso-hover); }
.dso-side-update-trigger:focus-visible { outline: 2px solid var(--dso-accent); outline-offset: 2px; }
.dso-side-update-icon { position: relative; flex: none; width: 24px; height: 24px; display: grid; place-items: center; color: var(--dso-muted); }
.dso-side-update-icon svg { width: 18px; height: 18px; display: block; }
.dso-side-update-icon.is-accent { color: var(--dso-accent); }
.dso-side-update-icon.is-ok { color: #2b8a5a; }
.dso-side-update-icon.is-warn { color: #c94a4a; }
.dso-side-update-dot {
  position: absolute; right: 0; bottom: 0; width: 6px; height: 6px; border-radius: 50%;
  background: var(--dso-faint); box-shadow: 0 0 0 1.5px var(--dsw-alias-bg-layer-1, #fff);
}
.dso-side-update-dot.is-accent { background: var(--dso-accent); }
.dso-side-update-dot.is-ok { background: #30a46c; }
.dso-side-update-dot.is-warn { background: #d14343; }
.dso-side-update-dot.is-busy { background: var(--dso-accent); opacity: .65; }
.dso-side-update-copy { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.dso-side-update-label { font-size: 12.5px; font-weight: 550; line-height: 1.45; color: var(--dso-text); }
.dso-side-update-summary { margin-top: 1px; font-size: 10.5px; line-height: 1.45; color: var(--dso-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dso-side-update-badge { flex: none; max-width: 72px; padding: 1px 6px; border-radius: 999px; background: color-mix(in srgb, var(--dso-accent) 12%, transparent); color: var(--dso-accent); font-size: 10px; font-weight: 650; line-height: 1.55; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dso-side-update.is-rail { display: flex; justify-content: center; }
.dso-side-update.is-rail .dso-side-update-trigger { width: 36px; height: 36px; justify-content: center; padding: 0; margin: 2px 0; }
.dso-side-update.is-rail .dso-side-update-icon { width: 24px; height: 24px; }

.dso-side-update-scrim { position: fixed; inset: 0; z-index: 1000; background: transparent; }
.dso-side-update-pop {
  position: fixed; left: 14px; bottom: 70px; z-index: 1001; width: min(326px, calc(100vw - 24px));
  padding: 14px; border: 1px solid var(--dso-border); border-radius: 14px;
  background: var(--dso-layer); color: var(--dso-text);
  box-shadow: 0 18px 55px rgba(20, 28, 45, .22), 0 2px 8px rgba(20, 28, 45, .1);
  font: inherit; font-size: 12.5px; line-height: 1.5; text-align: left;
}
.dso-side-update-pop .dso-update-select { height: 30px; min-width: 108px; }
.dso-side-update-pop-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
.dso-side-update-pop-title { font-size: 13.5px; font-weight: 650; }
.dso-side-update-close { width: 26px; height: 26px; padding: 0; border: 0; border-radius: 7px; background: transparent; color: var(--dso-muted) !important; font-size: 20px !important; line-height: 1; cursor: pointer; }
.dso-side-update-close:hover { background: var(--dso-hover); color: var(--dso-text) !important; }
.dso-side-update-close:focus-visible { outline: 2px solid var(--dso-accent); outline-offset: 1px; }
.dso-side-update-pref { margin: 11px 0 0; padding: 4px 10px; border: 1px solid color-mix(in srgb, var(--dso-border) 70%, transparent); border-radius: 9px; background: var(--dso-layer-2); }
.dso-side-update-pref-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 11.5px; }
.dso-side-update-pref-row + .dso-side-update-pref-row { border-top: 1px solid color-mix(in srgb, var(--dso-border) 55%, transparent); }
.dso-side-update-pref-row > span, .dso-side-update-pref-row > label { color: var(--dso-text); }
.dso-side-update-pop .dso-switch { flex: none; }
.dso-side-update-pop .dso-update-select:disabled { opacity: .45; cursor: not-allowed; }
.dso-side-update-pop .dso-update-actions { margin-top: 12px; }

.dso-footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 9px 16px; padding: 6px 2px 0; }
.dso-footer-note { color: var(--dso-faint); font-size: 11px; display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dso-footer-note svg { width: 13px; height: 13px; flex: none; opacity: .8; }
.dso-reset { background: transparent; border: 1px solid var(--dso-border); color: var(--dso-muted) !important; border-radius: 8px; padding: 5px 10px; font-size: 11px !important; line-height: 1.5; cursor: pointer; white-space: nowrap; }
.dso-reset:hover { color: var(--dso-text) !important; background: var(--dso-hover); }
.dso-unsupported { color: var(--dso-faint); font-size: 10px; margin-left: 4px; }

/* ---- floating diagnostics + quick zoom ---- */
.dso-hud {
  position: fixed;
  top: 58px;
  right: 14px;
  z-index: 90;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: calc(100vw - 20px);
  padding: 5px 6px 5px 11px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(120, 130, 148, .28));
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #fff) 90%, transparent);
  color: var(--dsw-alias-label-primary, #1c2028);
  box-shadow: 0 5px 20px rgba(20, 28, 45, .14), 0 1px 2px rgba(20, 28, 45, .08);
  backdrop-filter: blur(14px) saturate(1.3);
  -webkit-backdrop-filter: blur(14px) saturate(1.3);
  font: 500 11px/1.45 ui-sans-serif, system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  user-select: none;
  pointer-events: auto;
}
.dso-hud[hidden] { display: none !important; }
.dso-hud-dot { width: 5px; height: 5px; flex: none; border-radius: 50%; background: #30a46c; }
.dso-hud-metrics { white-space: nowrap; color: var(--dsw-alias-label-secondary, #5d6572); overflow: hidden; text-overflow: ellipsis; }
.dso-hud-metrics b { color: var(--dsw-alias-label-primary, #1c2028); font-weight: 650; }
.dso-hud-sep { opacity: .4; margin: 0 4px; }
.dso-hud-zoom { display: inline-flex; align-items: center; gap: 1px; padding-left: 6px; border-left: 1px solid var(--dsw-alias-border-l2, rgba(120, 130, 148, .24)); }
.dso-hud button { border: 0; background: transparent; color: inherit; padding: 0; margin: 0; height: 23px; min-width: 23px; border-radius: 999px; cursor: pointer; display: inline-grid; place-items: center; font: inherit; line-height: 1; }
.dso-hud button:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(120, 130, 148, .14)); }
.dso-hud button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4d6bfe); outline-offset: 1px; }
.dso-hud button.dso-hud-value { min-width: 39px; font-size: 10.5px; font-weight: 650; }
.dso-hud button.dso-hud-step { font-size: 15px; color: var(--dsw-alias-label-secondary, #5d6572); }
.dso-hud button:disabled { opacity: .35; cursor: default; }

@media (max-width: 680px) {
  .dso-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .dso-scenarios { grid-template-columns: minmax(0, 1fr); }
  .dso-card-body { padding-left: 17px; }
  .dso-hero-title { font-size: 17px; }
  .dso-hud { top: 48px; right: 8px; }
  .dso-side-update-pop { left: 12px; right: 12px; width: auto; }
}
@media (prefers-reduced-motion: reduce) {
  .dso-settings *, .dso-hud *, .dso-side-update * { transition: none !important; animation: none !important; }
}
`

export function installStyles(doc) {
  const style = doc.createElement('style')
  style.id = STYLE_ID
  style.textContent = STYLES
  doc.head?.appendChild(style)
  return () => style.remove()
}
