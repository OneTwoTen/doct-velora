import type { RegisteredRoute } from '@doct-velora/core';
import { escapeHtml, renderSeoTags } from './seo';
import type { ResolvedClientAssets } from './vite-environment';

const UNSAFE_JSON_CHARS = /[<>&\u2028\u2029]/;
const UNSAFE_JSON_CHARS_GLOBAL = /[<>&\u2028\u2029]/g;

/**
 * Serialize loader/soft-nav payloads as JSON safe for inline `<script>` embedding (R-03).
 * `undefined`, functions and symbols have no JSON representation and normalize to `null`
 * so the result is always valid JSON; other `JSON.stringify` errors (cycles, BigInt) propagate.
 */
export function serializePayload(data: unknown): string {
  const json = JSON.stringify(data) ?? 'null';
  if (!UNSAFE_JSON_CHARS.test(json)) return json;
  return json.replace(UNSAFE_JSON_CHARS_GLOBAL, (ch) => {
    switch (ch) {
      case '<': return '\\u003c';
      case '>': return '\\u003e';
      case '&': return '\\u0026';
      case '\u2028': return '\\u2028';
      case '\u2029': return '\\u2029';
      default: return ch;
    }
  });
}

export { escapeHtml };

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
