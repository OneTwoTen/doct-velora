import { createElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { randomBytes } from 'node:crypto';
import type { APIItem } from '../services/items.ts';
import { SsrPage } from '../../client/components/SsrPage.tsx';
import { SsrErrorBoundary } from './error-boundary.tsx';

export interface SsrRenderInput {
  items: APIItem[];
  hydrateScriptSrc: string;
  status: number;
  statusText: string;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escapes `<` so `</script>` cannot break out of an embedded JSON script tag. */
export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function errorPage(title: string, nonce: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body><main><h1>${escapeHtml(title)}</h1></main></body></html>`;
}

/**
 * Renders the /ssr response. Status is decided BEFORE this function is called
 * (pre-flight status lock-in, ADR-04 R4) so 4xx/5xx headers are never sent as 200.
 */
export async function renderSsrDocument(input: SsrRenderInput): Promise<Response> {
  const nonce = randomBytes(16).toString('base64');
  const csp = `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'; object-src 'none'; base-uri 'none'`;

  if (input.status >= 400) {
    return new Response(errorPage(input.statusText, nonce), {
      status: input.status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': csp,
        'cache-control': 'no-store',
      },
    });
  }

  const dehydrated = safeJsonForScript({ items: input.items });
  const stream = await renderToReadableStream(
    createElement(
      SsrErrorBoundary,
      { nonce },
      createElement(SsrPage, { items: input.items, nonce }),
    ),
  );

  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gate A SSR</title><script type="application/json" id="__VELORA_DATA__">${dehydrated}</script></head><body><div id="root">`;
  const tail = `</div><script type="module" nonce="${nonce}" src="${escapeHtml(input.hydrateScriptSrc)}"></script></body></html>`;

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(head));
      const reader = stream.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          controller.enqueue(value);
        }
        controller.enqueue(encoder.encode(tail));
        controller.close();
      } catch {
        // Post-stream failure: close with fallback content rather than stack/env leak.
        controller.enqueue(encoder.encode('<p>Content could not be rendered.</p>' + tail));
        controller.close();
      }
    },
  });

  return new Response(body, {
    status: input.status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': csp,
      'cache-control': 'no-store',
    },
  });
}
