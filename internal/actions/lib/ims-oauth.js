// Cross-IMS-Org OAuth 2.0 + PKCE (S256) helpers for the internal demo build.
// Tokens and refresh tokens remain server-side in App Builder Files (`prefs/{orgId}/{userHash}.json`).
import crypto from 'node:crypto';

export const IMS_AUTHORIZE_URL = 'https://ims-na1.adobelogin.com/ims/authorize/v2';
export const IMS_TOKEN_URL = 'https://ims-na1.adobelogin.com/ims/token/v3';
export const IMS_PROFILE_URL = 'https://ims-na1.adobelogin.com/ims/profile/v1';
export const IMS_ORGS_URL = 'https://ims-na1.adobelogin.com/ims/organizations/v6';
export const DEFAULT_CROSS_ORG_SCOPES =
  'openid,AdobeID,offline_access,read_organizations,additional_info.projectedProductContext';

function cleanEnv(val) {
  const s = String(val || '').trim();
  return s && !s.startsWith('$') ? s : '';
}

export function normalizeScopes(rawScopes) {
  return String(rawScopes || '')
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(',');
}

export function getOAuthConfig(params = {}) {
  const clientId = cleanEnv(params.CROSS_ORG_IMS_CLIENT_ID) || cleanEnv(process.env.CROSS_ORG_IMS_CLIENT_ID);
  const clientSecret = cleanEnv(params.CROSS_ORG_IMS_CLIENT_SECRET) || cleanEnv(process.env.CROSS_ORG_IMS_CLIENT_SECRET);
  const scopes = normalizeScopes(
    cleanEnv(params.CROSS_ORG_IMS_SCOPES) ||
      cleanEnv(process.env.CROSS_ORG_IMS_SCOPES) ||
      DEFAULT_CROSS_ORG_SCOPES
  );
  const ns = cleanEnv(process.env.__OW_NAMESPACE);
  const explicitRedirect =
    cleanEnv(params.CROSS_ORG_IMS_REDIRECT_URI) || cleanEnv(process.env.CROSS_ORG_IMS_REDIRECT_URI);
  const redirectUri =
    explicitRedirect ||
    (ns ? `https://${ns}.adobeioruntime.net/api/v1/web/contactsheet/ims-callback` : '');

  return {
    configured: Boolean(clientId && redirectUri),
    clientId,
    clientSecret,
    scopes,
    redirectUri,
  };
}

export function decodeJwtClaims(rawToken) {
  try {
    const clean = String(rawToken || '').trim().replace(/^Bearer\s+/i, '');
    const parts = clean.split('.');
    if (parts.length < 2) return {};
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function generatePkcePair() {
  const state = crypto.randomBytes(24).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { state, codeVerifier, codeChallenge };
}

export function buildAuthorizeUrl({
  clientId,
  redirectUri,
  scopes = DEFAULT_CROSS_ORG_SCOPES,
  state,
  codeChallenge,
  prompt = 'select_account',
}) {
  const url = new URL(IMS_AUTHORIZE_URL);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', normalizeScopes(scopes));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  // Force Adobe IMS to show the Org / Profile picker (or fresh login) instead of silently reusing the AEM session.
  url.searchParams.set('prompt', prompt === 'login' ? 'login' : 'select_account');
  return url.toString();
}

export async function exchangeAuthCode({
  code,
  codeVerifier,
  clientId,
  clientSecret = '',
  redirectUri,
  fetchImpl = globalThis.fetch,
}) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });
  if (clientSecret) {
    body.set('client_secret', clientSecret);
  }

  const res = await fetchImpl(IMS_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    const msg = data?.error_description || data?.error || `IMS token exchange failed (HTTP ${res.status})`;
    const err = new Error(msg);
    err.code = data?.error || 'IMS_TOKEN_EXCHANGE_FAILED';
    err.statusCode = res.status;
    throw err;
  }

  const expiresInSec = Number(data.expires_in) || 86400;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + expiresInSec * 1000,
    tokenType: data.token_type || 'bearer',
  };
}

export async function refreshAccessToken({
  refreshToken,
  clientId,
  clientSecret = '',
  fetchImpl = globalThis.fetch,
}) {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: refreshToken,
  });
  if (clientSecret) {
    body.set('client_secret', clientSecret);
  }

  const res = await fetchImpl(IMS_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    const msg = data?.error_description || data?.error || `IMS token refresh failed (HTTP ${res.status})`;
    const err = new Error(msg);
    err.code = data?.error || 'IMS_TOKEN_REFRESH_FAILED';
    err.statusCode = res.status;
    throw err;
  }

  const expiresInSec = Number(data.expires_in) || 86400;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
}

