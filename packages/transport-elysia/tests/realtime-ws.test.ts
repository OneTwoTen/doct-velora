import { describe, expect, test } from 'bun:test';
import { loadConfig } from '@doct-velora/core';
import {
  createApp,
  createChannelMetrics,
  defineWsChannel,
  registerWsChannel,
  sendWithBackpressure,
} from '../src/index';
import type { BackpressureSocket, SocketBackpressureState } from '../src/index';

const testConfig = loadConfig({
  name: '@doct-velora/transport-elysia-ws-test',
  rootDir: import.meta.dir,
  routeGlob: 'none',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

function waitForClose(ws: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve) => {
    if (ws.readyState === WebSocket.CLOSED) {
      resolve({ code: 1006, reason: '' });
      return;
    }
    ws.addEventListener('close', (ev) => resolve({ code: ev.code, reason: ev.reason }), { once: true });
  });
}

function waitForMessage(ws: WebSocket): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS message timeout')), 2_000);
    ws.addEventListener(
      'message',
      (ev) => {
        clearTimeout(timer);
        resolve(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data as ArrayBuffer));
      },
      { once: true },
    );
  });
}

describe('Gate D — US1/US2 WebSocket Channel (T9 & T10)', () => {
  test('rejects non-local delivery mode at definition time (Principle II)', () => {
    expect(() =>
      defineWsChannel({
        path: '/ws/dist',
        // @ts-expect-error deliberate invalid delivery mode for fail-closed test
        delivery: 'distributed',
        onMessage: () => {},
      }),
    ).toThrow(/VELORA_CONFIG_INVALID/);
  });

  test('T9: rejects unauthorized ws.open with 1008 and structured VELORA_POLICY_DENIED (0 leaks)', async () => {
    const app = createApp({
      config: testConfig,
      policy: ({ principal, policy }) =>
        principal !== null && (policy === 'authenticated' || principal.roles.includes(policy)),
    });

    const channel = registerWsChannel<{ text: string }>(app, {
      path: '/ws/chat',
      delivery: 'local',
      policy: 'chat:write',
      resolvePrincipal(request) {
        const url = new URL(request.url);
        const token = url.searchParams.get('token');
        if (token === 'reader') {
          return { id: 'u1', roles: ['chat:read'] };
        }
        if (token === 'writer') {
          return { id: 'u2', roles: ['chat:write'] };
        }
        return null;
      },
      validateMessage(raw) {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (obj && typeof obj === 'object' && typeof (obj as { text?: unknown }).text === 'string') {
          return { ok: true, value: { text: (obj as { text: string }).text } };
        }
        return { ok: false, message: 'Expected { text: string }' };
      },
      onMessage(msg, ctx) {
        ctx.send(JSON.stringify({ type: 'echo', text: msg.text, user: ctx.principal?.id }));
      },
    });

    const server = await app.listen({ port: 0, hostname: '127.0.0.1' });
    try {
      // Unauthenticated
      const wsNoAuth = new WebSocket(`ws://127.0.0.1:${server.port}/ws/chat`);
      const noAuthMsgPromise = waitForMessage(wsNoAuth);
      const noAuthClosePromise = waitForClose(wsNoAuth);
      const noAuthMsg = JSON.parse(await noAuthMsgPromise);
      const noAuthClose = await noAuthClosePromise;
      expect(noAuthMsg.code).toBe('VELORA_POLICY_DENIED');
      expect(JSON.stringify(noAuthMsg)).not.toMatch(/stack|secret|token/i);
      expect(noAuthClose.code).toBe(1008);

      // Authenticated but wrong role
      const wsForbidden = new WebSocket(`ws://127.0.0.1:${server.port}/ws/chat?token=reader`);
      const forbiddenMsgPromise = waitForMessage(wsForbidden);
      const forbiddenClosePromise = waitForClose(wsForbidden);
      const forbiddenMsg = JSON.parse(await forbiddenMsgPromise);
      const forbiddenClose = await forbiddenClosePromise;
      expect(forbiddenMsg.code).toBe('VELORA_POLICY_DENIED');
      expect(forbiddenClose.code).toBe(1008);
      expect(channel.metrics.policyDenials).toBe(2);

      // Authorized: invalid message returns VELORA_SCHEMA_INVALID without closing
      const wsOk = new WebSocket(`ws://127.0.0.1:${server.port}/ws/chat?token=writer`);
      await new Promise<void>((resolve) => wsOk.addEventListener('open', () => resolve(), { once: true }));

      const badMsgPromise = waitForMessage(wsOk);
      wsOk.send(JSON.stringify({ wrong: 123 }));
      const badMsg = JSON.parse(await badMsgPromise);
      expect(badMsg.code).toBe('VELORA_SCHEMA_INVALID');
      expect(channel.metrics.schemaErrors).toBe(1);

      // Connection remains alive for valid messages
      const goodMsgPromise = waitForMessage(wsOk);
      wsOk.send(JSON.stringify({ text: 'hello velora' }));
      const goodMsg = JSON.parse(await goodMsgPromise);
      expect(goodMsg).toEqual({ type: 'echo', text: 'hello velora', user: 'u2' });

      wsOk.close(1000, 'done');
      await waitForClose(wsOk);
    } finally {
      await server.stop();
    }
  });

  test('T10: bounded backpressure drops, pauses, resets on drain, and closes with 1013 at limit', () => {
    let buffered = 0;
    let sendReturn = 1;
    let paused = 0;
    let closedWith: { code?: number; reason?: string } = {};
    const events: string[] = [];

    const socket: BackpressureSocket = {
      send() {
        return sendReturn;
      },
      close(code, reason) {
        closedWith = { code, reason };
      },
      getBufferedAmount() {
        return buffered;
      },
      pause() {
        paused += 1;
      },
    };

    const policy = {
      maxPayloadLength: 1024,
      backpressureLimit: 100,
      maxConsecutiveDrops: 3,
      drainTimeoutMs: 500,
    };
    const state: SocketBackpressureState = { consecutiveDrops: 0, paused: false, closed: false };
    const metrics = createChannelMetrics();

    // Healthy send
    expect(sendWithBackpressure(socket, 'ok', policy, state, metrics)).toBe('sent');
    expect(metrics.sent).toBe(1);

    // Buffered over limit triggers drop + pause
    buffered = 250;
    expect(sendWithBackpressure(socket, 'drop-1', policy, state, metrics)).toBe('dropped');
    expect(sendWithBackpressure(socket, 'drop-2', policy, state, metrics)).toBe('dropped');
    expect(metrics.dropped).toBe(2);
    expect(metrics.backpressured).toBe(2);
    expect(metrics.maxBufferedBytes).toBe(250);
    expect(paused).toBe(1);

    // Simulate drain recovery resetting consecutiveDrops
    buffered = 0;
    state.consecutiveDrops = 0;
    state.paused = false;
    metrics.drainCount += 1;
    expect(sendWithBackpressure(socket, 'recovered', policy, state, metrics)).toBe('sent');
    expect(metrics.sent).toBe(2);

    // send() returning <= 0 triggers consecutive drops until close(1013)
    sendReturn = -1;
    expect(sendWithBackpressure(socket, 'bp-1', policy, state, metrics)).toBe('dropped');
    expect(sendWithBackpressure(socket, 'bp-2', policy, state, metrics)).toBe('dropped');
    const finalOutcome = sendWithBackpressure(socket, 'bp-3', policy, state, metrics, (ev) => {
      events.push(ev.code);
    });
    expect(finalOutcome).toBe('closed_timeout');
    expect(closedWith.code).toBe(1013);
    expect(events).toEqual(['VELORA_BACKPRESSURE_TIMEOUT']);
    expect(metrics.backpressureTimeouts).toBe(1);
    expect(sendWithBackpressure(socket, 'after-close', policy, state, metrics)).toBe('already_closed');
  });

  test('V01: shared policy hook is authoritative for authenticated WS and null denies', async () => {
    const app = createApp({
      config: testConfig,
      policy: ({ principal }) => principal !== null && principal.id === 'allowed',
    });
    registerWsChannel(app, {
      path: '/ws/auth-check',
      delivery: 'local',
      policy: 'authenticated',
      resolvePrincipal(request) {
        const token = new URL(request.url).searchParams.get('token');
        if (token === 'allowed') return { id: 'allowed', roles: [] };
        if (token === 'blocked') return { id: 'blocked', roles: ['admin'] };
        return null;
      },
      onMessage(msg, ctx) {
        ctx.send(JSON.stringify({ ok: msg }));
      },
    });

    const server = await app.listen({ port: 0, hostname: '127.0.0.1' });
    try {
      const anonymous = new WebSocket(`ws://127.0.0.1:${server.port}/ws/auth-check`);
      const anonMsg = JSON.parse(await waitForMessage(anonymous));
      expect(anonMsg.code).toBe('VELORA_POLICY_DENIED');
      expect(anonMsg.message).toContain('Authentication is required');
      expect((await waitForClose(anonymous)).code).toBe(1008);

      const blocked = new WebSocket(`ws://127.0.0.1:${server.port}/ws/auth-check?token=blocked`);
      const blockedMsg = JSON.parse(await waitForMessage(blocked));
      expect(blockedMsg.code).toBe('VELORA_POLICY_DENIED');
      expect(blockedMsg.message).toContain('lacks the required policy');
      expect((await waitForClose(blocked)).code).toBe(1008);

      const allowed = new WebSocket(`ws://127.0.0.1:${server.port}/ws/auth-check?token=allowed`);
      await new Promise<void>((resolve) => allowed.addEventListener('open', () => resolve(), { once: true }));
      const echoPromise = waitForMessage(allowed);
      allowed.send('ping');
      expect(JSON.parse(await echoPromise)).toEqual({ ok: 'ping' });
      allowed.close(1000, 'done');
      await waitForClose(allowed);
    } finally {
      await server.stop();
    }
  });
});
