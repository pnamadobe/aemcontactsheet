# AEM Assets Contact Sheets — Extension Review & Improvement Roadmap

_Compiled Dec 22, 2026._

---

## 1. Strengths & Verified Foundations

- **Clean Adobe Exchange vs. Internal Demo Separation:**
  - `src/shared-ui/cloud-canvas-slot.js` acts as a zero-footprint no-op stub for the public Exchange build, while `scripts/with-demo-config.js` swaps in `internal/ui/cloud-canvas-slot.js` and `internal/app.config.demo.yaml` for internal demos.
  - `scripts/check-exchange.js` enforces zero leakage of internal endpoints, client IDs, or demo namespaces across `src/`, `actions/`, `packages/`, `dist/`, and `npm pack --dry-run`.
- **Multi-Tenant & Security Hygiene (Public Exchange Build):**
  - `actions/lib/utils.js` validates AEM hosts against a strict SSRF allowlist (`*.adobeaemcloud.com`, `*.adobecqms.net`, plus optional `ALLOWED_AEM_HOSTS`).
  - `userHash` is always derived server-side from JWT claims (`imsOrg` + `userId`), preventing caller impersonation.
  - `actions/status/index.js` verifies job and PDF chunk ownership before returning results.
  - Workspace credentials (`547DimSquid-*.json`, `aemcontactsheets-*.json`, `.env`) are `.gitignore`d and excluded from `package.json` `files`.
- **AEM Runtime & UX Resilience:**
  - Unified Assets View + Content Hub entry point (`src/shared-ui/unified-entry.js`) with Content Hub fast-init timeout guards.
  - Read-only AEM fallback, `<1s` byte-range PDF streaming, and `COOP`-aware sandboxed-iframe handling.
  - All 22 unit/integration tests (`npm run test:all`) pass.

---

## 2. Actionable Findings to Address

### Finding 1 — Cross–IMS Org Authentication UX (Priority 1 — Implemented)
- **Location:** `internal/actions/lib/ims-oauth.js`, `internal/actions/ims-callback/index.js`, `internal/actions/prefs/index.js`, `internal/actions/generate-worker/index.js`, `internal/ui/cloud-canvas-slot.js`
- **Issue:** Users previously had to open a separate Firefly Boards or Adobe Express tab, open DevTools Console, run `copy(window.adobeIMS.getAccessToken().token)`, and paste the raw Bearer token back into the extension. Tokens expired every 24h (or earlier on `aio auth login --force`) with no refresh mechanism.
- **Live IMS Probe Results (Dec 22, 2026):**
  - **COOP / Sandboxed Iframe Popup:** Verified `ims-na1.adobelogin.com/ims/authorize/v2` and `auth.services.adobe.com` do **not** enforce `Cross-Origin-Opener-Policy: same-origin` (only `cross-origin-opener-policy-report-only`), so `window.open(...)` works cleanly from AEM Assets View's sandboxed modal iframe.
  - **IMS Dynamic Client Registration (`POST https://ims-na1.adobelogin.com/ims/register`):** Tested live — returns `201 Created` for `http://localhost:8080/callback` (local MCP clients), but returns `400 invalid_redirect_uri` for remote `https://*.adobeioruntime.net` and `https://*.adobeio-static.net` callback URLs. Therefore, hosted App Builder popup login requires an **OAuth Web App / Single-Page App credential** in Adobe Developer Console (`CROSS_ORG_IMS_CLIENT_ID`, optional `CROSS_ORG_IMS_CLIENT_SECRET`) with `https://<namespace>.adobeioruntime.net/api/v1/web/contactsheet/ims-callback` registered as a Redirect URI.
  - **Scope Normalization (`/ims/fromSusi`):** Verified that spaces after commas in `CROSS_ORG_IMS_SCOPES` cause `/ims/fromSusi` to fail with a generic error; `normalizeScopes()` now strips whitespace around commas automatically.
  - **Enterprise Third-Party App Policy:** Verified live against Adobe Corp that enterprise IMS Orgs with **Admin Console → Block third-party applications** enabled reject OAuth `client_id`s owned by an external org (*"Your organization does not allow access to third party applications."*). For split-org customers (AEM in Org A, Creative Cloud in Org B), the customer admin must create the OAuth Web App credential **inside Org B (their Creative Cloud IMS Org)** or explicitly allowlist the `client_id` in Org B's Admin Console. When Org A already has Creative Cloud, **Current AEM Org + Auto-share link** works with zero extra login.