export async function resolveImsProfileMeta(accessToken, fetchImpl = globalThis.fetch) {
  const clean = String(accessToken || '').trim().replace(/^Bearer\s+/i, '');
  const claims = decodeJwtClaims(clean);
  const orgId = claims.org || '';

  let orgName = '';
  let email = claims.email || '';
  let displayName = claims.name || '';

  try {
    const [orgsRes, profRes] = await Promise.all([
      fetchImpl(IMS_ORGS_URL, {
        headers: { Authorization: `Bearer ${clean}` },
      })
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => []),
      fetchImpl(IMS_PROFILE_URL, {
        headers: { Authorization: `Bearer ${clean}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    const orgList = Array.isArray(orgsRes) ? orgsRes : orgsRes?.organizations || [];
    const targetOrgLower = String(orgId).toLowerCase();
    for (const o of orgList) {
      const ident = o?.orgRef?.ident ? `${o.orgRef.ident}@${o.orgRef.authSrc || 'AdobeOrg'}` : o?.orgId || '';
      if (targetOrgLower && ident.toLowerCase() === targetOrgLower && o?.orgName) {
        orgName = o.orgName;
        break;
      }
    }
    if (!orgName && orgList.length === 1 && orgList[0]?.orgName) {
      orgName = orgList[0].orgName;
    }
    if (profRes?.email) email = profRes.email;
    if (profRes?.displayName) displayName = profRes.displayName;
  } catch {
    // non-fatal, fall back to JWT claims
  }

  const label = orgName
    ? `${orgName}${email ? ` (${email})` : ''}`
    : orgId
    ? `${orgId.replace('@AdobeOrg', '')}${email ? ` (${email})` : ''}`
    : displayName
    ? `${displayName} (Personal)`
    : email || 'Target IMS Org';

  const idSeed = orgId || email || label;
  const id = `bprof_${idSeed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32)}`;

  return { id, name: label, orgId, email };
}

export function isTokenNearExpiry(rawToken, expiresAt = 0) {
  const now = Date.now();
  if (Number(expiresAt) > 0 && now > Number(expiresAt) - 120_000) {
    return true;
  }
  const claims = decodeJwtClaims(rawToken);
  const created = Number(claims.created_at);
  const expiresIn = Number(claims.expires_in);
  if (created > 0 && expiresIn > 0) {
    return now > created + expiresIn - 120_000;
  }
  if (Number(claims.exp) > 0) {
    return now > Number(claims.exp) * 1000 - 120_000;
  }
  return false;
}

/**
 * Strip raw Bearer and refresh tokens before returning saved org profiles to the browser UI.
 */
export function sanitizeProfile(profile) {
  if (!profile || typeof profile !== 'object') return null;
  return {
    id: profile.id,
    name: profile.name,
    orgId: profile.orgId || '',
    email: profile.email || '',
    authMethod: profile.authMethod || (profile.refreshToken ? 'oauth' : 'manual'),
    hasRefreshToken: Boolean(profile.refreshToken),
    tokenExpired: Boolean(profile.tokenExpired),
    expiresAt: profile.expiresAt || null,
    updatedAt: profile.updatedAt || null,
  };
}

/**
 * Validate a saved profile's access token and silently refresh it using `refreshToken` when expired.
 */
export async function ensureValidProfileToken(
  profile,
  { oauthConfig, validateRemote = true, fetchImpl = globalThis.fetch } = {}
) {
  if (!profile?.token) {
    return { profile: { ...profile, tokenExpired: true }, refreshed: false };
  }

  let expired = Boolean(profile.tokenExpired) || isTokenNearExpiry(profile.token, profile.expiresAt);

  if (!expired && validateRemote) {
    try {
      const r = await fetchImpl(IMS_PROFILE_URL, {
        headers: { Authorization: `Bearer ${profile.token}` },
      });
      if (r.status === 401 || r.status === 403) {
        expired = true;
      }
    } catch {
      // keep local check result on transient network errors
    }
  }

  if (expired && profile.refreshToken && oauthConfig?.clientId) {
    try {
      const refreshedTokens = await refreshAccessToken({
        refreshToken: profile.refreshToken,
        clientId: oauthConfig.clientId,
        clientSecret: oauthConfig.clientSecret,
        fetchImpl,
      });
      return {
        profile: {
          ...profile,
          token: refreshedTokens.accessToken,
          refreshToken: refreshedTokens.refreshToken,
          expiresAt: refreshedTokens.expiresAt,
          tokenExpired: false,
          updatedAt: new Date().toISOString(),
        },
        refreshed: true,
      };
    } catch {
      return { profile: { ...profile, tokenExpired: true }, refreshed: false };
    }
  }

  return { profile: { ...profile, tokenExpired: expired }, refreshed: false };
}
