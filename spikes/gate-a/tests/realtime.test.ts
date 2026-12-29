import { describe, expect, test } from 'bun:test';
import crypto from 'node:crypto';
import net from 'node:net';
import { createServerRuntime } from '../server/index.ts';
import { MAX_WS_PAYLOAD_BYTES } from '../server/realtime/ws.ts';

async function startRuntime() {
  await new Promise((r) => setTimeout(r, 20)); // allow prior ephemeral port to settle
  const rt = createServerRuntime({ port: 0 });
  const base = `http://127.0.0.1:${rt.port}`;
  return { rt, base, wsUrl: `ws://127.0.0.1:${rt.port}/ws`, sseUrl: `${base}/sse` };
}

function nextMessage(ws: WebSocket, timeoutMs = 3000): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('WS message timeout')); }, timeoutMs);
    const onMessage = (e: MessageEvent) => { cleanup(); resolve(String(e.data)); };
    const onError = () => { cleanup(); reject(new Error('WS error')); };
    const cleanup = () => {
      clearTimeout(timer);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('error', onError);
    };
    ws.addEventListener('message', onMessage);
    ws.addEventListener('error', onError);
  });
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener('open', () => resolve(ws), { once: true });
    ws.addEventListener('error', () => reject(new Error('WS open failed')), { once: true });
  });
}

/**
 * Opens a WebSocket connection at the raw TCP layer with a valid HTTP/1.1
 * Upgrade handshake, then immediately pauses reading on the OS socket.
 *
 * Bun's `new WebSocket()` has no `_socket.pause()`, so a slow consumer built
 * on it keeps draining the kernel receive buffer. With a paused `node:net`
 * socket, no bytes are read after the 101 response, so the server's
 * `getBufferedAmount()` reliably grows past BACKPRESSURE_LIMIT_BYTES on both
 * macOS and Linux loopback (where TCP buffers are several MiB).
 */
