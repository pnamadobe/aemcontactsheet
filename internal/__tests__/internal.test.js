import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { exportContactSheetToFireflyBoard } from '../actions/lib/firefly-boards.js';
import {
  buildContactSheetHzJson,
  exportContactSheetToAdobeExpress,
  parseSenseiStatusResponse,
} from '../actions/lib/adobe-express.js';
import { main as prefsMain } from '../actions/prefs/index.js';
import { main as imsCallbackMain } from '../actions/ims-callback/index.js';
import { buildSheetModel, createDefaultConfig, paginate } from '../../packages/core/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(__dirname, '../../test/fixtures');
const collegeRaw = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'college-branded-raw.json'), 'utf8'));

process.env.CONTACTSHEET_LOCAL_STORE = '1';

test('exportContactSheetToFireflyBoard creates a board and places header, group banners, and asset cards', async () => {
  const rawWithThumbs = collegeRaw.slice(0, 5).map((item, idx) => ({
    ...item,
    thumbnailUrl: `https://author-p59602-e520244.adobeaemcloud.com/aem-blob-sig-${idx}.png`,
  }));
  const model = buildSheetModel({
    rawAssets: rawWithThumbs,
    sourceLabel: 'Collection: College Branded',
    resolvedBy: 'pnam@adobe.com',
  });
  const config = createDefaultConfig({
    header: { title: 'Hertz Fall Shoot Board', department: 'Brand Creative' },
    fields: [
      { key: 'common:title', label: 'Title', maxLines: 1, showLabel: false },
      { key: 'product:team', label: 'Team', maxLines: 1, showLabel: true },
    ],
    sort: {
      groupBy: { field: 'product:appareltype', dir: 'asc' },
      keys: [{ field: 'repo:name', dir: 'asc' }],
    },
    layout: { columns: 3 },
  });

  const composeCalls = [];
  const fakeBoardsFetch = async (urlStr, opts = {}) => {
    if (urlStr.endsWith('/mcp')) {
      return new Response(
        'data: ' +
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    boardId: 'urn:aaid:sc:US:test-board-999',
                    boardUrl: 'https://firefly.adobe.com/boards/id/urn:aaid:sc:US:test-board-999',
                  }),
                },
              ],
              isError: false,
            },
          }) +
          '\n\n',
        { status: 200 }
      );
    }
    if (urlStr.endsWith('/compose')) {
      const body = JSON.parse(opts.body);
      composeCalls.push(body);
      return new Response(
        JSON.stringify({
          boardId: body.boardId,
          operationResults: body.operations.map((op) => ({
            type: op.type,
            ref: op.ref,
            status: 'success',
            createdEntityIds: ['ent-1'],
          })),
          refs: {},
        }),
        { status: 200 }
      );
    }
    return new Response('Not found', { status: 404 });
  };

  const res = await exportContactSheetToFireflyBoard({
    model,
    config,
    bearerToken: 'mock-ims-token',
    fetchImpl: fakeBoardsFetch,
  });

  assert.equal(res.boardId, 'urn:aaid:sc:US:test-board-999');
  assert.equal(res.boardUrl, 'https://firefly.adobe.com/boards/id/urn:aaid:sc:US:test-board-999');
  assert.equal(res.placedCards, 5);
  assert.ok(composeCalls.length >= 1);

  const allOps = composeCalls.flatMap((c) => c.operations);
  const headerOp = allOps.find((op) => op.ref === 'sheet_header');
  assert.ok(headerOp);
  assert.match(headerOp.name, /Hertz Fall Shoot Board/);

  const cardOps = allOps.filter((op) => op.type === 'createArtboard' && op.ref?.startsWith('card_'));
  assert.equal(cardOps.length, 5);
  assert.match(cardOps[0].name, /#001/);

  // Secondary metadata fields are placed as separate text-line artboards (`meta_1_1`, etc.) below each image
  const metaOps = allOps.filter((op) => op.type === 'createArtboard' && op.ref?.startsWith('meta_'));
  assert.ok(metaOps.length >= 4);
  assert.match(metaOps[0].name, /Team:/);
  assert.equal(metaOps[0].height, 0.01);
});

