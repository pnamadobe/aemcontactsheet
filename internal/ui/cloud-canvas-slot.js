// Internal demo UI slot for Firefly Boards and Adobe Express exports, including
// cross-IMS-Org popup OAuth 2.0 + PKCE login and server-side profile persistence.
import React, { useEffect, useRef, useState } from 'react';

export function useCloudCanvas({ authCtx, callAction, guestConnection }) {
  const [savedBoardsProfiles, setSavedBoardsProfiles] = useState([]);
  const [boardsAccountMode, setBoardsAccountMode] = useState('current');
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [oauthRedirectUri, setOauthRedirectUri] = useState('');
  const [oauthInFlight, setOauthInFlight] = useState(null); // { state, label } | null
  const [oauthError, setOauthError] = useState('');
  const [showManualFallback, setShowManualFallback] = useState(false);
  const [customBoardsToken, setCustomBoardsToken] = useState('');
  const [customBoardsOrgName, setCustomBoardsOrgName] = useState('');
  const [savingManualProfile, setSavingManualProfile] = useState(false);
  const [boardsShareEmail, setBoardsShareEmail] = useState('');
  const [copiedExpressLink, setCopiedExpressLink] = useState(false);

  const popupRef = useRef(null);
  const pollTimerRef = useRef(null);
  const activeStateRef = useRef(null);

  function copyTextToClipboard(text) {
    try {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopiedExpressLink(true);
      setTimeout(() => setCopiedExpressLink(false), 5000);
    } catch {
      // ignore
    }
  }

  function stopOAuthPolling() {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    activeStateRef.current = null;
    setOauthInFlight(null);
  }

  useEffect(() => {
    // Clean up any legacy browser-stored cross-org tokens on mount
    try {
      window.localStorage?.removeItem('cs_saved_boards_profiles');
    } catch {
      // ignore
    }
    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!authCtx?.email) return;
    setBoardsShareEmail((prev) => prev || authCtx.email || '');
  }, [authCtx?.email]);

  function applyPrefsResponse(prefsRes) {
    if (!prefsRes || typeof prefsRes !== 'object') return;
    if (typeof prefsRes.oauthConfigured === 'boolean') {
      setOauthConfigured(prefsRes.oauthConfigured);
    }
    if (prefsRes.oauthRedirectUri) {
      setOauthRedirectUri(prefsRes.oauthRedirectUri);
    }
    if (Array.isArray(prefsRes.savedBoardsProfiles)) {
      setSavedBoardsProfiles(prefsRes.savedBoardsProfiles);
      const defId = prefsRes.defaultBoardsProfileId;
      if (defId === 'current') {
        setBoardsAccountMode('current');
      } else if (defId && prefsRes.savedBoardsProfiles.some((p) => p.id === defId)) {
        setBoardsAccountMode(`saved:${defId}`);
      } else if (prefsRes.savedBoardsProfiles.length === 0) {
        setBoardsAccountMode('current');
      } else {
        const firstActive = prefsRes.savedBoardsProfiles.find((p) => !p.tokenExpired || p.hasRefreshToken);
        setBoardsAccountMode(firstActive ? `saved:${firstActive.id}` : 'current');
      }
    }
  }

  function syncFromPrefs(prefsRes) {
    applyPrefsResponse(prefsRes);
  }

  async function finalizeOAuthState(state) {
    if (!state || activeStateRef.current !== state) return false;
    try {
      const res = await callAction('prefs', {
        method: 'GET',
        query: { authState: state },
      });
      if (res?.status === 'complete') {
        stopOAuthPolling();
        setOauthError('');
        applyPrefsResponse(res);
        if (res.profile?.id) {
          setBoardsAccountMode(`saved:${res.profile.id}`);
        }
        setShowManualFallback(false);
        guestConnection?.host?.toast?.display?.({
          variant: 'positive',
          message: `Signed in to "${res.profile?.name || 'Target IMS Org'}".`,
        });
        return true;
      }
      if (res?.status === 'error') {
        stopOAuthPolling();
        setOauthError(res.error || 'Cross-org sign-in was cancelled or failed.');
        return true;
      }
    } catch (err) {
      // Transient poll error — keep polling until timeout or user cancels
    }
    return false;
  }

  // Listen for postMessage from the OAuth popup callback page
  useEffect(() => {
    function onMessage(event) {
      const data = event?.data;
      if (!data || data.type !== 'cs-ims-auth-complete') return;
      if (data.state && data.state === activeStateRef.current) {
        finalizeOAuthState(data.state);
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [authCtx]);

  async function handleStartOAuthPopup({ prompt = 'select_account', replaceProfileId = null } = {}) {
    setOauthError('');
    try {
      const startRes = await callAction('prefs', {
        method: 'POST',
        body: {
          action: 'start_oauth',
          prompt,
          replaceProfileId,
        },
      });
      const { state, authorizeUrl } = startRes || {};
      if (!state || !authorizeUrl) {
        throw new Error('Could not initialize Adobe IMS sign-in.');
      }

      const w = 520;
      const h = 700;
      const left = Math.max(0, Math.round((window.screen?.width || 1280) / 2 - w / 2));
      const top = Math.max(0, Math.round((window.screen?.height || 800) / 2 - h / 2));
      const popup = window.open(
        authorizeUrl,
        'adobe_ims_org_login',
        `width=${w},height=${h},left=${left},top=${top},popup=yes,resizable=yes,scrollbars=yes`
      );
      if (!popup) {
        throw new Error('Popup was blocked by your browser. Please allow popups for this site and try again.');
      }

      popupRef.current = popup;
      activeStateRef.current = state;
      setOauthInFlight({ state, startedAt: Date.now() });

      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      const startedAt = Date.now();
      pollTimerRef.current = setInterval(async () => {
        if (Date.now() - startedAt > 5 * 60 * 1000) {
          stopOAuthPolling();
          setOauthError('Sign-in timed out. Click "Sign in to Another Org" to try again.');
          return;
        }
        const done = await finalizeOAuthState(state);
        if (!done && popupRef.current && popupRef.current.closed) {
          // Give one final poll in case the popup closed right after the callback saved state
          const finalCheck = await finalizeOAuthState(state);
          if (!finalCheck) {
            stopOAuthPolling();
          }
        }
      }, 1500);
    } catch (err) {
      stopOAuthPolling();
      setOauthError(err.message || 'Could not start cross-org sign-in.');
    }
  }

  function handleCancelOAuth() {
    try {
      if (popupRef.current && !popupRef.current.closed) {
        popupRef.current.close();
      }
    } catch {
      // ignore
    }
    stopOAuthPolling();
  }

  async function handleSaveManualProfile() {
    const cleanToken = customBoardsToken.trim().replace(/^Bearer\s+/i, '');
    if (!cleanToken) return null;
    setSavingManualProfile(true);
    setOauthError('');
    try {
      const existingId = boardsAccountMode.startsWith('saved:')
        ? boardsAccountMode.slice('saved:'.length)
        : null;
      const res = await callAction('prefs', {
        method: 'POST',
        body: {
          action: 'save_manual_profile',
          token: cleanToken,
          name: customBoardsOrgName.trim() || undefined,
          profileId: existingId || undefined,
        },
      });
      applyPrefsResponse(res);
      if (res?.profile?.id) {
        setBoardsAccountMode(`saved:${res.profile.id}`);
      }
      setCustomBoardsToken('');
      setCustomBoardsOrgName('');
      setShowManualFallback(false);
      guestConnection?.host?.toast?.display?.({
        variant: 'positive',
        message: `Saved Target IMS Org "${res?.profile?.name || 'Target Org'}".`,
      });
      return res?.profile || null;
    } catch (err) {
      setOauthError(err.message || 'Failed saving target IMS Org token.');
      return null;
    } finally {
      setSavingManualProfile(false);
    }
  }

  async function handleRemoveSavedBoardsProfile(id) {
    try {
      const res = await callAction('prefs', {
        method: 'POST',
        body: { action: 'remove_profile', profileId: id },
      });
      applyPrefsResponse(res);
    } catch {
      const nextList = savedBoardsProfiles.filter((p) => p.id !== id);
      setSavedBoardsProfiles(nextList);
      setBoardsAccountMode(nextList[0] ? `saved:${nextList[0].id}` : 'current');
    }
  }

  async function resolveTargetSelection() {
    if (boardsAccountMode.startsWith('saved:')) {
      const id = boardsAccountMode.slice('saved:'.length);
      const saved = savedBoardsProfiles.find((p) => p.id === id);
      if (customBoardsToken.trim()) {
        const refreshed = await handleSaveManualProfile();
        if (refreshed?.id) return { boardsProfileId: refreshed.id };
      }
      if (saved) {
        if (saved.tokenExpired && !saved.hasRefreshToken) {
          throw new Error(
            `Your session for "${saved.name}" has expired — please click "Sign in" in Target IMS Org to refresh it.`
          );
        }
        callAction('prefs', {
          method: 'POST',
          body: { action: 'set_default_profile', profileId: id },
        }).catch(() => {});
        return { boardsProfileId: id };
      }
    }
    if (customBoardsToken.trim()) {
      const savedEntry = await handleSaveManualProfile();
      if (savedEntry?.id) return { boardsProfileId: savedEntry.id };
    }
    return { boardsProfileId: null };
  }

  return {
    enabled: true,
    syncFromPrefs,
    async prepareGeneratePayload(outputFormat = 'pdf') {
      const isCloudCanvas = outputFormat === 'boards' || outputFormat === 'express';
      const target = isCloudCanvas ? await resolveTargetSelection() : { boardsProfileId: null };
      return {
        outputFormat,
        extraBody: isCloudCanvas
          ? {
              boardsProfileId: target.boardsProfileId,
              boardsShareEmail: boardsShareEmail.trim() || null,
            }
          : {},
      };
    },
    isCloudCanvasDirectResult(r = {}) {
      return (
        r.outputFormat === 'boards' ||
        Boolean(r.boardUrl) ||
        (r.outputFormat === 'express' && r.expressMode === 'direct')
      );
    },
    getToastMessage(outputFormat, title) {
      if (outputFormat === 'boards') return `Firefly Board "${title}" is ready.`;
      if (outputFormat === 'express') return `Adobe Express document "${title}" is ready.`;
      return `Contact sheet "${title}" is ready.`;
    },
    getProgressOverride(activeOutputFormat, done, total) {
      if (activeOutputFormat === 'boards') {
        return {
          heading: 'Building Firefly Board…',
          detail: `Placing asset cards and metadata lines on canvas (${done} / ${total})…`,
          barColor: 'var(--s2-purple)',
        };
      }
      if (activeOutputFormat === 'express') {
        return {
          heading: 'Building Adobe Express document…',
          detail: `Creating multi-page editable Adobe Express project (${done} / ${total})…`,
          barColor: 'var(--s2-purple)',
        };
      }
      return null;
    },
    renderTopBarButtons(onGenerate) {
      return (
        <>
          <button
            className="s2-btn"
            style={{ borderColor: '#6e56cf', color: '#5b3fd1', fontWeight: 600 }}
            onClick={() => onGenerate('express')}
          >
            Open in Adobe Express
          </button>
          <button className="s2-btn s2-btn-boards" onClick={() => onGenerate('boards')}>
            Send to Firefly Boards
          </button>
        </>
      );
    },
    renderInspectorSection() {
      const selectedSaved = boardsAccountMode.startsWith('saved:')
        ? savedBoardsProfiles.find((p) => p.id === boardsAccountMode.slice('saved:'.length))
        : null;
      const selectedExpired = Boolean(selectedSaved && selectedSaved.tokenExpired && !selectedSaved.hasRefreshToken);

      return (
        <div className="s2-field" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--s2-border-subtle)' }}>
          <label className="s2-label">Firefly Boards / Adobe Express Target IMS Org</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <select
              className="s2-select"
              value={boardsAccountMode}
              onChange={(e) => {
                const nextVal = e.target.value;
                setBoardsAccountMode(nextVal);
                setOauthError('');
                const nextProfileId = nextVal.startsWith('saved:')
                  ? nextVal.slice('saved:'.length)
                  : 'current';
                callAction('prefs', {
                  method: 'POST',
                  body: { action: 'set_default_profile', profileId: nextProfileId },
                }).catch(() => {});
              }}
            >
              <option value="current">
                Current AEM Org ({authCtx?.imsOrg?.replace('@AdobeOrg', '') || 'Default'}) + Auto-share link
              </option>
              {savedBoardsProfiles.length > 0 && (
                <optgroup label="Connected Target Orgs (Firefly Boards & Express)">
                  {savedBoardsProfiles.map((p) => (
                    <option key={p.id} value={`saved:${p.id}`}>
                      ★ {p.name}
                      {p.tokenExpired && !p.hasRefreshToken ? ' (Expired — sign in again)' : ''}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {boardsAccountMode.startsWith('saved:') && (
              <button
                type="button"
                className="s2-btn s2-btn-sm"
                style={{ height: 32 }}
                title="Remove connected org"
                onClick={() => handleRemoveSavedBoardsProfile(boardsAccountMode.slice('saved:'.length))}
              >
                ✕
              </button>
            )}
          </div>

          {/* Primary Cross-IMS-Org Popup Sign-In Controls */}
          <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="s2-btn s2-btn-accent s2-btn-sm"
              style={{ height: 30 }}
              disabled={Boolean(oauthInFlight) || !oauthConfigured}
              title={
                oauthConfigured
                  ? 'Open a clean Adobe IMS popup window to sign into another IMS Org'
                  : 'Set CROSS_ORG_IMS_CLIENT_ID in .env to enable popup login'
              }
              onClick={() =>
                handleStartOAuthPopup({
                  prompt: 'select_account',
                  replaceProfileId: selectedExpired ? selectedSaved.id : null,
                })
              }
            >
              {oauthInFlight
                ? 'Waiting for sign-in…'
                : selectedExpired
                ? `Re-sign in to ${selectedSaved.name.split(' (')[0]}…`
                : '+ Sign in to Another Org…'}
            </button>
            {oauthConfigured && !oauthInFlight && (
              <button
                type="button"
                className="s2-btn s2-btn-quiet s2-btn-sm"
                style={{ height: 30, fontSize: 11.5 }}
                title="Force fresh Adobe ID email/password sign-in in popup"
                onClick={() => handleStartOAuthPopup({ prompt: 'login' })}
              >
                Switch Account
              </button>
            )}
            {oauthInFlight && (
              <button
                type="button"
                className="s2-btn s2-btn-quiet s2-btn-sm"
                style={{ height: 30 }}
                onClick={handleCancelOAuth}
              >
                Cancel
              </button>
            )}
          </div>

          {oauthInFlight && (
            <div style={{ marginTop: 8, padding: '7px 10px', borderRadius: 6, background: 'var(--s2-bg-base)', border: '1px solid var(--s2-border-subtle)', fontSize: 11.5, color: 'var(--s2-text-secondary)' }}>
              Complete Adobe IMS sign-in in the popup window. This panel updates automatically when done.
            </div>
          )}

          {!oauthConfigured && (
            <div style={{ marginTop: 8, padding: '7px 10px', borderRadius: 6, background: 'var(--s2-bg-base)', border: '1px solid var(--s2-border-subtle)', fontSize: 11, color: 'var(--s2-text-muted)', lineHeight: 1.45 }}>
              To enable 1-click popup sign-in, set <code>CROSS_ORG_IMS_CLIENT_ID</code> in <code>.env</code> and register
              {oauthRedirectUri ? (
                <>
                  {' '}
                  <code style={{ wordBreak: 'break-all' }}>{oauthRedirectUri}</code>
                </>
              ) : (
                ' the ims-callback URL'
              )}{' '}
              as a Redirect URI in Adobe Developer Console.
            </div>
          )}

          {oauthError && (
            <div className="s2-banner-warn" style={{ marginTop: 8, padding: '6px 8px', fontSize: 11.5 }}>
              {oauthError}
            </div>
          )}

          {/* Collapsed Advanced Manual Token Fallback */}
          <div style={{ marginTop: 6 }}>
            <button
              type="button"
              className="s2-btn s2-btn-quiet s2-btn-sm"
              style={{ padding: '2px 4px', height: 'auto', fontSize: 11, color: 'var(--s2-text-muted)' }}
              onClick={() => setShowManualFallback((v) => !v)}
            >
              {showManualFallback ? '▾ Hide manual token paste' : '▸ Advanced: Paste token manually'}
            </button>
          </div>

          {showManualFallback && (
            <div style={{ marginTop: 6, padding: 10, borderRadius: 6, background: 'var(--s2-bg-base)', border: '1px solid var(--s2-border-subtle)' }}>
              <label className="s2-label">
                1. Paste Bearer Token from Target Firefly Boards or Adobe Express Tab
              </label>
              <input
                className="s2-input"
                type="password"
                placeholder="Paste Bearer token (stored server-side only)…"
                value={customBoardsToken}
                onChange={(e) => setCustomBoardsToken(e.target.value)}
              />
              <div style={{ fontSize: 11, color: 'var(--s2-text-muted)', marginTop: 4 }}>
                Tip: In your Firefly Boards or Adobe Express tab DevTools console, run{' '}
                <code style={{ background: '#fff', padding: '1px 4px', borderRadius: 3 }}>
                  copy(window.adobeIMS.getAccessToken().token)
                </code>
              </div>

              <label className="s2-label" style={{ marginTop: 8 }}>
                2. Org / Profile Name (Optional — auto-detected server-side)
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="s2-input"
                  type="text"
                  placeholder="e.g. Adobe Corp / Creative Studio Org"
                  value={customBoardsOrgName}
                  onChange={(e) => setCustomBoardsOrgName(e.target.value)}
                />
                <button
                  type="button"
                  className="s2-btn s2-btn-accent s2-btn-sm"
                  style={{ height: 32 }}
                  disabled={!customBoardsToken.trim() || savingManualProfile}
                  onClick={handleSaveManualProfile}
                >
                  {savingManualProfile ? 'Saving…' : 'Save Org'}
                </button>
              </div>
            </div>
          )}

          <div style={{ marginTop: 8 }}>
            <label className="s2-label">Auto-grant Editor access to email / profile</label>
            <input
              className="s2-input"
              type="email"
              placeholder="e.g. user@company.com (can open in any IMS Org)"
              value={boardsShareEmail}
              onChange={(e) => setBoardsShareEmail(e.target.value)}
            />
          </div>
        </div>
      );
    },
    renderCompletionCard({ r, config, warnings, readyDownloadUrl, tier, onBack, onClose, formatBytes }) {
      const isBoards = r.outputFormat === 'boards' || Boolean(r.boardUrl);
      const isExpress = r.outputFormat === 'express' || Boolean(r.expressUrl);
      const isExpressDirect = isExpress && r.expressMode === 'direct';
      if (!isBoards && !isExpress) return null;

      return (
        <div className="s2-state-card">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '4px 10px', borderRadius: 999, background: 'var(--s2-positive-subtle)', color: 'var(--s2-positive)', fontSize: 12, fontWeight: 700, marginBottom: 12 }}>
            ✓{' '}
            {isBoards
              ? 'Firefly Board Created'
              : isExpressDirect
              ? 'Adobe Express Document Created'
              : 'Ready for Adobe Express'}
          </div>
          <h3 style={{ margin: '0 0 6px', fontSize: 19 }}>
            {config.header.title || r.fileName}
          </h3>
          {isBoards ? (
            <p style={{ margin: '0 0 14px', fontSize: 13.5, color: 'var(--s2-text-secondary)' }}>
              {r.placedCards ?? r.assets} asset cards with separate editable metadata lines placed on your Firefly Board.
            </p>
          ) : isExpressDirect ? (
            <>
              <p style={{ margin: '0 0 10px', fontSize: 13.5, color: 'var(--s2-text-secondary)' }}>
                {r.pages} {r.pages === 1 ? 'page' : 'pages'} · {r.assets} assets converted into a multi-page editable Adobe Express document.
              </p>
              {r.expressUrl && (
                <div className="s2-asset-selector-row" style={{ marginBottom: 14, gap: 8 }}>
                  <span className="s2-asset-selector-path" style={{ userSelect: 'all' }} title={r.expressUrl}>
                    {r.expressUrl}
                  </span>
                  <button
                    type="button"
                    className="s2-btn s2-btn-sm"
                    onClick={() => copyTextToClipboard(r.expressUrl)}
                  >
                    {copiedExpressLink ? '✓ Copied' : 'Copy Link'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <p style={{ margin: '0 0 10px', fontSize: 13.5, color: 'var(--s2-text-secondary)' }}>
                {r.pages} {r.pages === 1 ? 'page' : 'pages'} · {r.assets} assets · {formatBytes(r.bytes)}
              </p>
              <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--s2-text-secondary)', lineHeight: 1.45 }}>
                Click <strong>Download PDF &amp; Copy Express Link</strong> below, paste (<code>Cmd+V</code>) into a new browser tab, and drop the PDF into{' '}
                <strong>Start from your content</strong> in Adobe Express.
              </p>
              {r.aemPath && (
                <div className="s2-asset-selector-row" style={{ marginBottom: 14 }}>
                  <span className="s2-asset-selector-path" title={r.aemPath}>{r.aemPath}</span>
                </div>
              )}
            </>
          )}

          {(warnings || []).map((w, i) => (
            <div key={i} className="s2-banner-warn" style={{ margin: '0 0 12px' }}>{w}</div>
          ))}

          {copiedExpressLink && (
            <div
              style={{
                margin: '0 0 12px',
                padding: '8px 12px',
                borderRadius: 6,
                background: 'var(--s2-positive-subtle)',
                color: 'var(--s2-positive)',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              ✓ Adobe Express link copied to clipboard! Open a new browser tab (Cmd+T) and paste (Cmd+V).
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, marginTop: 20, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button className="s2-btn s2-btn-quiet" onClick={onBack}>
              Back to editor
            </button>
            {!isBoards && !isExpressDirect && r.aemPath && tier === 'author' && (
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
            {isBoards && r.boardUrl ? (
              <a className="s2-btn s2-btn-boards" href={r.boardUrl} target="_blank" rel="noreferrer">
                Open in Firefly Boards ↗
              </a>
            ) : isExpressDirect && r.expressUrl ? (
              <button
                type="button"
                className="s2-btn s2-btn-boards"
                onClick={() => copyTextToClipboard(r.expressUrl)}
              >
                {copiedExpressLink ? '✓ Express Link Copied (Paste in New Tab)' : 'Copy Adobe Express Link'}
              </button>
            ) : readyDownloadUrl ? (
              <a
                className="s2-btn s2-btn-boards"
                href={readyDownloadUrl}
                download={r.fileName || 'contact-sheet.pdf'}
                onClick={() => {
                  copyTextToClipboard(r.expressUrl || 'https://new.express.adobe.com/');
                }}
              >
                {copiedExpressLink ? '✓ Downloaded & Express Link Copied!' : 'Download PDF & Copy Express Link'}
              </a>
            ) : null}
            <button className="s2-btn" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      );
    },
  };
}
