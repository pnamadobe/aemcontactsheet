// Internal demo GET / PUT / POST user preferences (`lastOutputFolder`, `lastLogo`, `savedBoardsProfiles`,
// `defaultBoardsProfileId`) plus Cross-IMS-Org OAuth 2.0 + PKCE popup login orchestration.
// Raw cross-org Bearer and refresh tokens are stored server-side only and never returned to the browser.
import { errorResponse, extractAuth, jsonResponse } from '../../../actions/lib/utils.js';
import { readFileObject, writeFileObject } from '../../../actions/lib/store.js';
import {
  buildAuthorizeUrl,
  ensureValidProfileToken,
  generatePkcePair,
  getOAuthConfig,
  resolveImsProfileMeta,
  sanitizeProfile,
} from '../lib/ims-oauth.js';

const DEFAULT_PREFS = {
  lastOutputFolder: { id: '', path: '/content/dam/contact-sheets' },
  lastLogo: null,
  savedBoardsProfiles: [],
  defaultBoardsProfileId: null,
};

function buildClientPrefs(prefs, oauthCfg) {
  return {
    ...prefs,
    savedBoardsProfiles: (prefs.savedBoardsProfiles || []).map(sanitizeProfile).filter(Boolean),
    oauthConfigured: oauthCfg.configured,
    oauthRedirectUri: oauthCfg.redirectUri || null,
  };
}

function upsertProfile(list = [], entry) {
  return [...list.filter((p) => p.id !== entry.id && p.name !== entry.name), entry];
}