test('exportContactSheetToFireflyBoard uses full-res downloadUrl and expands grid rows for 10+ metadata fields', async () => {
  const rawWithHighRes = collegeRaw.slice(0, 4).map((item, idx) => ({
    ...item,
    thumbnailUrl: `https://author-p59602-e520244.adobeaemcloud.com/thumb-319-${idx}.png`,
    downloadUrl: `https://author-p59602-e520244.adobeaemcloud.com/original-highres-${idx}.png`,
  }));
  const model = buildSheetModel({
    rawAssets: rawWithHighRes,
    sourceLabel: 'Collection: College Branded',
  });
  const tenFields = [
    { key: 'common:title', label: 'Title', maxLines: 1, showLabel: false },
    { key: 'repo:name', label: 'Filename', maxLines: 1, showLabel: true },
    { key: 'common:dimensions', label: 'Dimensions', maxLines: 1, showLabel: true },
    { key: 'repo:size', label: 'File Size', maxLines: 1, showLabel: true },
    { key: 'dc:format', label: 'Format', maxLines: 1, showLabel: true },
    { key: 'common:orientation', label: 'Orientation', maxLines: 1, showLabel: true },
    { key: 'product:brand', label: 'Brand', maxLines: 1, showLabel: true },
    { key: 'product:team', label: 'Team', maxLines: 1, showLabel: true },
    { key: 'product:appareltype', label: 'Apparel Type', maxLines: 1, showLabel: true },
    { key: 'dc:description', label: 'Description', maxLines: 1, showLabel: true },
  ];
  const config = createDefaultConfig({
    fields: tenFields,
    layout: { columns: 2 },
  });

  const composeCalls = [];
  const fakeBoardsFetch = async (urlStr, opts = {}) => {
    if (urlStr.endsWith('/mcp')) {
      return new Response(
        'data: ' +
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{ type: 'text', text: JSON.stringify({ boardId: 'urn:aaid:sc:US:board-10fields' }) }],
              isError: false,
            },
          }) +
          '\n\n',
        { status: 200 }
      );
    }
    if (urlStr.endsWith('/compose')) {
      const body = JSON.parse(opts.body);
      composeCalls.push(body);
      return new Response(
        JSON.stringify({
          boardId: body.boardId,
          operationResults: body.operations.map((op) => ({
            type: op.type,
            ref: op.ref,
            status: 'success',
          })),
        }),
        { status: 200 }
      );
    }
    return new Response('Not found', { status: 404 });
  };

  await exportContactSheetToFireflyBoard({
    model,
    config,
    bearerToken: 'mock-ims-token',
    fetchImpl: fakeBoardsFetch,
  });

  // Verify no batch ever exceeds the 20-operation `/compose` limit
  for (const call of composeCalls) {
    assert.ok(call.operations.length <= 20, `Batch size ${call.operations.length} exceeded 20`);
  }

  const allOps = composeCalls.flatMap((c) => c.operations);
  // Verify full-res downloadUrl is used instead of 319px thumbnailUrl
  const addMediaOps = allOps.filter((op) => op.type === 'addItemsToArtboard');
  assert.equal(addMediaOps.length, 4);
  assert.match(addMediaOps[0].items[0].urls[0], /original-highres-0\.png/);

  // Verify row 2 (`card_3`) is positioned well below the last metadata line of row 1 (`meta_1_*`)
  const card3 = allOps.find((op) => op.ref === 'card_3');
  const card1MetaOps = allOps.filter((op) => op.ref?.startsWith('meta_1_'));
  assert.ok(card1MetaOps.length >= 8);
  const lastMetaY = Math.max(...card1MetaOps.map((op) => op.placement.rect.y));
  assert.ok(
    card3.placement.rect.y > lastMetaY + 100,
    `Expected row 2 card (${card3.placement.rect.y}) to be well below row 1's last metadata line (${lastMetaY})`
  );
});

