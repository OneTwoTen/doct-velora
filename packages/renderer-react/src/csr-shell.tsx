import type { RegisteredRoute } from '@doct-velora/core';
import { renderSeoTags } from './seo';
import type { ResolvedClientAssets } from './vite-environment';

/** Escape `<` as `\u003c` to prevent `</script>` breakout in inline serialized loader payloads (R-03). */
export function serializePayload(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Emits 0B framework JS for `hydration: false`, or the opt-in CSR shell with a declared
 * hydration boundary, manifest-hashed client entry, and safely escaped loader payload.
 */
export function renderCsrShell(options: {
  readonly route: Readonly<RegisteredRoute>;
  readonly htmlBody: string;
  readonly data: unknown;
  readonly assets: ResolvedClientAssets;
}): string {
  const { route, htmlBody, data, assets } = options;
  const seoTags = renderSeoTags(route.config.seo);
  const isHydrated = route.config.hydration === true;
  const boundary = isHydrated
    ? '<div id="velora-root" data-velora-hydration-boundary="true" data-velora-route="/interactive">'
    : '<div id="velora-root">';

  const styles = assets.styles.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('');
  const scripts = assets.scripts.map((src) => `<script type="module" src="${escapeHtml(src)}"></script>`).join('');
  const payloadScript = isHydrated
    ? `<script type="application/json" id="velora-data">${serializePayload(data)}</script>`
    : '';

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${seoTags}${styles}</head><body><main>${boundary}${htmlBody}</div></main>${payloadScript}${scripts}</body></html>`;
}
