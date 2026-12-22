// Public OAuth 2.0 callback web action (`require-adobe-auth: false`) for cross-IMS-Org popup login.
// Exchanges the authorization code + PKCE verifier for an IMS token + refresh token, stores the
// result under `oauth-state/{state}.json`, and returns a self-closing HTML page that notifies the opener.
import { readFileObject, writeFileObject } from '../../../actions/lib/store.js';
import { exchangeAuthCode, getOAuthConfig, resolveImsProfileMeta } from '../lib/ims-oauth.js';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function htmlResponse(statusCode, { ok, title, detail, state = '' }) {
  const safeState = JSON.stringify(String(state || ''));
  const badgeColor = ok ? '#05834e' : '#d73220';
  const badgeBg = ok ? '#e6f7ef' : '#fdecea';
  const icon = ok ? '✓' : '✕';
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} — AEM Contact Sheets</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8f8f8;
      color: #222;
    }
    .card {
      max-width: 400px;
      margin: 24px;
      padding: 28px 24px;
      background: #fff;
      border-radius: 12px;
      border: 1px solid #e1e1e1;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06);
      text-align: center;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border-radius: 999px;
      background: ${badgeBg};
      color: ${badgeColor};
      font-size: 22px;
      font-weight: 700;
      margin-bottom: 14px;
    }
    h1 { margin: 0 0 8px; font-size: 18px; }
    p { margin: 0 0 18px; font-size: 13.5px; color: #555; line-height: 1.45; }
    button {
      padding: 8px 18px;
      border-radius: 999px;
      border: 1px solid #d5d5d5;
      background: #fff;
      color: #222;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { background: #f2f2f2; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${icon}</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(detail)}</p>
    <button type="button" onclick="window.close()">Close Window</button>
  </div>
  <script>
    (function () {
      var payload = {
        type: 'cs-ims-auth-complete',
        ok: ${ok ? 'true' : 'false'},
        state: ${safeState}
      };
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, '*');
        }
      } catch (e) {}
      if (${ok ? 'true' : 'false'}) {
        setTimeout(function () {
          try { window.close(); } catch (e) {}
        }, 450);
      }
    })();
  </script>
</body>
</html>`;
  return {
    statusCode,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    },
    body: html,
  };
}

export async function main(params = {}) {
  const fetchImpl = params.fetchImpl || globalThis.fetch;
  const state = String(params.state || '').trim();
  const code = String(params.code || '').trim();
  const oauthError = String(params.error || '').trim();
  const oauthErrorDesc = String(params.error_description || '').trim();

  if (!state || !/^[a-zA-Z0-9_-]{12,128}$/.test(state)) {
    return htmlResponse(400, {
      ok: false,
      title: 'Invalid Sign-In State',
      detail: 'Missing or invalid OAuth state parameter. Please close this window and try signing in again.',
    });
  }

  const stateKey = `oauth-state/${state}.json`;
  const rawState = await readFileObject(stateKey, true);
  if (!rawState) {
    return htmlResponse(400, {
      ok: false,
      title: 'Sign-In Session Expired',
      detail: 'This sign-in session was not found or already completed. Close this window and start again.',
      state,
    });
  }

  let pending;
  try {
    pending = JSON.parse(rawState);
  } catch {
    return htmlResponse(400, {
      ok: false,
      title: 'Corrupted Sign-In State',
      detail: 'Please close this window and start sign-in again.',
      state,
    });
  }

  if (pending.createdAt && Date.now() - Number(pending.createdAt) > STATE_TTL_MS) {
    return htmlResponse(400, {
      ok: false,
      title: 'Sign-In Timed Out',
      detail: 'The 10-minute sign-in window expired. Close this window and click Sign in to Another Org again.',
      state,
    });
  }

  if (oauthError) {
    await writeFileObject(
      stateKey,
      JSON.stringify({
        ...pending,
        status: 'error',
        error: oauthErrorDesc || oauthError,
        completedAt: Date.now(),
      })
    );
    return htmlResponse(400, {
      ok: false,
      title: 'Sign-In Cancelled or Denied',
      detail: oauthErrorDesc || oauthError,
      state,
    });
  }

  if (!code) {
    return htmlResponse(400, {
      ok: false,
      title: 'Missing Authorization Code',
      detail: 'Adobe IMS did not return an authorization code. Please try again.',
      state,
    });
  }

  try {
    const oauthCfg = getOAuthConfig(params);
    const clientId = pending.clientId || oauthCfg.clientId;
    const redirectUri = pending.redirectUri || oauthCfg.redirectUri;
    if (!clientId || !redirectUri) {
      throw new Error('Cross-IMS-Org OAuth client is not configured on this runtime.');
    }

    const tokens = await exchangeAuthCode({
      code,
      codeVerifier: pending.codeVerifier,
      clientId,
      clientSecret: oauthCfg.clientSecret,
      redirectUri,
      fetchImpl,
    });

    const meta = await resolveImsProfileMeta(tokens.accessToken, fetchImpl);
    const profile = {
      id: pending.replaceProfileId || meta.id,
      name: meta.name,
      orgId: meta.orgId,
      email: meta.email,
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
      authMethod: 'oauth',
      tokenExpired: false,
      updatedAt: new Date().toISOString(),
    };

    await writeFileObject(
      stateKey,
      JSON.stringify({
        ...pending,
        status: 'complete',
        profile,
        completedAt: Date.now(),
      })
    );

    return htmlResponse(200, {
      ok: true,
      title: `Connected to ${profile.name}`,
      detail: 'Returning to AEM Contact Sheets… You can close this window if it does not close automatically.',
      state,
    });
  } catch (err) {
    await writeFileObject(
      stateKey,
      JSON.stringify({
        ...pending,
        status: 'error',
        error: err.message || 'OAuth token exchange failed',
        completedAt: Date.now(),
      })
    );
    return htmlResponse(500, {
      ok: false,
      title: 'Could Not Complete Sign-In',
      detail: err.message || 'Adobe IMS token exchange failed. Please close this window and try again.',
      state,
    });
  }
}