export async function main(params = {}) {
  try {
    const fetchImpl = params.fetchImpl || globalThis.fetch;
    const auth = extractAuth(params);
    if (!auth.bearerToken) {
      return errorResponse(401, 'UNAUTHORIZED', 'Missing IMS Bearer token.');
    }

    const oauthCfg = getOAuthConfig(params);
    const fileKey = `prefs/${auth.imsOrg}/${auth.userHash}.json`;
    const raw = await readFileObject(fileKey, true);
    const current = raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : { ...DEFAULT_PREFS };
    const method = (params.__ow_method || params.method || 'GET').toUpperCase();

    if (method === 'GET') {
      // Poll / finalize a pending cross-org OAuth popup flow
      const authState = String(params.authState || '').trim();
      if (authState) {
        if (!/^[a-zA-Z0-9_-]{12,128}$/.test(authState)) {
          return errorResponse(400, 'INVALID_AUTH_STATE', 'Invalid authState parameter.');
        }
        const stateKey = `oauth-state/${authState}.json`;
        const rawState = await readFileObject(stateKey, true);
        if (!rawState) {
          return jsonResponse(200, { status: 'not_found' });
        }
        const pending = JSON.parse(rawState);
        if (pending.ownerUserHash !== auth.userHash || pending.ownerOrgId !== auth.imsOrg) {
          return errorResponse(403, 'FORBIDDEN', 'OAuth state belongs to a different user.');
        }
        if (pending.status === 'error') {
          return jsonResponse(200, {
            status: 'error',
            error: pending.error || 'Cross-org sign-in failed.',
          });
        }
        if (pending.status === 'complete' && pending.profile) {
          const nextProfiles = upsertProfile(current.savedBoardsProfiles, pending.profile);
          const updated = {
            ...current,
            savedBoardsProfiles: nextProfiles,
            defaultBoardsProfileId: pending.profile.id,
            updatedAt: new Date().toISOString(),
          };
          await writeFileObject(fileKey, JSON.stringify(updated, null, 2));
          // Mark consumed so state cannot be replayed
          await writeFileObject(
            stateKey,
            JSON.stringify({
              status: 'consumed',
              ownerUserHash: pending.ownerUserHash,
              ownerOrgId: pending.ownerOrgId,
              consumedAt: Date.now(),
            })
          );
          return jsonResponse(200, {
            status: 'complete',
            profile: sanitizeProfile(pending.profile),
            ...buildClientPrefs(updated, oauthCfg),
          });
        }
        if (pending.status === 'consumed') {
          return jsonResponse(200, {
            status: 'complete',
            ...buildClientPrefs(current, oauthCfg),
          });
        }
        return jsonResponse(200, { status: 'pending' });
      }

      // Normal GET /prefs — validate/refresh saved profiles server-side
      if (Array.isArray(current.savedBoardsProfiles) && current.savedBoardsProfiles.length > 0) {
        const validateRemote = !process.env.CONTACTSHEET_LOCAL_STORE;
        let anyRefreshed = false;
        const checked = await Promise.all(
          current.savedBoardsProfiles.map(async (p) => {
            const res = await ensureValidProfileToken(p, {
              oauthConfig: oauthCfg,
              validateRemote,
              fetchImpl,
            });
            if (res.refreshed) anyRefreshed = true;
            return res.profile;
          })
        );
        current.savedBoardsProfiles = checked;
        if (anyRefreshed) {
          await writeFileObject(
            fileKey,
            JSON.stringify({ ...current, updatedAt: new Date().toISOString() }, null, 2)
          );
        }
      }

      return jsonResponse(200, buildClientPrefs(current, oauthCfg));
    }

    if (method === 'PUT' || method === 'POST') {
      const action = String(params.action || '').trim();

      if (action === 'start_oauth') {
        if (!oauthCfg.configured) {
          return errorResponse(
            400,
            'OAUTH_NOT_CONFIGURED',
            'Cross-org OAuth popup is not configured yet. Set CROSS_ORG_IMS_CLIENT_ID (and register the ims-callback redirect URI in Adobe Developer Console).'
          );
        }
        const { state, codeVerifier, codeChallenge } = generatePkcePair();
        const prompt = params.prompt === 'login' ? 'login' : 'select_account';
        const authorizeUrl = buildAuthorizeUrl({
          clientId: oauthCfg.clientId,
          redirectUri: oauthCfg.redirectUri,
          scopes: oauthCfg.scopes,
          state,
          codeChallenge,
          prompt,
        });
        await writeFileObject(
          `oauth-state/${state}.json`,
          JSON.stringify({
            status: 'pending',
            state,
            codeVerifier,
            clientId: oauthCfg.clientId,
            redirectUri: oauthCfg.redirectUri,
            replaceProfileId: params.replaceProfileId ? String(params.replaceProfileId).trim() : null,
            ownerUserHash: auth.userHash,
            ownerOrgId: auth.imsOrg,
            createdAt: Date.now(),
          })
        );
        return jsonResponse(200, {
          state,
          authorizeUrl,
          redirectUri: oauthCfg.redirectUri,
        });
      }

      if (action === 'save_manual_profile') {
        const cleanToken = String(params.token || '').trim().replace(/^Bearer\s+/i, '');
        if (!cleanToken) {
          return errorResponse(400, 'MISSING_TOKEN', 'A Bearer token is required.');
        }
        const meta = await resolveImsProfileMeta(cleanToken, fetchImpl);
        const existingId = params.profileId ? String(params.profileId).trim() : '';
        const existing = existingId
          ? (current.savedBoardsProfiles || []).find((p) => p.id === existingId)
          : null;
        const entry = {
          id: existing?.id || meta.id,
          name: String(params.name || '').trim() || existing?.name || meta.name,
          orgId: meta.orgId,
          email: meta.email,
          token: cleanToken,
          refreshToken: null,
          expiresAt: null,
          authMethod: 'manual',
          tokenExpired: false,
          updatedAt: new Date().toISOString(),
        };
        const nextProfiles = upsertProfile(current.savedBoardsProfiles, entry);
        const updated = {
          ...current,
          savedBoardsProfiles: nextProfiles,
          defaultBoardsProfileId: entry.id,
          updatedAt: new Date().toISOString(),
        };
        await writeFileObject(fileKey, JSON.stringify(updated, null, 2));
        return jsonResponse(200, {
          profile: sanitizeProfile(entry),
          ...buildClientPrefs(updated, oauthCfg),
        });
      }

      if (action === 'remove_profile') {
        const targetId = String(params.profileId || '').trim();
        const nextProfiles = (current.savedBoardsProfiles || []).filter((p) => p.id !== targetId);
        const nextDefault =
          current.defaultBoardsProfileId === targetId
            ? nextProfiles[0]?.id || null
            : current.defaultBoardsProfileId;
        const updated = {
          ...current,
          savedBoardsProfiles: nextProfiles,
          defaultBoardsProfileId: nextDefault,
          updatedAt: new Date().toISOString(),
        };
        await writeFileObject(fileKey, JSON.stringify(updated, null, 2));
        return jsonResponse(200, buildClientPrefs(updated, oauthCfg));
      }

      if (action === 'set_default_profile') {
        const targetId = params.profileId ? String(params.profileId).trim() : null;
        const updated = {
          ...current,
          defaultBoardsProfileId: targetId,
          updatedAt: new Date().toISOString(),
        };
        await writeFileObject(fileKey, JSON.stringify(updated, null, 2));
        return jsonResponse(200, buildClientPrefs(updated, oauthCfg));
      }

      // Standard PUT /prefs update (preserving server-side tokens if caller passes sanitized profiles)
      let nextProfiles = current.savedBoardsProfiles;
      if (Array.isArray(params.savedBoardsProfiles)) {
        const existingById = new Map((current.savedBoardsProfiles || []).map((p) => [p.id, p]));
        nextProfiles = params.savedBoardsProfiles.map((incoming) => {
          const prev = existingById.get(incoming.id);
          if (incoming.token) return incoming;
          return prev ? { ...prev, ...incoming, token: prev.token, refreshToken: prev.refreshToken } : incoming;
        });
      }

      const updated = {
        ...current,
        ...(params.lastOutputFolder !== undefined ? { lastOutputFolder: params.lastOutputFolder } : {}),
        ...(params.lastLogo !== undefined ? { lastLogo: params.lastLogo } : {}),
        ...(params.savedBoardsProfiles !== undefined ? { savedBoardsProfiles: nextProfiles } : {}),
        ...(params.defaultBoardsProfileId !== undefined ? { defaultBoardsProfileId: params.defaultBoardsProfileId } : {}),
        updatedAt: new Date().toISOString(),
      };
      await writeFileObject(fileKey, JSON.stringify(updated, null, 2));
      return jsonResponse(200, buildClientPrefs(updated, oauthCfg));
    }

    return errorResponse(405, 'METHOD_NOT_ALLOWED', `Unsupported method ${method}`);
  } catch (err) {
    return errorResponse(500, 'PREFS_FAILED', err.message || 'Failed managing user preferences');
  }
}
