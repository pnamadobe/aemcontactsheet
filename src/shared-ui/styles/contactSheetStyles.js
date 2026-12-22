// Adobe Spectrum 2 / AEM Assets View design tokens and Contact Sheet modal styles.
export const SPECTRUM_CSS = `
:root {
  --s2-bg-base: #f8f8f8;
  --s2-bg-layer-1: #ffffff;
  --s2-bg-layer-2: #f3f3f3;
  --s2-bg-canvas: #eef0f3;
  --s2-border-subtle: #e6e6e6;
  --s2-border: #d5d5d5;
  --s2-border-strong: #b1b1b1;
  --s2-text-primary: #222222;
  --s2-text-secondary: #505050;
  --s2-text-muted: #717171;
  --s2-accent: #0265dc;
  --s2-accent-hover: #0054b6;
  --s2-accent-subtle: #e5f0fe;
  --s2-purple: #6e3ff3;
  --s2-purple-hover: #5a2de0;
  --s2-positive: #05834e;
  --s2-positive-subtle: #e3fcef;
  --s2-warning: #cb6f10;
  --s2-warning-subtle: #fff5eb;
  --s2-danger: #d73220;
  --s2-danger-subtle: #ffebe7;
  --s2-radius-sm: 6px;
  --s2-radius-md: 8px;
  --s2-radius-lg: 10px;
  --s2-radius-pill: 9999px;
  --s2-font: "Adobe Clean", "Source Sans 3", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  font-family: var(--s2-font);
  color: var(--s2-text-primary);
  background: var(--s2-bg-base);
  -webkit-font-smoothing: antialiased;
}
.s2-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
  overflow: hidden;
  background: var(--s2-bg-base);
}
.s2-topbar {
  height: 56px;
  background: var(--s2-bg-layer-1);
  border-bottom: 1px solid var(--s2-border-subtle);
  padding: 0 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-shrink: 0;
  z-index: 10;
}
.s2-topbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.s2-brand-badge {
  width: 30px;
  height: 30px;
  border-radius: 7px;
  background: var(--s2-accent-subtle);
  color: var(--s2-accent);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.s2-title-group {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.s2-app-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--s2-text-primary);
  white-space: nowrap;
}
.s2-source-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--s2-text-secondary);
  background: var(--s2-bg-layer-2);
  padding: 3px 10px;
  border-radius: var(--s2-radius-pill);
  max-width: 380px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.s2-count-badge {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--s2-accent);
  background: var(--s2-accent-subtle);
  padding: 2px 8px;
  border-radius: var(--s2-radius-pill);
  white-space: nowrap;
}
.s2-topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.s2-divider-v {
  width: 1px;
  height: 22px;
  background: var(--s2-border-subtle);
  margin: 0 4px;
}
.s2-btn {
  height: 32px;
  padding: 0 14px;
  border-radius: var(--s2-radius-pill);
  font-family: var(--s2-font);
  font-size: 13px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease, color 120ms ease, box-shadow 120ms ease;
  border: 1.5px solid var(--s2-border);
  background: var(--s2-bg-layer-1);
  color: var(--s2-text-primary);
  white-space: nowrap;
  text-decoration: none;
}
.s2-btn:hover:not(:disabled) {
  background: var(--s2-bg-layer-2);
  border-color: var(--s2-border-strong);
}
.s2-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.s2-btn-quiet {
  border-color: transparent;
  background: transparent;
  color: var(--s2-text-secondary);
}
.s2-btn-quiet:hover:not(:disabled) {
  background: var(--s2-bg-layer-2);
  border-color: transparent;
  color: var(--s2-text-primary);
}
.s2-btn-accent {
  background: var(--s2-accent);
  border-color: var(--s2-accent);
  color: #ffffff;
}
.s2-btn-accent:hover:not(:disabled) {
  background: var(--s2-accent-hover);
  border-color: var(--s2-accent-hover);
}
.s2-btn-boards {
  background: var(--s2-purple);
  border-color: var(--s2-purple);
  color: #ffffff;
}
.s2-btn-boards:hover:not(:disabled) {
  background: var(--s2-purple-hover);
  border-color: var(--s2-purple-hover);
}
.s2-btn-sm {
  height: 28px;
  padding: 0 11px;
  font-size: 12px;
}
.s2-workspace {
  flex: 1;
  display: grid;
  grid-template-columns: 360px minmax(0, 1fr);
  min-height: 0;
  width: 100%;
  overflow: hidden;
}
.s2-sidebar {
  width: 360px;
  background: var(--s2-bg-layer-1);
  border-right: 1px solid var(--s2-border-subtle);
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
}
.s2-section {
  padding: 16px 18px;
  border-bottom: 1px solid var(--s2-border-subtle);
}
.s2-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.s2-section-title {
  font-size: 11.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--s2-text-secondary);
  margin: 0;
}
.s2-field {
  margin-bottom: 10px;
}
.s2-field:last-child {
  margin-bottom: 0;
}
.s2-label {
  display: block;
  font-size: 12px;
  font-weight: 500;
  color: var(--s2-text-secondary);
  margin-bottom: 4px;
}
.s2-input, .s2-select {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border-radius: var(--s2-radius-sm);
  border: 1px solid var(--s2-border);
  background: var(--s2-bg-layer-1);
  font-family: var(--s2-font);
  font-size: 13px;
  color: var(--s2-text-primary);
  outline: none;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.s2-input:focus, .s2-select:focus {
  border-color: var(--s2-accent);
  box-shadow: 0 0 0 2px rgba(2, 101, 220, 0.18);
}
.s2-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.s2-grid-sort {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 92px;
  gap: 8px;
  align-items: end;
}
.s2-chip-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 10px;
}
.s2-chip {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 74px 58px 24px;
  gap: 6px;
  align-items: center;
  background: var(--s2-bg-base);
  border: 1px solid var(--s2-border-subtle);
  border-radius: var(--s2-radius-sm);
  padding: 5px 8px;
  font-size: 12.5px;
}
.s2-chip-title {
  font-weight: 600;
  color: var(--s2-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.s2-chip-select {
  height: 24px;
  padding: 0 4px;
  font-size: 11.5px;
  border-radius: 4px;
  border: 1px solid var(--s2-border);
  background: #ffffff;
}
.s2-chip-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--s2-text-secondary);
  cursor: pointer;
  user-select: none;
}
.s2-chip-remove {
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--s2-text-muted);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
}
.s2-chip-remove:hover {
  background: var(--s2-danger-subtle);
  color: var(--s2-danger);
}
.s2-asset-selector-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: var(--s2-bg-base);
  border: 1px solid var(--s2-border-subtle);
  border-radius: var(--s2-radius-sm);
  padding: 6px 10px;
  font-size: 12.5px;
}
.s2-asset-selector-path {
  color: var(--s2-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
}
.s2-checkbox-row {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 8px;
}
.s2-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--s2-text-primary);
  cursor: pointer;
  user-select: none;
}
.s2-preview-stage {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--s2-bg-canvas);
  position: relative;
}
.s2-preview-bar {
  height: 44px;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--s2-border-subtle);
  padding: 0 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12.5px;
  color: var(--s2-text-secondary);
  flex-shrink: 0;
}
.s2-preview-stats {
  display: flex;
  align-items: center;
  gap: 10px;
}
.s2-stat-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--s2-border-strong);
}
.s2-zoom-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}
.s2-zoom-pill {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--s2-radius-pill);
  border: 1px solid var(--s2-border);
  background: var(--s2-bg-layer-1);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--s2-text-secondary);
  cursor: pointer;
}
.s2-zoom-pill.active {
  background: var(--s2-accent-subtle);
  border-color: var(--s2-accent);
  color: var(--s2-accent);
}
.s2-preview-viewport {
  flex: 1;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  position: relative;
}
.s2-preview-iframe {
  width: 100%;
  height: 100%;
  border: none;
  display: block;
  background: transparent;
}
.s2-state-screen {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  background: var(--s2-bg-canvas);
}
.s2-state-card {
  width: 100%;
  max-width: 520px;
  background: var(--s2-bg-layer-1);
  border: 1px solid var(--s2-border-subtle);
  border-radius: var(--s2-radius-lg);
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.08);
  padding: 28px 32px;
}
.s2-progress-track {
  width: 100%;
  height: 6px;
  background: var(--s2-bg-layer-2);
  border-radius: 999px;
  overflow: hidden;
  margin: 14px 0;
}
.s2-progress-fill {
  height: 100%;
  background: var(--s2-accent);
  border-radius: 999px;
  transition: width 250ms ease;
}
.s2-banner-warn {
  margin: 12px 18px 0;
  padding: 10px 12px;
  background: var(--s2-warning-subtle);
  border: 1px solid #f5c490;
  border-radius: var(--s2-radius-sm);
  font-size: 12px;
  color: #8a4600;
}
.s2-picker-drawer {
  margin: 12px 18px;
  padding: 12px;
  background: var(--s2-bg-layer-1);
  border: 1.5px solid var(--s2-accent);
  border-radius: var(--s2-radius-md);
  box-shadow: 0 6px 20px rgba(2, 101, 220, 0.10);
}
.s2-picker-list {
  list-style: none;
  margin: 8px 0;
  padding: 4px;
  max-height: 160px;
  overflow-y: auto;
  border: 1px solid var(--s2-border-subtle);
  border-radius: var(--s2-radius-sm);
  background: var(--s2-bg-base);
}
.s2-picker-item {
  width: 100%;
  text-align: left;
  padding: 6px 8px;
  border: none;
  border-radius: 4px;
  background: transparent;
  font-family: var(--s2-font);
  font-size: 12.5px;
  color: var(--s2-text-primary);
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
}
.s2-picker-item:hover {
  background: var(--s2-accent-subtle);
  color: var(--s2-accent);
}
`;
