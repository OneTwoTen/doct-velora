import type { SeoMetadata } from '@doct-velora/core';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Precompute escaped SEO head tags once per route metadata (FR-008, SC-004). */
export function precomputeSeoTags(seo: SeoMetadata): string {
  return `<title>${escapeHtml(seo.title)}</title>` +
    `<meta name="description" content="${escapeHtml(seo.description)}">` +
    `<link rel="canonical" href="${escapeHtml(seo.canonical)}">`;
}

/** Serialize SeoMetadata into initial HTML head tags before any JS executes (FR-008, SC-004). */
export function renderSeoTags(seo: SeoMetadata): string {
  return precomputeSeoTags(seo);
}
