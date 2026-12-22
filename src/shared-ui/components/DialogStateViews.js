// Full-screen modal state views for Resolving, Error, Generating, and Completed (`done`) phases.
import React from 'react';
import { formatBytes } from '../../../packages/core/index.js';
import { SPECTRUM_CSS } from '../styles/contactSheetStyles.js';

export function ResolvingView({ resolveProgress }) {
  const pct = resolveProgress.total ? Math.round((resolveProgress.done / resolveProgress.total) * 100) : 35;
  return (
    <div className="s2-shell">
      <style>{SPECTRUM_CSS}</style>
      <div className="s2-state-screen">
        <div className="s2-state-card">
          <h3 style={{ margin: '0 0 6px', fontSize: 18 }}>Preparing contact sheet</h3>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--s2-text-secondary)' }}>
            {resolveProgress.total
              ? `Reading metadata for ${resolveProgress.done} of ${resolveProgress.total} assets…`
              : 'Inspecting folder contents and discovering metadata schema…'}
          </p>
          <div className="s2-progress-track">
            <div className="s2-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ErrorView({ errorMsg, hasModel, onBack, onClose }) {
  return (
    <div className="s2-shell">
      <style>{SPECTRUM_CSS}</style>
      <div className="s2-state-screen">
        <div className="s2-state-card">
          <h3 style={{ margin: '0 0 8px', fontSize: 18, color: 'var(--s2-danger)' }}>
            Could not complete contact sheet
          </h3>
          <p style={{ margin: '0 0 20px', fontSize: 13.5, color: 'var(--s2-text-secondary)', lineHeight: 1.5 }}>
            {errorMsg}
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            {hasModel && (
              <button className="s2-btn" onClick={onBack}>
                Back to settings
              </button>
            )}
            <button className="s2-btn s2-btn-accent" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function GeneratingView({ generateJob, paginated, activeOutputFormat, cloudCanvas, onClose }) {
  const p = generateJob?.progress || { done: 0, total: paginated?.totalAssets || 0 };
  const totalCount = p.total || paginated?.totalAssets || 0;
  const pct = p.total ? Math.max(15, Math.round((p.done / p.total) * 100)) : 45;
  const progOverride = cloudCanvas.getProgressOverride(activeOutputFormat, p.done, totalCount);
  return (
    <div className="s2-shell">
      <style>{SPECTRUM_CSS}</style>
      <div className="s2-state-screen">
        <div className="s2-state-card">
          <h3 style={{ margin: '0 0 6px', fontSize: 18 }}>
            {progOverride?.heading || 'Generating contact sheet PDF…'}
          </h3>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--s2-text-secondary)' }}>
            {progOverride?.detail || `Rendering high-resolution pages and uploading to AEM Assets (${p.done} / ${totalCount})…`}
          </p>
          <div className="s2-progress-track">
            <div
              className="s2-progress-fill"
              style={{
                width: `${pct}%`,
                background: progOverride?.barColor || 'var(--s2-accent)',
              }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
            <span style={{ fontSize: 12, color: 'var(--s2-text-muted)' }}>
              This job continues in the background if you close the dialog.
            </span>
            <button className="s2-btn s2-btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DoneView({
  generateJob,
  config,
  readyDownloadUrl,
  tier,
  cloudCanvas,
  guestConnection,
  onBack,
  onClose,
}) {
  const r = generateJob?.result || {};
  const customCard = cloudCanvas.renderCompletionCard({
    r,
    config,
    warnings: generateJob?.warnings || [],
    readyDownloadUrl,
    tier,
    onBack,
    onClose,
    formatBytes,
  });
  if (customCard) {
    return (
      <div className="s2-shell">
        <style>{SPECTRUM_CSS}</style>
        <div className="s2-state-screen">{customCard}</div>
      </div>
    );
  }
  return (
    <div className="s2-shell">
      <style>{SPECTRUM_CSS}</style>
      <div className="s2-state-screen">
        <div className="s2-state-card">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '4px 10px', borderRadius: 999, background: 'var(--s2-positive-subtle)', color: 'var(--s2-positive)', fontSize: 12, fontWeight: 700, marginBottom: 12 }}>
            ✓ {r.aemPath ? 'Saved to AEM Assets' : 'Contact Sheet Ready for Download'}
          </div>
          <h3 style={{ margin: '0 0 6px', fontSize: 19 }}>
            {config.header.title || r.fileName}
          </h3>
          <p style={{ margin: '0 0 10px', fontSize: 13.5, color: 'var(--s2-text-secondary)' }}>
            {r.pages} {r.pages === 1 ? 'page' : 'pages'} · {r.assets} assets · {formatBytes(r.bytes)}
          </p>
          {r.aemPath && (
            <div className="s2-asset-selector-row" style={{ marginBottom: 14 }}>
              <span className="s2-asset-selector-path" title={r.aemPath}>{r.aemPath}</span>
            </div>
          )}

          {(generateJob?.warnings || []).map((w, i) => (
            <div key={i} className="s2-banner-warn" style={{ margin: '0 0 12px' }}>{w}</div>
          ))}

          <div style={{ display: 'flex', gap: 8, marginTop: 20, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button className="s2-btn s2-btn-quiet" onClick={onBack}>
              Back to editor
            </button>
            {r.aemPath && tier === 'author' && (
              <button
                className="s2-btn"
                onClick={async () => {
                  await guestConnection?.host?.modal?.closeDialog?.().catch(() => {});
                  await guestConnection?.host?.router?.navigateToAssetDetails?.({ assetPath: r.aemPath });
                }}
              >
                Open in AEM
              </button>
            )}
            {readyDownloadUrl ? (
              <a
                className="s2-btn s2-btn-accent"
                href={readyDownloadUrl}
                download={r.fileName || 'contact-sheet.pdf'}
                target="_blank"
                rel="noreferrer"
              >
                Download PDF
              </a>
            ) : (
              <button className="s2-btn" disabled>
                Preparing download link…
              </button>
            )}
            <button className="s2-btn" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