test('exportContactSheetToAdobeExpress builds multi-page HzJSON v1 and creates an Adobe Express document via Sensei', async () => {
  const rawWithSigned = collegeRaw.slice(0, 6).map((item, idx) => ({
    ...item,
    thumbnailUrl: `https://author-p59602-e520244.adobeaemcloud.com/aem-blob-${idx}.jpg?sig=abc`,
    downloadUrl: `https://author-p59602-e520244.adobeaemcloud.com/aem-blob-orig-${idx}.jpg?sig=abc`,
  }));
  const model = buildSheetModel({
    rawAssets: rawWithSigned,
    sourceLabel: 'Collection: College Branded',
  });
  const config = createDefaultConfig({
    header: { title: 'Express Lookbook Test', preparedBy: 'Peter Nam' },
    layout: { columns: 2, theme: 'dark', statusBadges: true },
    watermark: { enabled: true, text: 'CONFIDENTIAL', angle: 45, position: 'center', opacity: 35, coverage: 60 },
  });
  const paginated = paginate(model, config);

  const assetUrlMap = new Map(
    model.assets.map((a, idx) => [
      a.id,
      {
        url: `https://author-p59602-e520244.adobeaemcloud.com/aem-blob-orig-${idx}.jpg?sig=abc`,
        mimeType: 'image/jpeg',
        width: 1600,
        height: 800,
      },
    ])
  );
  const hzJson = buildContactSheetHzJson({ paginated, model, assetUrlMap });
  assert.equal(hzJson.metadata.version, 1);
  assert.equal(hzJson.metadata.documentName, 'Express Lookbook Test');
  assert.equal(hzJson.resources.length, 6);
  assert.ok(hzJson.artwork.children.length >= 1);
  assert.equal(hzJson.artwork.children[0].sceneNodeType, 'artboard');

  // Verify bitmap nodes preserve native 2:1 aspect ratio (`width / height === 2`) instead of stretching to 4:3 frame
  const bitmapNodes = hzJson.artwork.children[0].children.filter((n) => n.fill?.fillType === 'bitmap');
  assert.ok(bitmapNodes.length >= 1);
  const firstBmp = bitmapNodes[0].rectangleGeometry;
  assert.ok(
    Math.abs(firstBmp.width / firstBmp.height - 2) < 0.05,
    `Expected 2:1 aspect ratio on bitmap node, got ${firstBmp.width}x${firstBmp.height}`
  );

  // Verify multipart/mixed Sensei status response parser
  const sampleMultipart = [
    '--Boundary_123',
    'Content-Type: application/json',
    'Content-Disposition: form-data; name="contentAnalyzerResponse"',
    '',
    JSON.stringify({
      statuses: [
        {
          'sensei:engine': 'Feature:autocrop:Service-f3c41ebbaca44b0384e506185c1cf583',
          invocations: [
            {
              'sensei:outputs': { results: { 'dc:format': 'application/json', 'sensei:multipart_field_name': 'results' } },
              message: null,
              status: '200',
            },
          ],
        },
      ],
      request_id: 'req-express-1',
    }),
    '--Boundary_123',
    'Content-Type: application/json',
    'Content-Disposition: form-data; name="results"',
    '',
    JSON.stringify({ documentId: 'urn:aaid:sc:US:express-doc-777' }),
    '--Boundary_123--',
  ].join('\r\n');

  const parsedStatus = parseSenseiStatusResponse(sampleMultipart);
  assert.equal(parsedStatus.done, true);
  assert.equal(parsedStatus.documentId, 'urn:aaid:sc:US:express-doc-777');

  const fakeExpressFetch = async (urlStr) => {
    if (String(urlStr).includes('/services/v2/predict')) {
      return new Response('', {
        status: 202,
        headers: { location: 'https://senseicore-ue1.adobe.io/services/v2/status/req-express-1' },
      });
    }
    if (String(urlStr).includes('/services/v2/status/req-express-1')) {
      return new Response(sampleMultipart, {
        status: 200,
        headers: { 'content-type': 'multipart/mixed; boundary=Boundary_123' },
      });
    }
    if (String(urlStr).includes('invitations.adobe.io')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  };

  const expressRes = await exportContactSheetToAdobeExpress({
    jobId: 'test_express_1',
    paginated,
    model,
    bearerToken: 'mock-express-token',
    shareWithEmails: ['pnam@adobe.com'],
    fetchImpl: fakeExpressFetch,
  });

  assert.equal(expressRes.documentId, 'urn:aaid:sc:US:express-doc-777');
  assert.equal(expressRes.expressUrl, 'https://new.express.adobe.com/id/urn:aaid:sc:US:express-doc-777');
  assert.equal(expressRes.expressMode, 'direct');
  assert.equal(expressRes.sharedLinkEnabled, true);
  assert.equal(expressRes.placedAssets, 6);
});

function makeFakePngBuffer(width, height, totalBytes) {
  const buf = Buffer.alloc(Math.max(32, totalBytes), 0x41);
  // PNG signature + IHDR width/height at offsets 16 and 20
  buf[0] = 0x89;
  buf[1] = 0x50;
  buf[2] = 0x4e;
  buf[3] = 0x47;
  buf[4] = 0x0d;
  buf[5] = 0x0a;
  buf[6] = 0x1a;
  buf[7] = 0x0a;
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

test('exportContactSheetToFireflyBoard splits rawBlob batches by byte size and recovers from HTTP 413', async () => {
  // 5 non-direct-format assets (PSD) with no downloadUrl -> all go through rawBlob path
  const rawPsds = collegeRaw.slice(0, 5).map((item, idx) => ({
    ...item,
    'dc:format': 'image/vnd.adobe.photoshop',
    'repo:name': `hero-${idx}.psd`,
    thumbnailUrl: `https://author-p59602-e520244.adobeaemcloud.com/thumb-${idx}.png?sig=abc`,
    downloadUrl: null,
  }));
  const model = buildSheetModel({ rawAssets: rawPsds, sourceLabel: 'PSD Folder' });
  const config = createDefaultConfig({
    header: { title: 'Large RawBlob Test' },
    fields: [{ key: 'common:title', label: 'Title', maxLines: 1, showLabel: false }],
    layout: { columns: 3 },
  });

  // Each rawBlob is ~350 KB raw (~470 KB base64) so 5 cards would be ~2.35 MB if packed into 1 batch
  const bigPng = makeFakePngBuffer(1200, 900, 350 * 1024);
  const smallPng = makeFakePngBuffer(600, 450, 40 * 1024);
  const fakeAem = {
    fetchAssetThumbnailBuffer: async (_asset, { targetPx }) => ({
      buffer: targetPx <= 600 ? smallPng : bigPng,
      ext: 'png',
      mime: 'image/png',
    }),
  };

  const composeBodySizes = [];
  let sawFirstMultiMediaBatch = false;
  const fakeBoardsFetch = async (urlStr, opts = {}) => {
    if (urlStr.endsWith('/mcp')) {
      return new Response(
        'data: ' +
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{ type: 'text', text: JSON.stringify({ boardId: 'urn:aaid:sc:US:board-413' }) }],
              isError: false,
            },
          }) +
          '\n\n',
        { status: 200 }
      );
    }
    if (urlStr.endsWith('/compose')) {
      const bodyStr = String(opts.body || '');
      const bodyBytes = Buffer.byteLength(bodyStr, 'utf8');
      composeBodySizes.push(bodyBytes);
      const body = JSON.parse(bodyStr);

      // Simulate an even stricter server returning 413 on the first batch with addItemsToArtboard
      const hasAddMedia = body.operations.some((op) => op.type === 'addItemsToArtboard');
      if (hasAddMedia && !sawFirstMultiMediaBatch) {
        sawFirstMultiMediaBatch = true;
        return new Response(
          JSON.stringify({ errorCode: 'Http', message: 'request entity too large', isExpected: false }),
          { status: 413 }
        );
      }

      return new Response(
        JSON.stringify({
          boardId: body.boardId,
          operationResults: body.operations.map((op, i) => ({
            type: op.type,
            ref: op.ref,
            status: 'success',
            createdEntityIds: [`ent-${op.ref || i}`],
          })),
          refs: {},
        }),
        { status: 200 }
      );
    }
    return new Response('Not found', { status: 404 });
  };

  const res = await exportContactSheetToFireflyBoard({
    model,
    config,
    aem: fakeAem,
    bearerToken: 'mock-ims-token',
    fetchImpl: fakeBoardsFetch,
  });

  assert.equal(res.placedCards, 5);
  assert.ok(sawFirstMultiMediaBatch, 'Expected simulated 413 to be triggered and recovered');
  // Every `/compose` request must stay under 1 MB (never packing all 5 x 470 KB rawBlobs together)
  for (const sz of composeBodySizes) {
    assert.ok(sz < 1_000_000, `Expected /compose body < 1 MB, got ${sz} bytes`);
  }
  assert.ok(composeBodySizes.length >= 5, `Expected multiple byte-budgeted batches, got ${composeBodySizes.length}`);
});

