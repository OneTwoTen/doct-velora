import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { join } from 'node:path';
import { loadConfig } from '../../../../packages/core/src/index';
import { createApp, registerWsChannel, type WsChannelContext } from '../../../../packages/transport-elysia/src/index';

const PAYLOAD_BYTES = 16_384;
const BURST_FRAMES = 512;
const SOAK_CYCLES = 25;

function createPausedWsClient(port: number, path: string): Promise<{
  socket: Socket;
  closeReceived: Promise<number | null>;
  destroy: () => void;
}> {
  return new Promise((resolve, reject) => {
    const key = Buffer.from('velora-slow-key!').toString('base64');
    const socket = connect({ host: '127.0.0.1', port });
    let headerBuf = Buffer.alloc(0);
    let handshakeDone = false;

    let resolveClose!: (code: number | null) => void;
    const closeReceived = new Promise<number | null>((res) => {
      resolveClose = res;
    });

    const onHandshake = (chunk: Buffer) => {
      headerBuf = Buffer.concat([headerBuf, chunk]);
      const idx = headerBuf.indexOf('\r\n\r\n');
      if (idx === -1) return;
      const head = headerBuf.subarray(0, idx).toString('utf8');
      const expectedAccept = createHash('sha1')
        .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');
      if (!head.includes('101') || !head.includes(expectedAccept)) {
        socket.destroy();
        reject(new Error(`WS handshake failed: ${head.slice(0, 120)}`));
        return;
      }
      handshakeDone = true;
      socket.off('data', onHandshake);
      // Pause immediately so TCP kernel receive buffer fills up and backpressures the server.
      socket.pause();
      resolve({
        socket,
        closeReceived,
        destroy: () => socket.destroy(),
      });
    };

    socket.on('data', onHandshake);
    socket.on('error', (err) => {
      if (!handshakeDone) reject(err);
      resolveClose(null);
    });
    socket.on('close', () => {
      resolveClose(null);
    });
    socket.on('connect', () => {
      socket.write(
        `GET ${path} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
  });
}

function sendHealthyClientPing(port: number, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    const t0 = performance.now();
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('Healthy WS client timed out during slow-reader saturation'));
    }, 3_000);
    ws.addEventListener('open', () => ws.send('healthy-ping'), { once: true });
    ws.addEventListener('message', () => {
      clearTimeout(timer);
      const rtt = performance.now() - t0;
      ws.close(1000, 'ok');
      resolve(Number(rtt.toFixed(3)));
    }, { once: true });
    ws.addEventListener('error', (e) => {
      clearTimeout(timer);
      reject(e);
    }, { once: true });
  });
}

const config = loadConfig({
  name: '@doct-velora/ws-slow-reader-soak',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

const app = createApp({ config });
const closeCodes: Array<{ code: number; reason: string }> = [];
const timeoutEvents: Array<{ bufferedBytes: number; consecutiveDrops: number; limitBytes: number }> = [];
const openContexts: WsChannelContext<string>[] = [];

const channel = registerWsChannel<string>(app, {
  path: '/ws',
  delivery: 'local',
  backpressure: {
    maxPayloadLength: 65_536,
    backpressureLimit: 65_536,
    maxConsecutiveDrops: 8,
    drainTimeoutMs: 2_000,
  },
  onOpen(ctx) {
    openContexts.push(ctx);
  },
  onMessage(msg, ctx) {
    if (msg === 'healthy-ping') {
      ctx.send('healthy-pong');
    }
  },
  onBackpressureTimeout(ev) {
    timeoutEvents.push({
      bufferedBytes: ev.bufferedBytes,
      consecutiveDrops: ev.consecutiveDrops,
      limitBytes: ev.limitBytes,
    });
  },
  onClose(_ctx, code, reason) {
    closeCodes.push({ code, reason });
  },
});

const server = await app.listen({ port: 0, hostname: '127.0.0.1' });
const payload = 'X'.repeat(PAYLOAD_BYTES);

async function runSingleBurst(cycle: number) {
  const beforeLen = openContexts.length;
  const client = await createPausedWsClient(server.port, '/ws');
  // Wait for server onOpen to record context.
  for (let i = 0; i < 100 && openContexts.length === beforeLen; i += 1) {
    await Bun.sleep(5);
  }
  const ctx = openContexts[openContexts.length - 1];
  if (!ctx) {
    client.destroy();
    throw new Error(`Cycle ${cycle}: server context not created`);
  }

  let sent = 0;
  let dropped = 0;
  let closedTimeout = 0;
  let maxBufferedObserved = 0;

  for (let i = 0; i < BURST_FRAMES; i += 1) {
    const outcome = ctx.send(payload);
    const buf = ctx.socket.getBufferedAmount();
    if (buf > maxBufferedObserved) maxBufferedObserved = buf;
    if (outcome === 'sent') sent += 1;
    else if (outcome === 'dropped') dropped += 1;
    else if (outcome === 'closed_timeout') {
      closedTimeout += 1;
      break;
    } else if (outcome === 'already_closed') {
      break;
    }
    // Yield briefly every 16 frames so kernel socket buffer accounting updates.
    if (i % 16 === 15) await Bun.sleep(1);
  }

  const healthyRttMs = cycle === 0 ? await sendHealthyClientPing(server.port, '/ws') : null;
  // Release client socket so OS cleans up connection.
  client.destroy();
  await Bun.sleep(20);

  return { sent, dropped, closedTimeout, maxBufferedObserved, healthyRttMs };
}

try {
  // Warmup gc and baseline RSS
  Bun.gc(true);
  const rssStartBytes = process.memoryUsage().rss;

  const firstCycle = await runSingleBurst(0);
  const rssAfterFirstBytes = process.memoryUsage().rss;

  let totalSent = firstCycle.sent;
  let totalDropped = firstCycle.dropped;
  let totalClosedTimeouts = firstCycle.closedTimeout;
  let peakBufferedBytes = firstCycle.maxBufferedObserved;

  for (let c = 1; c < SOAK_CYCLES; c += 1) {
    const res = await runSingleBurst(c);
    totalSent += res.sent;
    totalDropped += res.dropped;
    totalClosedTimeouts += res.closedTimeout;
    if (res.maxBufferedObserved > peakBufferedBytes) peakBufferedBytes = res.maxBufferedObserved;
  }

  await Bun.sleep(100);
  Bun.gc(true);
  const rssEndBytes = process.memoryUsage().rss;

  const outDir = join(import.meta.dir, '../raw');
  mkdirSync(outDir, { recursive: true });
  const result = {
    scenario: 'supplemental-ws-real-tcp-slow-reader-soak',
    recordedAt: new Date().toISOString(),
    env: {
      bun: Bun.version,
      node: 'N/A (100% Bun per ADR-14)',
      platform: process.platform,
      arch: process.arch,
      command: 'bun run docs/research/linux-x64-bun150/scripts/ws-slow-reader-soak.ts',
    },
    policy: channel.policy,
    workload: {
      payloadBytes: PAYLOAD_BYTES,
      burstFramesPerCycle: BURST_FRAMES,
      soakCycles: SOAK_CYCLES,
      mechanism: 'raw TCP node:net socket paused immediately after RFC 6455 handshake',
    },
    firstCycle,
    totals: {
      sent: totalSent,
      dropped: totalDropped,
      closedTimeoutEvictions: totalClosedTimeouts,
      backpressureTimeoutEvents: timeoutEvents.length,
      peakBufferedBytes,
      activeConnectionsAfterSoak: channel.metrics.activeConnections,
      realtimeRegistryAfterSoak: app.realtime.activeCounts(),
      channelMetrics: channel.metrics,
    },
    memory: {
      rssStartBytes,
      rssAfterFirstBytes,
      rssEndBytes,
      rssDeltaMb: Number(((rssEndBytes - rssStartBytes) / (1024 * 1024)).toFixed(2)),
    },
    sampleTimeoutEvents: timeoutEvents.slice(0, 5),
    healthyClientUnaffected: firstCycle.healthyRttMs !== null,
  };

  writeFileSync(join(outDir, 'supplemental-ws-slow-reader.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await app.shutdown({ timeoutMs: 2_000 });
}
