import React from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { createElement } from 'react';
import type { RegisteredRoute } from '@doct-velora/core';
import { precomputeSeoTags } from '@doct-velora/renderer-react';
import { summarize } from '../bench-common';

const textEncoder = new TextEncoder();
const htmlHeaders = { 'content-type': 'text/html; charset=utf-8' } as const;

/** Bare React 19.3.1 SSR baseline rendering the exact fixture Page inside an equivalent HTML document shell (R3, R5). */
export function createBareReactElement(route: Readonly<RegisteredRoute>, data: unknown) {
  const Page = route.Page as (props: unknown) => unknown;
  return createElement(Page as never, data as never);
}

/** Build the equivalent static shell bytes (SEO head + cached opening/closing) once per route. */
export function createBareReactShell(route: Readonly<RegisteredRoute>) {
  const hydration = route.config.hydration === true;
  const headMarkers = precomputeSeoTags(route.config.seo);
  const opening = textEncoder.encode(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">${headMarkers}</head><body><main><div id="velora-root"${hydration ? ' data-velora-hydration-boundary="true"' : ''}>`,
  );
  const closing = textEncoder.encode('</div></main></body></html>');
  return { opening, closing };
}

/** Render a bare React document with the same head/tail structure and fixture Page as Velora. */
export async function renderBareReactDocument(
  route: Readonly<RegisteredRoute>,
  data: unknown,
  shell = createBareReactShell(route),
): Promise<ReadableStream<Uint8Array>> {
  const element = createBareReactElement(route, data);
  const reactStream = await renderToReadableStream(element as Parameters<typeof renderToReadableStream>[0]);
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(shell.opening);
      const reader = reactStream.getReader();
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        controller.enqueue(next.value);
      }
      controller.enqueue(shell.closing);
      controller.close();
    },
  });
}

/** In-process bare React baseline with the same shell and >=30 measured runs. */
export async function runBareReactBaseline(route: Readonly<RegisteredRoute>, data: unknown, warmup = 5, runs = 40) {
  const shell = createBareReactShell(route);
  const measure = async (): Promise<{ ttfbMs: number; streamMs: number; bytes: number }> => {
    const started = performance.now();
    const stream = await renderBareReactDocument(route, data, shell);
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

/** Loopback HTTP bare React baseline using Bun.serve (R3/R5 T6 real-server workload). */
export async function runBareReactHttpBaseline(
  route: Readonly<RegisteredRoute>,
  _data: unknown,
  warmup = 5,
  runs = 40,
) {
  const shell = createBareReactShell(route);
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(req) {
      const data = await route.loader({ request: req, params: {}, principal: null, signal: req.signal });
      const element = createBareReactElement(route, data);
      const reactStream = await renderToReadableStream(element as Parameters<typeof renderToReadableStream>[0]);
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(shell.opening);
          const reader = reactStream.getReader();
          for (;;) {
            const next = await reader.read();
            if (next.done) break;
            controller.enqueue(next.value);
          }
          controller.enqueue(shell.closing);
          controller.close();
        },
      });
      return new Response(body, { status: 200, headers: htmlHeaders });
    },
  });
  const url = `http://127.0.0.1:${server.port}/home`;
  const measure = async (): Promise<{ ttfbMs: number; streamMs: number; bytes: number }> => {
    const started = performance.now();
    const res = await fetch(url);
    const reader = res.body!.getReader();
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
  try {
    for (let i = 0; i < warmup; i += 1) await measure();
    const results = [];
    for (let i = 0; i < runs; i += 1) results.push(await measure());
    return {
      ttfb: summarize(results.map((r) => r.ttfbMs)),
      stream: summarize(results.map((r) => r.streamMs)),
      htmlBytes: summarize(results.map((r) => r.bytes)),
    };
  } finally {
    await server.stop(true);
  }
}
