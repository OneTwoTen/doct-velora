import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../../../../packages/core/src/index';
import { createApp, registerSseChannel } from '../../../../packages/transport-elysia/src/index';

const EVENT_COUNT = 5;
const EVENT_INTERVAL_MS = 150;

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      if (addr && typeof addr === 'object') {
        const { port } = addr;
        s.close(() => resolve(port));
      } else {
        s.close(() => reject(new Error('Failed to get free port')));
      }
    });
  });
}

async function waitForPort(port: number, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await Bun.sleep(50);
  }
  throw new Error(`Timed out waiting for nginx on port ${port}`);
}

async function measureSseStream(url: string) {
  const t0 = performance.now();
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`SSE request failed (${res.status}) on ${url}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const arrivalMs: number[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      if (frame.includes('data:')) {
        arrivalMs.push(Number((performance.now() - t0).toFixed(2)));
      }
    }
  }

  const totalMs = Number((performance.now() - t0).toFixed(2));
  const gaps: number[] = [];
  for (let i = 1; i < arrivalMs.length; i += 1) {
    gaps.push(Number((arrivalMs[i]! - arrivalMs[i - 1]!).toFixed(2)));
  }
  const firstEventMs = arrivalMs[0] ?? null;
  const lastEventMs = arrivalMs[arrivalMs.length - 1] ?? null;
  const spanMs = firstEventMs !== null && lastEventMs !== null ? Number((lastEventMs - firstEventMs).toFixed(2)) : null;

  return {
    status: res.status,
    xAccelBufferingHeader: res.headers.get('x-accel-buffering'),
    cacheControlHeader: res.headers.get('cache-control'),
    eventsReceived: arrivalMs.length,
    firstEventMs,
    lastEventMs,
    spanMs,
    totalMs,
    arrivalMs,
    interEventGapsMs: gaps,
    // If buffered, all events arrive near the end (spanMs close to 0 while firstEventMs ~= expected total).
    streamedIncrementally: spanMs !== null && spanMs >= (EVENT_COUNT - 2) * EVENT_INTERVAL_MS * 0.7,
  };
}

const config = loadConfig({
  name: '@doct-velora/sse-nginx-bench',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

const app = createApp({ config });
app.native().get('/health', () => ({ ok: true }));

// Control endpoint: NO X-Accel-Buffering header (nginx default proxy_buffering on will buffer!).
app.native().get('/sse-no-header', () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (let i = 0; i < EVENT_COUNT; i += 1) {
        controller.enqueue(encoder.encode(`id: ${i}\ndata: control-event-${i}-${'a'.repeat(48)}\n\n`));
        if (i < EVENT_COUNT - 1) await Bun.sleep(EVENT_INTERVAL_MS);
      }
      controller.close();
    },
  });
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  });
});

// Velora hardened SSE channel (emits X-Accel-Buffering: no + Cache-Control: no-cache, no-transform).
const sseChannel = registerSseChannel(app, {
  path: '/sse-velora',
  delivery: 'local',
  async onSubscribe(ctx) {
    let closed = false;
    void (async () => {
      for (let i = 0; i < EVENT_COUNT && !closed && !ctx.signal.aborted; i += 1) {
        ctx.send({ id: String(i), event: 'tick', data: `velora-event-${i}-${'b'.repeat(48)}` });
        if (i < EVENT_COUNT - 1) await Bun.sleep(EVENT_INTERVAL_MS);
      }
      ctx.close();
    })();
    return () => {
      closed = true;
    };
  },
});

const server = await app.listen({ port: 0, hostname: '127.0.0.1' });
const nginxPort = await getFreePort();
const tmpDir = mkdtempSync(join(tmpdir(), 'velora-nginx-'));
const nginxConfPath = join(tmpDir, 'nginx.conf');
const nginxPidPath = join(tmpDir, 'nginx.pid');

const nginxConf = `
daemon off;
worker_processes 1;
pid ${nginxPidPath};
error_log ${join(tmpDir, 'error.log')} warn;

events {
  worker_connections 128;
}

http {
  access_log off;
  client_body_temp_path ${join(tmpDir, 'body')};
  proxy_temp_path ${join(tmpDir, 'proxy')};
  fastcgi_temp_path ${join(tmpDir, 'fastcgi')};
  uwsgi_temp_path ${join(tmpDir, 'uwsgi')};
  scgi_temp_path ${join(tmpDir, 'scgi')};

  server {
    listen 127.0.0.1:${nginxPort};

    location /health {
      proxy_pass http://127.0.0.1:${server.port}/health;
    }

    location /buffered/ {
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_buffering on;
      proxy_buffer_size 16k;
      proxy_buffers 8 16k;
      proxy_pass http://127.0.0.1:${server.port}/;
    }

    location /unbuffered/ {
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_buffering off;
      proxy_pass http://127.0.0.1:${server.port}/;
    }
  }
}
`;
writeFileSync(nginxConfPath, nginxConf);

const nginxProc = Bun.spawn(['nginx', '-p', tmpDir, '-c', nginxConfPath], {
  stdout: 'pipe',
  stderr: 'pipe',
});

try {
  await waitForPort(nginxPort);

  const nginxVersionProc = Bun.spawn(['nginx', '-v'], { stdout: 'pipe', stderr: 'pipe' });
  const nginxVersion = (await new Response(nginxVersionProc.stderr).text()).trim();
  await nginxVersionProc.exited;

  const directVelora = await measureSseStream(`http://127.0.0.1:${server.port}/sse-velora`);
  const nginxControlNoHeader = await measureSseStream(`http://127.0.0.1:${nginxPort}/buffered/sse-no-header`);
  const nginxVeloraDefaultBufferingOn = await measureSseStream(`http://127.0.0.1:${nginxPort}/buffered/sse-velora`);
  const nginxVeloraExplicitBufferingOff = await measureSseStream(`http://127.0.0.1:${nginxPort}/unbuffered/sse-velora`);

  // Abort test through nginx proxy to verify upstream cleanup triggers properly.
  const abortCtrl = new AbortController();
  const cleanupBefore = sseChannel.metrics.cleanupCalls;
  const abortRes = await fetch(`http://127.0.0.1:${nginxPort}/buffered/sse-velora`, { signal: abortCtrl.signal });
  const reader = abortRes.body!.getReader();
  await reader.read(); // read first event
  abortCtrl.abort();
  await Bun.sleep(250);
  const cleanupAfter = sseChannel.metrics.cleanupCalls;

  const outDir = join(import.meta.dir, '../raw');
  mkdirSync(outDir, { recursive: true });
  const result = {
    scenario: 'supplemental-sse-nginx-reverse-proxy-buffering',
    recordedAt: new Date().toISOString(),
    env: {
      bun: Bun.version,
      node: 'N/A (100% Bun per ADR-14)',
      nginx: nginxVersion,
      platform: process.platform,
      arch: process.arch,
      command: 'bun run docs/research/linux-x64-bun150/scripts/sse-nginx-proxy-bench.ts',
    },
    workload: {
      eventCount: EVENT_COUNT,
      eventIntervalMs: EVENT_INTERVAL_MS,
      expectedStreamDurationMs: (EVENT_COUNT - 1) * EVENT_INTERVAL_MS,
    },
    results: {
      directVelora,
      nginxControlNoHeader,
      nginxVeloraDefaultBufferingOn,
      nginxVeloraExplicitBufferingOff,
    },
    proxyAbortCleanup: {
      cleanupBefore,
      cleanupAfter,
      cleanupTriggered: cleanupAfter - cleanupBefore === 1,
      activeStreamsAfter: sseChannel.metrics.activeStreams,
    },
  };

  writeFileSync(join(outDir, 'supplemental-sse-nginx.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  nginxProc.kill('SIGTERM');
  await nginxProc.exited;
  rmSync(tmpDir, { recursive: true, force: true });
  await app.shutdown({ timeoutMs: 2_000 });
}