- **Implemented Fix:**
  - Added OAuth 2.0 + PKCE (`S256`) popup flow with `prompt=select_account` (plus a **Switch Account** `prompt=login` button) via `POST /prefs` (`action: 'start_oauth'`) + public callback `internal/actions/ims-callback/index.js` + `postMessage` & `GET /prefs?authState=<state>` polling.
  - Added `offline_access` (`refresh_token`) silent token refresh in `prefs` and `generate-worker`.
  - Kept manual token paste collapsed under *"Advanced: Paste token manually"*.

### Finding 2 — Browser Storage of Raw Cross-Org Bearer Tokens (Priority 1 — Implemented)
- **Location:** `internal/ui/cloud-canvas-slot.js`, `internal/actions/prefs/index.js`, `internal/actions/generate-worker/index.js`
- **Implemented Fix:**
  - Removed `localStorage` persistence of raw cross-org tokens (`cs_saved_boards_profiles` is actively cleared on mount).
  - `prefs` strips `token` and `refreshToken` via `sanitizeProfile()` before returning profiles to the browser.
  - `generate` / `generate-worker` resolves `boardsProfileId` server-side from `prefs/{orgId}/{userHash}.json`.

### Finding 3 — Dead `clusterProfiles` IMS Network Calls on Every Modal Open (Priority 2 — Implemented)
- **Location:** `internal/ui/cloud-canvas-slot.js`
- **Implemented Fix:** Removed the unused `clusterProfiles` state and redundant `ims/organizations/v6` + `ims/account_cluster/v2` fetches on modal open.

### Finding 4 — `ContactSheetDialog.js` Monolith Refactor (Priority 3 — Implemented)
- **Location:** `src/shared-ui/components/ContactSheetDialog.js` (reduced from 2,891 lines → 1,757 lines)
- **Implemented Fix:** Extracted cohesive modules with zero behavior changes:
  - `src/shared-ui/styles/contactSheetStyles.js` (`SPECTRUM_CSS`)
  - `src/shared-ui/hooks/usePreviewThumbnails.js` (Delivery DM + Author batch thumbnail resolution)
  - `src/shared-ui/hooks/usePdfDownload.js` (inline base64, State chunks, parallel 480 KB byte-range slices)
  - `src/shared-ui/components/DialogStateViews.js` (`ResolvingView`, `ErrorView`, `GeneratingView`, `DoneView`)
  - `src/shared-ui/components/WatermarkSection.js` (Watermark overlay & standalone preset controls)

### Finding 5 — `scripts/with-demo-config.js` Post-Deploy Sequence Patch Fragility (Priority 4 — Implemented)
- **Location:** `scripts/with-demo-config.js`
- **Implemented Fix:** Replaced the hardcoded action list with `extractSecuredWebActions(demoYaml)` which auto-discovers every `web: 'yes'` + `require-adobe-auth: true` action from `internal/app.config.demo.yaml` (automatically excluding public actions like `ims-callback` and non-web workers) and documented why the sequence patch exists.

---

## 3. Verification Summary (Dec 22, 2026)

- **Unit & Integration Tests (`npm run test:all`):** 23/23 passing (including Cross–IMS Org OAuth 2.0 + PKCE, ownership enforcement, server-side token sanitization, and silent `refresh_token` renewal).
- **Adobe Exchange Readiness (`npm run build:exchange`):** Passed (`scripts/check-exchange.js` scanned 77 files; zero internal files in `npm pack` / `dist/app.zip`).
- **Live Browser E2E Verification (`547DimSquid` Production in AEM Assets View):**
  - Verified refactored `ContactSheetDialog` (`contactSheetStyles.js`, `usePreviewThumbnails.js`, `usePdfDownload.js`, `DialogStateViews.js`, `WatermarkSection.js`) with zero JS runtime errors on both 49-asset and 7-asset selections.
  - Verified `WatermarkSection` live preview rendering (`CONFIDENTIAL` 45° overlay) and Target IMS Org dropdown persistence (`Current AEM Org + Auto-share link`).
  - Verified **Send to Firefly Boards** uniform high-resolution PNG fallback across all 7 `in-your-jeans-var-01..07.png` assets.
  - Verified **Save PDF to AEM** (`1 page · 7 assets · 960 KB`) and instant `blob:` **Download PDF** resolution via `usePdfDownload`.