function openPausedRawWs(wsUrl: string): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const url = new URL(wsUrl);
    const key = crypto.randomBytes(16).toString('base64');
    const socket = net.createConnection({
      host: url.hostname,
      port: Number(url.port),
    });

    let handshake = '';
    const timeout = setTimeout(() => {
      cleanup();
      socket.destroy();
      reject(new Error('WS upgrade handshake timeout'));
    }, 3000);

    const onData = (chunk: Buffer) => {
      handshake += chunk.toString('latin1');
      const end = handshake.indexOf('\r\n\r\n');
      if (end === -1) return;
      cleanup();
      if (!handshake.slice(0, end).startsWith('HTTP/1.1 101')) {
        socket.destroy();
        reject(new Error(`WS upgrade failed: ${handshake.slice(0, end)}`));
        return;
      }
      // Stop reading from the OS TCP socket immediately after the handshake;
      // any remaining bytes of this chunk stay unread in the kernel buffer.
      socket.pause();
      resolve(socket);
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      clearTimeout(timeout);
      socket.off('data', onData);
      socket.off('error', onError);
    };

    socket.on('data', onData);
    socket.on('error', onError);
    socket.write(
      `GET ${url.pathname} HTTP/1.1\r\n` +
      `Host: ${url.host}\r\n` +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Key: ${key}\r\n` +
      'Sec-WebSocket-Version: 13\r\n' +
      '\r\n',
    );
  });
}

async function stats(base: string) {
  return (await (await fetch(`${base}/api/realtime/stats`)).json()) as {
    ws: { active: number; dropped: number; backpressured: number; rejected: number; maxPayloadBytes: number; backpressureLimitBytes: number; scope: string };
    sse: { active: number; aborted: number; closed: number; cleanupCount: number; scope: string };
  };
}

describe('US3 — WebSocket Echo, Broadcast & Slow-Consumer Backpressure', () => {
  test('echo and broadcast with sender metadata to two connected clients', async () => {
    const { rt, wsUrl, base } = await startRuntime();
    const a = await openWs(wsUrl);
    const b = await openWs(wsUrl);
    try {
      expect((await stats(base)).ws.active).toBe(2);
      const echoA = nextMessage(a);
      const broadcastB = nextMessage(b);
      a.send('hello-us3');
      expect(JSON.parse(await echoA)).toEqual({
        type: 'echo', senderId: expect.any(Number), payload: 'hello-us3',
      });
      expect(JSON.parse(await broadcastB)).toEqual({
        type: 'broadcast', senderId: expect.any(Number), payload: 'hello-us3',
      });
    } finally {
      a.close(); b.close();
      await rt.stop();
    }
    // After shutdown/close, registry is empty (also verified below).
  });

  test('malformed JSON and oversized payload are rejected cleanly without crashing', async () => {
    const { rt, wsUrl, base } = await startRuntime();
    const ws = await openWs(wsUrl);
    try {
      const err1 = nextMessage(ws);
      ws.send('{not-json');
      expect(JSON.parse(await err1).error.code).toBe('INVALID_JSON');

      const err2 = nextMessage(ws);
      ws.send('x'.repeat(70 * 1024)); // > 64 KiB MAX_WS_PAYLOAD_BYTES
      expect(JSON.parse(await err2).error.code).toBe('PAYLOAD_TOO_LARGE');

      const s = await stats(base);
      expect(s.ws.rejected).toBeGreaterThanOrEqual(2);
      expect(s.ws.active).toBe(1);
      // Server still healthy after rejections.
      expect((await fetch(`${base}/api/health`)).status).toBe(200);
    } finally {
      ws.close();
      await rt.stop();
    }
  });

  test('slow-consumer backpressure: bounded buffered amount, drop policy, 0 uncaught exceptions', async () => {
    const { rt, wsUrl, base } = await startRuntime();
    const fast = await openWs(wsUrl);
    // Slow consumer: raw TCP socket paused right after the 101 handshake, so
    // nothing is read from the kernel buffer at all.
    const slow = await openPausedRawWs(wsUrl);

    const uncaught: unknown[] = [];
    const onUncaught = (err: unknown) => uncaught.push(err);
    process.on('uncaughtException', onUncaught);

    try {
      // 32 KiB/frame × up to 512 frames ≈ 16 MiB: enough to fill the TCP
      // loopback kernel buffer on both macOS and Linux (ubuntu-latest), while
      // staying under MAX_WS_PAYLOAD_BYTES (64 KiB). Stop as soon as the server
      // reports backpressure/drops or closes the slow socket with 1013.
      const maxFrames = 512;
      const payload = 'B'.repeat(32 * 1024);
      expect(payload.length).toBeLessThan(MAX_WS_PAYLOAD_BYTES);
      let slowClosed = false;
      slow.on('close', () => { slowClosed = true; });

      // Keep the fast client drained so it does not become slow itself.
      let backpressured = false;
      const drainFast = (async () => {
        while (!backpressured && fast.readyState === WebSocket.OPEN) {
          try { await nextMessage(fast, 500); }
          catch { return; }
        }
      })();

      for (let i = 0; i < maxFrames && !backpressured && !slowClosed; i++) {
        if (fast.readyState !== WebSocket.OPEN) break;
        fast.send(payload);
        if (i % 8 === 0) {
          const s = await stats(base);
          if (s.ws.dropped + s.ws.backpressured > 0) backpressured = true;
        }
      }
      // Give the server a short window to observe buffered amount / close 1013.
      const deadline = Date.now() + 4000;
      while (!backpressured && Date.now() < deadline) {
        const s = await stats(base);
        if (s.ws.dropped + s.ws.backpressured > 0) { backpressured = true; break; }
        if (slowClosed) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      await Promise.race([drainFast, new Promise((r) => setTimeout(r, 100))]);

      const s = await stats(base);
      expect(s.ws.backpressureLimitBytes).toBe(64 * 1024);
      expect(s.ws.maxPayloadBytes).toBe(64 * 1024);
      expect(s.ws.dropped + s.ws.backpressured).toBeGreaterThan(0);
      expect(uncaught).toEqual([]);
      expect(process.memoryUsage().rss).toBeLessThan(512 * 1024 * 1024);
    } finally {
      process.off('uncaughtException', onUncaught);
      fast.close(); slow.destroy();
      await rt.stop();
    }
  });

  test('mid-broadcast disconnect removes subscriber from registry', async () => {
    const { rt, wsUrl, base } = await startRuntime();
    const a = await openWs(wsUrl);
    const b = await openWs(wsUrl);
    await new Promise((r) => setTimeout(r, 50));
    expect((await stats(base)).ws.active).toBe(2);
    b.close();
    await new Promise((r) => setTimeout(r, 100));
    expect((await stats(base)).ws.active).toBe(1);
    const echo = nextMessage(a);
    a.send('after-disconnect');
    expect(JSON.parse(await echo).payload).toBe('after-disconnect');
    a.close();
    await new Promise((r) => setTimeout(r, 80));
    expect((await stats(base)).ws.active).toBe(0);
    await rt.stop();
  });
});

describe('US4 — SSE Stream with Client Abort Cancellation', () => {
  async function readEvents(url: string, maxEvents: number, signal?: AbortSignal): Promise<string[]> {
    const res = await fetch(url, { signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const events: string[] = [];
    try {
      while (events.length < maxEvents) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n\n');
        buf = parts.pop()!;
        events.push(...parts.filter(Boolean));
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return events;
  }

  test('ordered SSE events with id:/data: framing and text/event-stream', async () => {
    const { rt, sseUrl } = await startRuntime();
    try {
      const events = await readEvents(sseUrl, 4);
      expect(events.length).toBeGreaterThanOrEqual(4);
      const parsed = events.slice(0, 4).map((e) => ({
        id: Number(e.match(/^id: (\d+)$/m)?.[1]),
        data: JSON.parse(e.match(/^data: (.+)$/m)?.[1]!),
      }));
      for (let i = 0; i < parsed.length; i++) {
        expect(parsed[i]!.id).toBe(i);
        expect(parsed[i]!.data.sequence).toBe(i);
        expect(typeof parsed[i]!.data.timestamp).toBe('string');
      }
    } finally {
      await rt.stop();
    }
  });

  test('client AbortController.abort() terminates producer and cleanup counter increments exactly once', async () => {
    const { rt, sseUrl, base } = await startRuntime();
    const controller = new AbortController();
    try {
      // Open stream and read 3 events WITHOUT cancelling the reader; server
      // producer remains active until the client aborts the HTTP request.
      const res = await fetch(sseUrl, { signal: controller.signal });
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      const reader = res.body!.getReader();
      let buf = '';
      let seen = 0;
      while (seen < 3) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += new TextDecoder().decode(value);
        const parts = buf.split('\n\n');
        buf = parts.pop()!;
        seen += parts.filter(Boolean).length;
      }
      const before = await stats(base);
      expect(before.sse.active).toBe(1);
      expect(before.sse.cleanupCount).toBe(0);

      controller.abort();
      const deadline = Date.now() + 2000;
      let after = before;
      while (Date.now() < deadline) {
        after = await stats(base);
        if (after.sse.active === 0) break;
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(after.sse.active).toBe(0);
      expect(after.sse.aborted).toBe(1);
      expect(after.sse.cleanupCount).toBe(1);
      await new Promise((r) => setTimeout(r, 60));
      expect((await stats(base)).sse.cleanupCount).toBe(1); // exactly once
    } finally {
      controller.abort();
      await rt.stop();
    }
  });

  test('graceful shutdown closes active SSE streams deterministically', async () => {
    const { rt, sseUrl, base } = await startRuntime();
    const controller = new AbortController();
    const open = fetch(sseUrl, { signal: controller.signal });
    const reader = (await open).body!.getReader();
    await reader.read(); // ensure producer is active
    expect((await stats(base)).sse.active).toBe(1);

    await rt.stop();
    controller.abort();
    expect(rt.activeSse.active).toBe(0);
    expect(rt.activeWs.active).toBe(0);
  });
});
