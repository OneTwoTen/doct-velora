import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const OUT_PATH = join(ROOT, 'docs/research/gate-e/raw/us2-signal-shutdown.json');

// Self-contained child server fixture exercising createApp + WS + SSE + attachSignalShutdown
const CHILD_CODE = `
import { loadConfig } from './packages/core/src/index.ts';
import {
  attachSignalShutdown,
  createApp,
  registerSseChannel,
  registerWsChannel,
} from './packages/transport-elysia/src/index.ts';

const config = loadConfig({
  name: '@doct-velora/gate-e-signal-fixture',
  rootDir: process.cwd(),
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

const app = createApp({ config });
let sseCleanups = 0;

app.native().get('/health', () => ({ ok: true }));
app.native().get('/metrics-drain', () => ({
  sseCleanups,
  active: app.realtime.activeCounts(),
  draining: app.realtime.isDraining(),
}));

registerWsChannel(app, {
  path: '/ws/live',
  delivery: 'local',
  onMessage(ctx, msg) {
    ctx.send(msg);
  },
});

registerSseChannel(app, {
  path: '/sse/live',
  delivery: 'local',
  onSubscribe(ctx) {
    ctx.send({ event: 'ready', data: '1' });
    return () => {
      sseCleanups += 1;
    };
  },
});

const server = await app.listen({ port: 0, hostname: '127.0.0.1' });
attachSignalShutdown(app, {
  timeoutMs: 2000,
  onShutdown(report) {
    console.log('SHUTDOWN_REPORT:' + JSON.stringify({ ...report, sseCleanups }));
  },
});
console.log('READY:' + server.port);
`;

async function main() {
  const proc = Bun.spawn([process.execPath, '-e', CHILD_CODE], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const reader = proc.stdout.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let port = 0;
  let reportJson: string | null = null;

  const pumpStdout = (async () => {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('READY:')) {
          port = Number(line.slice('READY:'.length).trim());
        } else if (line.startsWith('SHUTDOWN_REPORT:')) {
          reportJson = line.slice('SHUTDOWN_REPORT:'.length).trim();
        }
      }
    }
  })();

  try {
    // Wait for READY:<port>
    const readyDeadline = performance.now() + 5_000;
    while (!port && performance.now() < readyDeadline) {
      await Bun.sleep(25);
    }
    if (!port) {
      const errOut = await new Response(proc.stderr).text();
      throw new Error(`Fixture subprocess did not emit READY:<port>. buffer=${JSON.stringify(buffer)} stderr=${JSON.stringify(errOut)}`);
    }

    // Open active WS client
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/live`);
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('WS open timeout')), 3_000);
      ws.addEventListener('open', () => {
        clearTimeout(t);
        res();
      }, { once: true });
      ws.addEventListener('error', (e) => {
        clearTimeout(t);
        rej(e);
      }, { once: true });
    });
    const wsClosePromise = new Promise<{ code: number }>((res) => {
      ws.addEventListener('close', (ev) => res({ code: ev.code }), { once: true });
    });

    // Open active SSE client
    const sseAbort = new AbortController();
    const sseRes = await fetch(`http://127.0.0.1:${port}/sse/live`, { signal: sseAbort.signal });
    if (sseRes.status !== 200) {
      throw new Error(`Expected SSE 200, got ${sseRes.status}`);
    }
    const sseReader = sseRes.body!.getReader();
    await sseReader.read();

    // Send SIGTERM immediately followed by SIGINT (double-signal idempotency check)
    const signalStart = performance.now();
    proc.kill('SIGTERM');
    await Bun.sleep(10);
    proc.kill('SIGINT');

    // Attempt a new SSE connection during drain (may hit 503 or connection refused once socket closes)
    let drainRejectStatus: number | 'connection_closed' = 'connection_closed';
    try {
      const r = await fetch(`http://127.0.0.1:${port}/sse/live`);
      drainRejectStatus = r.status;
    } catch {
      drainRejectStatus = 'connection_closed';
    }

    const exitCode = await proc.exited;
    const totalExitMs = Number((performance.now() - signalStart).toFixed(2));
    await pumpStdout;
    sseAbort.abort();
    const wsClose = await wsClosePromise;

    const stderrText = await new Response(proc.stderr).text();
    const shutdownReport = reportJson ? JSON.parse(reportJson) : null;

    const result = {
      capturedAt: new Date().toISOString(),
      bunVersion: Bun.version,
      nodeInvoked: false,
      exitCode,
      totalExitMs,
      wsCloseCode: wsClose.code,
      drainRejectStatus,
      shutdownReport,
      stderrBytes: stderrText.length,
      externalScenarios: {
        managedProxyCdnSse: {
          status: 'NOT RUN',
          reason: 'No Cloudflare/ALB/older-nginx environment configured in this sandbox.',
        },
        orchestratorOomSoak: {
          status: 'NOT RUN',
          reason: 'No Kubernetes/systemd staging cluster configured in this sandbox.',
        },
      },
      pass:
        totalExitMs < 2_000 &&
        wsClose.code === 1001 &&
        shutdownReport !== null &&
        shutdownReport.sseCleanups === 1 &&
        shutdownReport.drainedWs === 1 &&
        shutdownReport.drainedSse === 1 &&
        shutdownReport.forcedClose === false,
    };

    mkdirSync(dirname(OUT_PATH), { recursive: true });
    writeFileSync(OUT_PATH, `${JSON.stringify(result, null, 2)}\n`);
    console.log(JSON.stringify(result, null, 2));

    if (!result.pass) {
      process.exit(1);
    }
  } catch (err) {
    proc.kill('SIGKILL');
    await proc.exited.catch(() => {});
    throw err;
  }
}

await main();