test('exportContactSheetToAdobeExpress keeps document.json strictly below Sensei 10 MiB limit', async () => {
  // 12 assets whose initial thumbnails are ~900 KB raw (~1.2 MB base64 each -> ~14.4 MB total if unbudgeted)
  const rawLarge = collegeRaw.slice(0, 12).map((item, idx) => ({
    ...item,
    id: `urn:aaid:aem:large-${idx}`,
    'repo:name': `banner-${idx}.png`,
    'dc:format': 'image/png',
    thumbnailUrl: `https://author-p59602-e520244.adobeaemcloud.com/thumb-large-${idx}.png?sig=xyz`,
    downloadUrl: `https://author-p59602-e520244.adobeaemcloud.com/orig-large-${idx}.png?sig=xyz`,
  }));
  const model = buildSheetModel({ rawAssets: rawLarge, sourceLabel: 'Large PNGs' });
  const config = createDefaultConfig({
    header: { title: 'Large Express Deck' },
    layout: { columns: 3 },
  });
  const paginated = paginate(model, config);

  const hugePng = makeFakePngBuffer(900, 600, 900 * 1024);
  const fakeAem = {
    fetchAssetThumbnailBuffer: async () => ({
      buffer: hugePng,
      ext: 'png',
      mime: 'image/png',
    }),
  };

  let uploadedDocBytes = 0;
  const fakeExpressFetch = async (urlStr, opts = {}) => {
    if (urlStr.includes('/services/v2/predict')) {
      const docBlob = opts.body.get('document');
      const docText = await docBlob.text();
      uploadedDocBytes = Buffer.byteLength(docText, 'utf8');
      if (uploadedDocBytes > 10_485_760) {
        return new Response(
          JSON.stringify({
            title: 'Input file size exceeds permitted size: 10485760 bytes',
            status: 400,
            report: '{"error_code":"REQUEST_TOO_LARGE"}',
          }),
          { status: 400 }
        );
      }
      return new Response('', {
        status: 202,
        headers: { location: 'https://sensei.adobe.io/services/v2/status/req-large-1' },
      });
    }
    if (urlStr.includes('/services/v2/status/req-large-1')) {
      return new Response(
        JSON.stringify({
          status: 'SUCCEEDED',
          results: { documentId: 'urn:aaid:sc:US:express-large-ok' },
        }),
        { status: 200 }
      );
    }
    if (urlStr.includes('invitations.adobe.io/api/v4/share')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  };

  const res = await exportContactSheetToAdobeExpress({
    jobId: 'test_express_large',
    paginated,
    model,
    aem: fakeAem,
    bearerToken: 'mock-express-token',
    fetchImpl: fakeExpressFetch,
  });

  assert.equal(res.documentId, 'urn:aaid:sc:US:express-large-ok');
  assert.ok(uploadedDocBytes > 0);
  assert.ok(
    uploadedDocBytes <= 9_200_000,
    `Expected Sensei document.json <= 9.2 MB, got ${uploadedDocBytes} bytes`
  );
});

test('Cross-IMS-Org OAuth 2.0 + PKCE popup flow stores tokens server-side, enforces ownership, and silently refreshes', async () => {
  process.env.CONTACTSHEET_LOCAL_STORE = '1';

  function makeFakeJwt(claims) {
    const hdr = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${hdr}.${body}.sig`;
  }

  const callerToken = makeFakeJwt({
    org: 'CALLER_ORG@AdobeOrg',
    user_id: 'caller-user-1',
    email: 'caller@adobe.com',
  });
  const otherCallerToken = makeFakeJwt({
    org: 'CALLER_ORG@AdobeOrg',
    user_id: 'attacker-user-2',
    email: 'other@adobe.com',
  });
  const targetAccessToken = makeFakeJwt({
    org: 'TARGET_CREATIVE_ORG@AdobeOrg',
    user_id: 'target-user-9',
    email: 'target@creative.com',
    created_at: Date.now() - 10_000,
    expires_in: 86_400_000,
  });
  const refreshedAccessToken = makeFakeJwt({
    org: 'TARGET_CREATIVE_ORG@AdobeOrg',
    user_id: 'target-user-9',
    email: 'target@creative.com',
    created_at: Date.now(),
    expires_in: 86_400_000,
  });

  const oauthEnv = {
    CROSS_ORG_IMS_CLIENT_ID: 'test-cross-org-client',
    CROSS_ORG_IMS_CLIENT_SECRET: 'test-cross-org-secret',
    CROSS_ORG_IMS_REDIRECT_URI: 'https://767251-547dimsquid.adobeioruntime.net/api/v1/web/contactsheet/ims-callback',
  };

  let tokenExchangeBody = '';
  let refreshCalled = false;
  const fakeOAuthFetch = async (url, init = {}) => {
    const urlStr = String(url);
    if (urlStr.includes('/ims/token/v3')) {
      const bodyStr = String(init.body || '');
      if (bodyStr.includes('grant_type=authorization_code')) {
        tokenExchangeBody = bodyStr;
        return new Response(
          JSON.stringify({
            access_token: targetAccessToken,
            refresh_token: 'rt-secret-123',
            expires_in: 86400,
            token_type: 'bearer',
          }),
          { status: 200 }
        );
      }
      if (bodyStr.includes('grant_type=refresh_token')) {
        refreshCalled = true;
        return new Response(
          JSON.stringify({
            access_token: refreshedAccessToken,
            refresh_token: 'rt-secret-456',
            expires_in: 86400,
            token_type: 'bearer',
          }),
          { status: 200 }
        );
      }
    }
    if (urlStr.includes('/ims/organizations/v6')) {
      return new Response(
        JSON.stringify([
          { orgRef: { ident: 'TARGET_CREATIVE_ORG', authSrc: 'AdobeOrg' }, orgName: 'Creative Studio Org' },
        ]),
        { status: 200 }
      );
    }
    if (urlStr.includes('/ims/profile/v1')) {
      return new Response(
        JSON.stringify({ email: 'target@creative.com', displayName: 'Target User' }),
        { status: 200 }
      );
    }
    return new Response('Not found', { status: 404 });
  };

  // 1. Start OAuth popup flow
  const startRes = await prefsMain({
    __ow_method: 'POST',
    __ow_headers: { authorization: `Bearer ${callerToken}` },
    action: 'start_oauth',
    prompt: 'select_account',
    ...oauthEnv,
  });
  assert.equal(startRes.statusCode, 200);
  assert.ok(startRes.body.state);
  const authUrl = new URL(startRes.body.authorizeUrl);
  assert.equal(authUrl.searchParams.get('client_id'), 'test-cross-org-client');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authUrl.searchParams.get('prompt'), 'select_account');
  assert.equal(authUrl.searchParams.get('state'), startRes.body.state);

  // 2. Callback exchanges authorization code + PKCE verifier and returns self-closing HTML
  const cbRes = await imsCallbackMain({
    state: startRes.body.state,
    code: 'auth-code-xyz',
    ...oauthEnv,
    fetchImpl: fakeOAuthFetch,
  });
  assert.equal(cbRes.statusCode, 200);
  assert.ok(cbRes.body.includes('cs-ims-auth-complete'));
  assert.ok(cbRes.body.includes('Creative Studio Org'));
  assert.ok(tokenExchangeBody.includes('code_verifier='));
  assert.ok(tokenExchangeBody.includes('code=auth-code-xyz'));

  // 3. Another user cannot claim this OAuth state
  const hijackRes = await prefsMain({
    __ow_method: 'GET',
    __ow_headers: { authorization: `Bearer ${otherCallerToken}` },
    authState: startRes.body.state,
    ...oauthEnv,
  });
  assert.equal(hijackRes.statusCode, 403);

  // 4. Original caller polls GET /prefs?authState=... and receives sanitized profile (no raw tokens!)
  const pollRes = await prefsMain({
    __ow_method: 'GET',
    __ow_headers: { authorization: `Bearer ${callerToken}` },
    authState: startRes.body.state,
    ...oauthEnv,
  });
  assert.equal(pollRes.statusCode, 200);
  assert.equal(pollRes.body.status, 'complete');
  assert.equal(pollRes.body.profile.name, 'Creative Studio Org (target@creative.com)');
  assert.equal(pollRes.body.profile.hasRefreshToken, true);
  assert.equal(pollRes.body.profile.token, undefined);
  assert.equal(pollRes.body.profile.refreshToken, undefined);
  assert.equal(pollRes.body.oauthConfigured, true);

  // 5. Simulate expired access token and verify silent refresh on GET /prefs
  const expiredToken = makeFakeJwt({
    org: 'TARGET_CREATIVE_ORG@AdobeOrg',
    created_at: Date.now() - 100_000_000,
    expires_in: 1000,
  });
  await prefsMain({
    __ow_method: 'PUT',
    __ow_headers: { authorization: `Bearer ${callerToken}` },
    savedBoardsProfiles: [
      {
        id: pollRes.body.profile.id,
        name: pollRes.body.profile.name,
        orgId: 'TARGET_CREATIVE_ORG@AdobeOrg',
        email: 'target@creative.com',
        token: expiredToken,
        refreshToken: 'rt-secret-123',
        expiresAt: Date.now() - 1000,
        authMethod: 'oauth',
        tokenExpired: true,
      },
    ],
    ...oauthEnv,
  });

  const refreshedPrefsRes = await prefsMain({
    __ow_method: 'GET',
    __ow_headers: { authorization: `Bearer ${callerToken}` },
    ...oauthEnv,
    fetchImpl: fakeOAuthFetch,
  });
  assert.equal(refreshedPrefsRes.statusCode, 200);
  assert.equal(refreshCalled, true);
  const refreshedProf = refreshedPrefsRes.body.savedBoardsProfiles.find(
    (p) => p.id === pollRes.body.profile.id
  );
  assert.equal(refreshedProf.tokenExpired, false);
  assert.equal(refreshedProf.token, undefined);
  assert.equal(refreshedProf.refreshToken, undefined);
});
