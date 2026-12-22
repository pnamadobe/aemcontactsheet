// Resolves an instant verified PDF download URL from inlinePdfBase64, State chunks,
// parallel 480 KB byte-range slices via `/status`, or AEM pre-signed / direct original URLs.
import { useEffect, useState } from 'react';

function b64ToUint8Array(b64) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

export function usePdfDownload({ phase, generateJob, authCtx, model, cloudCanvas, callAction }) {
  const [readyDownloadUrl, setReadyDownloadUrl] = useState(null);
  const [checkingDownload, setCheckingDownload] = useState(false);

  useEffect(() => {
    if (phase !== 'done') {
      setReadyDownloadUrl(null);
      setCheckingDownload(false);
      return;
    }
    const r = generateJob?.result || {};
    if (cloudCanvas.isCloudCanvasDirectResult(r)) {
      setCheckingDownload(false);
      return;
    }

    let cancelled = false;
    let createdBlobUrl = null;

    // 1. Instant 0.0-second download when `inlinePdfBase64` is returned directly from `/generate`
    if (generateJob?.inlinePdfBase64) {
      try {
        const bytes = b64ToUint8Array(generateJob.inlinePdfBase64);
        const blob = new Blob([bytes], { type: 'application/pdf' });
        createdBlobUrl = URL.createObjectURL(blob);
        setReadyDownloadUrl(createdBlobUrl);
        setCheckingDownload(false);
        return () => {
          if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
        };
      } catch {
        // fall through
      }
    }

    if (r.downloadUrl && (r.downloadUrl.startsWith('https://') || r.downloadUrl.startsWith('data:application/pdf'))) {
      setReadyDownloadUrl(r.downloadUrl);
      setCheckingDownload(false);
      return;
    }
    if (!r.aemAssetId && !r.pdfChunkCount) {
      setCheckingDownload(false);
      return;
    }

    setCheckingDownload(true);
    (async () => {
      // If AEM upload was skipped (read-only user with `!r.aemAssetId`) and 42 KB State chunks exist, reassemble them in batches of 8
      const pdfJobId = r.jobId || generateJob?.jobId || generateJob?.id;
      if (!r.aemAssetId && r.pdfChunkCount > 0 && pdfJobId) {
        try {
          const allParts = [];
          for (let cStart = 0; cStart < r.pdfChunkCount && !cancelled; cStart += 8) {
            const batchLen = Math.min(8, r.pdfChunkCount - cStart);
            const batchRes = await Promise.all(
              Array.from({ length: batchLen }, (_, offset) =>
                callAction('status', {
                  method: 'GET',
                  query: { pdfJobId, chunk: cStart + offset },
                })
              )
            );
            for (const item of batchRes) {
              if (item?.chunkBase64) allParts.push(b64ToUint8Array(item.chunkBase64));
            }
          }
          if (!cancelled && allParts.length === r.pdfChunkCount) {
            const blob = new Blob(allParts, { type: 'application/pdf' });
            createdBlobUrl = URL.createObjectURL(blob);
            setReadyDownloadUrl(createdBlobUrl);
            setCheckingDownload(false);
            return;
          }
        } catch {
          // fall through
        }
      }

      const aemBase = (authCtx?.aemHost || model?.aemHost || '').replace(/\/+$/, '');
      const fileName = r.fileName || 'contact-sheet.pdf';

      for (let attempt = 0; attempt < 60 && !cancelled; attempt++) {
        // 2. Server-side range/slice download from `/adobe/assets/{id}/original/as/{fileName}` via `/status`
        if (r.aemAssetId) {
          try {
            const sliceSize = 480_000;
            const totalBytes = Number(r.bytes) || 0;
            const numSlices = totalBytes > 0 ? Math.ceil(totalBytes / sliceSize) : 1;
            const sliceResponses = await Promise.all(
              Array.from({ length: numSlices }, (_, idx) =>
                callAction('status', {
                  method: 'GET',
                  query: {
                    downloadAssetId: r.aemAssetId,
                    fileName,
                    aemHost: aemBase,
                    sliceIndex: idx,
                    sliceSize,
                  },
                })
              )
            );
            if (!cancelled && sliceResponses.every((s) => s?.sliceBase64 !== undefined)) {
              const parts = sliceResponses.map((s) => b64ToUint8Array(s.sliceBase64));
              const blob = new Blob(parts, { type: 'application/pdf' });
              if (blob.size > 500) {
                createdBlobUrl = URL.createObjectURL(blob);
                setReadyDownloadUrl(createdBlobUrl);
                setCheckingDownload(false);
                return;
              }
            }
          } catch {
            // Fall through and retry on next tick
          }
        }

        // 3. Check `/status?downloadAssetId=...` for a pre-signed https:// blob URL
        try {
          const check = await callAction('status', {
            method: 'GET',
            query: {
              downloadAssetId: r.aemAssetId,
              fileName,
              aemHost: aemBase,
            },
          });
          if (check?.ready && check?.downloadUrl?.startsWith('https://')) {
            if (!cancelled) {
              setReadyDownloadUrl(check.downloadUrl);
              setCheckingDownload(false);
            }
            return;
          }
        } catch {
          // keep polling
        }

        // 4. Try fetching `/adobe/assets/{id}/original/as/{fileName}` directly with the user's Bearer token
        if (authCtx?.accessToken) {
          for (const endpoint of [
            `${aemBase}/adobe/assets/${encodeURIComponent(r.aemAssetId)}/original/as/${encodeURIComponent(fileName)}`,
            `${aemBase}/adobe/assets/${encodeURIComponent(r.aemAssetId)}/renditions/original/as/${encodeURIComponent(fileName)}`,
          ]) {
            try {
              const origRes = await fetch(endpoint, {
                headers: {
                  Authorization: `Bearer ${authCtx.accessToken}`,
                  'x-api-key': authCtx.apiKey || 'aem-assets-frontend-1',
                  'x-gw-ims-org-id': authCtx.imsOrg || '',
                },
              });
              if (origRes.ok && !cancelled) {
                const blob = await origRes.blob();
                if (blob.size > 500 && !cancelled) {
                  createdBlobUrl = URL.createObjectURL(blob);
                  setReadyDownloadUrl(createdBlobUrl);
                  setCheckingDownload(false);
                  return;
                }
              }
            } catch {
              // try next
            }
          }
        }

        await new Promise((res) => setTimeout(res, 1500));
      }
    })();

    return () => {
      cancelled = true;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [phase, generateJob]);

  return { readyDownloadUrl, checkingDownload };
}
