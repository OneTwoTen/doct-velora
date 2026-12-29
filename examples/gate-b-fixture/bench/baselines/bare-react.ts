import React from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { summarize } from '../bench-common';

/** Bare React 19.3.1 SSR baseline matching the fixture home route content (R3, R5). */
export function createBareReactElement() {
  return React.createElement(
    'article',
    null,
    React.createElement('h1', null, 'Gate B Home — SEO Crawlable'),
    React.createElement('p', null, 'home-1: Streaming SSR'),
  );
}

export async function runBareReactBaseline(warmup = 3, runs = 7) {
  const measure = async (): Promise<{ ttfbMs: number; streamMs: number; bytes: number }> => {
    const started = performance.now();
    const stream = await renderToReadableStream(createBareReactElement());
    const reader = stream.getReader();
    let ttfbMs = 0;
    let bytes = 0;
    for (;;) {
      const next = await reader.read();
      if (ttfbMs === 0) ttfbMs = performance.now() - started;
      if (next.done) break;
      bytes += next.value.byteLength;
    }
    return { ttfbMs, streamMs: performance.now() - started, bytes };
  };
  for (let i = 0; i < warmup; i += 1) await measure();
  const results = [];
  for (let i = 0; i < runs; i += 1) results.push(await measure());
  return {
    ttfb: summarize(results.map((r) => r.ttfbMs)),
    stream: summarize(results.map((r) => r.streamMs)),
    bytes: summarize(results.map((r) => r.bytes)),
  };
}
