// Resolves authenticated preview thumbnails for assets missing a pre-signed `thumbnailUrl`
// (Delivery Dynamic Media for approved/published assets, Author `/browse?mode=thumbnails` in 5-asset batches for unapproved assets).
import { useEffect, useState } from 'react';

export function usePreviewThumbnails({ model, authCtx, tier, callAction }) {
  const [thumbDataUrls, setThumbDataUrls] = useState({});

  useEffect(() => {
    if (!model?.assets?.length || !authCtx?.accessToken) return;
    const missing = model.assets.filter((a) => !a.thumbnailUrl && !thumbDataUrls[a.id]);
    if (missing.length === 0) return;

    let cancelled = false;
    const deliveryBase = (model.deliveryHost || authCtx?.deliveryHost || '').replace(/\/+$/, '');

    (async () => {
      const batch = missing.slice(0, 80);
      const needAuthorFallback = [];
      let idx = 0;

      async function worker() {
        while (idx < batch.length && !cancelled) {
          const asset = batch[idx++];
          const seo = (asset.name || 'image').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-') || 'image';
          let resolvedOnDelivery = false;
          if (deliveryBase && (tier === 'delivery' || asset.approved || asset.published)) {
            try {
              const isPng =
                String(asset.format || '').toLowerCase().includes('png') || /\.png$/i.test(asset.name || '');
              const deliveryUrl = isPng
                ? `${deliveryBase}/adobe/assets/${encodeURIComponent(asset.id)}/as/${seo}.png?width=350`
                : `${deliveryBase}/adobe/assets/${encodeURIComponent(asset.id)}/as/${seo}.jpg?width=350&quality=75`;
              const res = await fetch(deliveryUrl, {
                headers: {
                  Authorization: `Bearer ${authCtx.accessToken}`,
                  'x-api-key': authCtx.apiKey || 'aem-assets-frontend-1',
                  'x-gw-ims-org-id': authCtx.imsOrg || '',
                },
              });
              if (res.ok && !cancelled) {
                const blob = await res.blob();
                const objUrl = URL.createObjectURL(blob);
                setThumbDataUrls((prev) => ({ ...prev, [asset.id]: objUrl }));
                resolvedOnDelivery = true;
              }
            } catch {
              // fall through to Author fallback
            }
          }
          if (!resolvedOnDelivery) {
            needAuthorFallback.push(asset.id);
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, batch.length) }, () => worker()));

      // Fetch Author static rendition thumbnails in compact batches of 5 (using `cq5dam.thumbnail.140.100.png` ~25 KB each)
      // so every batch response stays well under OpenWhisk's 1 MB payload limit.
      for (let i = 0; i < needAuthorFallback.length && !cancelled; i += 5) {
        const chunkIds = needAuthorFallback.slice(i, i + 5);
        try {
          const data = await callAction('browse', {
            method: 'GET',
            query: { mode: 'thumbnails', assetIds: chunkIds.join(',') },
          });
          if (!cancelled && data?.thumbnails && Object.keys(data.thumbnails).length > 0) {
            setThumbDataUrls((prev) => ({ ...prev, ...data.thumbnails }));
          }
        } catch {
          // ignore chunk failure
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [model, authCtx]);

  return thumbDataUrls;
}
