import { evaluatePolicy } from '@doct-velora/core';
import { policyDenial } from './auth-policy';
import type { PolicyHook, Principal } from './auth-policy';
import type { VeloraApp } from './app';

export type RealtimeDeliveryMode = 'local';

export interface BackpressurePolicy {
  readonly maxPayloadLength: number;
  readonly backpressureLimit: number;
  readonly maxConsecutiveDrops: number;
  readonly drainTimeoutMs: number;
}

export const DEFAULT_BACKPRESSURE_POLICY: Readonly<BackpressurePolicy> = Object.freeze({
  maxPayloadLength: 65_536,
  backpressureLimit: 65_536,
  maxConsecutiveDrops: 8,
  drainTimeoutMs: 2_000,
});

export interface ChannelMetrics {
  sent: number;
  dropped: number;
  backpressured: number;
  drainCount: number;
  maxBufferedBytes: number;
  pausedCount: number;
  schemaErrors: number;
  policyDenials: number;
  backpressureTimeouts: number;
  activeConnections: number;
}

export function createChannelMetrics(): ChannelMetrics {
  return {
    sent: 0,
    dropped: 0,
    backpressured: 0,
    drainCount: 0,
    maxBufferedBytes: 0,
    pausedCount: 0,
    schemaErrors: 0,
    policyDenials: 0,
    backpressureTimeouts: 0,
    activeConnections: 0,
  };
}

export interface SocketBackpressureState {
  consecutiveDrops: number;
  paused: boolean;
  closed: boolean;
}

export interface BackpressureSocket {
  send(data: string | Uint8Array): number;
  close(code?: number, reason?: string): void;
  getBufferedAmount(): number;
  pause?(): void;
  resume?(): void;
}

export type BackpressureSendOutcome = 'sent' | 'dropped' | 'closed_timeout' | 'already_closed';

export interface BackpressureTimeoutEvent {
  readonly code: 'VELORA_BACKPRESSURE_TIMEOUT';
  readonly bufferedBytes: number;
  readonly consecutiveDrops: number;
  readonly limitBytes: number;
}

/**
 * Send a payload over a WebSocket using bounded backpressure enforcement.
 * Drops frames when buffered bytes exceed `backpressureLimit` or `send()` returns <= 0,
 * pauses the consumer when supported, and closes with code 1013 once `maxConsecutiveDrops` is hit.
 */
export function sendWithBackpressure(
  socket: BackpressureSocket,
  payload: string | Uint8Array,
  policy: BackpressurePolicy,
  state: SocketBackpressureState,
  metrics: ChannelMetrics,
  onTimeout?: (event: BackpressureTimeoutEvent) => void,
): BackpressureSendOutcome {
  if (state.closed) {
    return 'already_closed';
  }

  const bufferedBefore = Math.max(0, socket.getBufferedAmount());
  if (bufferedBefore > metrics.maxBufferedBytes) {
    metrics.maxBufferedBytes = bufferedBefore;
  }

  if (bufferedBefore > policy.backpressureLimit) {
    return handleDrop(socket, bufferedBefore, policy, state, metrics, onTimeout);
  }

  const sendResult = socket.send(payload);
  const bufferedAfter = Math.max(0, socket.getBufferedAmount());
  if (bufferedAfter > metrics.maxBufferedBytes) {
    metrics.maxBufferedBytes = bufferedAfter;
  }

  if (sendResult <= 0) {
    return handleDrop(socket, Math.max(bufferedBefore, bufferedAfter), policy, state, metrics, onTimeout);
  }

  state.consecutiveDrops = 0;
  metrics.sent += 1;
  return 'sent';
}

function handleDrop(
  socket: BackpressureSocket,
  bufferedBytes: number,
  policy: BackpressurePolicy,
  state: SocketBackpressureState,
  metrics: ChannelMetrics,
  onTimeout?: (event: BackpressureTimeoutEvent) => void,
): BackpressureSendOutcome {
  metrics.dropped += 1;
  metrics.backpressured += 1;
  state.consecutiveDrops += 1;

  if (!state.paused && typeof socket.pause === 'function') {
    socket.pause();
    state.paused = true;
    metrics.pausedCount += 1;
  }

  if (state.consecutiveDrops >= policy.maxConsecutiveDrops) {
    state.closed = true;
    metrics.backpressureTimeouts += 1;
    onTimeout?.({
      code: 'VELORA_BACKPRESSURE_TIMEOUT',
      bufferedBytes,
      consecutiveDrops: state.consecutiveDrops,
      limitBytes: policy.backpressureLimit,
    });
    socket.close(1013, 'VELORA_BACKPRESSURE_TIMEOUT');
    return 'closed_timeout';
  }

  return 'dropped';
}

export interface TrackedWsClient {
  close(code: number, reason: string): void;
  readonly closedPromise?: Promise<void>;
}

export interface TrackedSseClient {
  abort(): void;
  readonly cleanupPromise?: Promise<void>;
}

export interface ShutdownOptions {
  readonly timeoutMs?: number;
}

export interface ShutdownReport {
  readonly drainedWs: number;
  readonly drainedSse: number;
  readonly forcedClose: boolean;
  readonly durationMs: number;
}

/**
 * Per-app realtime connection tracker for deterministic graceful shutdown draining.
 * Zero global mutable state (Constitution Principle VI).
 */
export class RealtimeRegistry {
  private readonly wsClients = new Set<TrackedWsClient>();
  private readonly sseClients = new Set<TrackedSseClient>();
  private draining = false;

  isDraining(): boolean {
    return this.draining;
  }

  markDraining(): void {
    this.draining = true;
  }

  activeCounts(): { readonly ws: number; readonly sse: number } {
    return { ws: this.wsClients.size, sse: this.sseClients.size };
  }

  trackWs(client: TrackedWsClient): () => void {
    this.wsClients.add(client);
    return () => {
      this.wsClients.delete(client);
    };
  }

  trackSse(client: TrackedSseClient): () => void {
    this.sseClients.add(client);
    return () => {
      this.sseClients.delete(client);
    };
  }

  async drain(timeoutMs = 5_000): Promise<ShutdownReport> {
    const start = performance.now();
    this.draining = true;

    const wsSnapshot = Array.from(this.wsClients);
    const sseSnapshot = Array.from(this.sseClients);

    const pending: Promise<void>[] = [];

    for (const client of wsSnapshot) {
      try {
        client.close(1001, 'Server shutting down');
      } catch {
        // Ignore already-closed sockets during shutdown.
      }
      if (client.closedPromise !== undefined) {
        pending.push(client.closedPromise.catch(() => {}));
      }
    }

    for (const client of sseSnapshot) {
      try {
        client.abort();
      } catch {
        // Ignore already-aborted streams during shutdown.
      }
      if (client.cleanupPromise !== undefined) {
        pending.push(client.cleanupPromise.catch(() => {}));
      }
    }

    let forcedClose = false;
    if (pending.length > 0) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), Math.max(1, timeoutMs));
      });
      const result = await Promise.race([
        Promise.allSettled(pending).then(() => 'done' as const),
        timeoutPromise,
      ]);
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      if (result === 'timeout') {
        forcedClose = true;
      }
    }

    this.wsClients.clear();
    this.sseClients.clear();

    return {
      drainedWs: wsSnapshot.length,
      drainedSse: sseSnapshot.length,
      forcedClose,
      durationMs: Number((performance.now() - start).toFixed(3)),
    };
  }
}

export type MessageValidationResult<TMessage> =
  | { readonly ok: true; readonly value: TMessage }
  | { readonly ok: false; readonly message?: string; readonly hint?: string };

export interface WsChannelContext<TMessage> {
  readonly socket: BackpressureSocket;
  readonly principal: Readonly<Principal> | null;
  readonly state: SocketBackpressureState;
  readonly metrics: ChannelMetrics;
  readonly policy: Readonly<BackpressurePolicy>;
  send(payload: string | Uint8Array): BackpressureSendOutcome;
  readonly _type?: TMessage;
}

export interface WsChannelDefinition<TMessage = unknown> {
  readonly path: string;
  readonly delivery: RealtimeDeliveryMode;
  readonly policy?: 'public' | 'authenticated' | (string & {});
  readonly policyHook?: PolicyHook;
  readonly backpressure?: Partial<BackpressurePolicy>;
  readonly resolvePrincipal?: (request: Request) => Readonly<Principal> | null | Promise<Readonly<Principal> | null>;
  readonly validateMessage?: (raw: unknown) => MessageValidationResult<TMessage>;
  readonly onOpen?: (ctx: WsChannelContext<TMessage>) => void | Promise<void>;
  readonly onMessage: (message: TMessage, ctx: WsChannelContext<TMessage>) => void | Promise<void>;
  readonly onDrain?: (ctx: WsChannelContext<TMessage>) => void;
  readonly onClose?: (ctx: WsChannelContext<TMessage>, code: number, reason: string) => void;
  readonly onBackpressureTimeout?: (event: BackpressureTimeoutEvent) => void;
}

export interface RegisteredWsChannel {
  readonly path: string;
  readonly delivery: RealtimeDeliveryMode;
  readonly policy: Readonly<BackpressurePolicy>;
  readonly metrics: ChannelMetrics;
}

function assertLocalDelivery(delivery: string, kind: 'WS' | 'SSE', path: string): asserts delivery is 'local' {
  if (delivery !== 'local') {
    const err = new Error(
      `VELORA_CONFIG_INVALID: ${kind} channel "${path}" must declare delivery: 'local' (got "${delivery}"). Silent promotion to distributed behavior is forbidden.`,
    );
    (err as Error & { code?: string }).code = 'VELORA_CONFIG_INVALID';
    throw err;
  }
}

export function defineWsChannel<TMessage = unknown>(
  definition: WsChannelDefinition<TMessage>,
): WsChannelDefinition<TMessage> {
  assertLocalDelivery(definition.delivery, 'WS', definition.path);
  return definition;
}

interface ElysiaWsLike {
  send(data: string | Uint8Array): number;
  close(code?: number, reason?: string): void;
  data?: {
    request?: Request;
    headers?: Record<string, string | undefined>;
    query?: Record<string, string | undefined>;
  };
  raw?: {
    getBufferedAmount?: () => number;
    pause?: () => void;
    resume?: () => void;
  };
  subscribe?: (topic: string) => void;
  unsubscribe?: (topic: string) => void;
  publish?: (topic: string, data: string | Uint8Array) => number;
}

function adaptBackpressureSocket(ws: ElysiaWsLike): BackpressureSocket {
  return {
    send(data: string | Uint8Array): number {
      return ws.send(data);
    },
    close(code?: number, reason?: string): void {
      ws.close(code, reason);
    },
    getBufferedAmount(): number {
      if (typeof ws.raw?.getBufferedAmount === 'function') {
        return ws.raw.getBufferedAmount();
      }
      return 0;
    },
    ...(typeof ws.raw?.pause === 'function' ? { pause: () => ws.raw!.pause!() } : {}),
    ...(typeof ws.raw?.resume === 'function' ? { resume: () => ws.raw!.resume!() } : {}),
  };
}

function drainingResponse(): Response {
  return new Response(
    JSON.stringify({
      code: 'VELORA_SERVICE_UNAVAILABLE',
      message: 'Server is draining for shutdown.',
    }),
    {
      status: 503,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'retry-after': '1',
      },
    },
  );
}

/**
 * Register a hardened WebSocket channel on a VeloraApp using Elysia native `.ws()`.
 * Enforces explicit local delivery, draining 503 rejection, ws.open policy check,
 * message schema validation, bounded backpressure, and graceful shutdown tracking.
 */
export function registerWsChannel<TMessage = unknown>(
  app: VeloraApp,
  definition: WsChannelDefinition<TMessage>,
): RegisteredWsChannel {
  assertLocalDelivery(definition.delivery, 'WS', definition.path);

  const policy: Readonly<BackpressurePolicy> = Object.freeze({
    ...DEFAULT_BACKPRESSURE_POLICY,
    ...(definition.backpressure ?? {}),
  });
  const metrics = createChannelMetrics();
  const routePolicy = definition.policy ?? 'public';
  const hook: PolicyHook | undefined = definition.policyHook ?? app.authPolicy[0];

  interface ConnRecord {
    readonly ctx: WsChannelContext<TMessage>;
    readonly unregister: () => void;
    readonly resolveClosed: () => void;
    readonly closedPromise: Promise<void>;
    closedOnce: boolean;
    authorized: boolean;
  }

  const connections = new WeakMap<object, ConnRecord>();
  const getSocketKey = (ws: ElysiaWsLike): object => (ws.raw as object | undefined) ?? (ws as object);

  const rejectDrainingOpen = (socket: BackpressureSocket, state: SocketBackpressureState): void => {
    state.closed = true;
    socket.send(
      JSON.stringify({
        type: 'error',
        code: 'VELORA_SERVICE_UNAVAILABLE',
        message: 'Server is draining for shutdown.',
      }),
    );
    socket.close(1001, 'Server shutting down');
  };

  const finalize = (ws: ElysiaWsLike, code: number, reason: string): void => {
    const rec = connections.get(getSocketKey(ws));
    if (rec === undefined || rec.closedOnce) {
      return;
    }
    rec.closedOnce = true;
    rec.ctx.state.closed = true;
    rec.unregister();
    metrics.activeConnections = Math.max(0, metrics.activeConnections - 1);
    if (rec.authorized) {
      definition.onClose?.(rec.ctx, code, reason);
    }
    rec.resolveClosed();
  };

  app.elysia.ws(definition.path, {
    maxPayloadLength: policy.maxPayloadLength,
    backpressureLimit: policy.backpressureLimit,
    closeOnBackpressureLimit: false,
    beforeHandle() {
      if (app.realtime.isDraining()) {
        return drainingResponse();
      }
    },
    async open(rawWs) {
      const ws = rawWs as unknown as ElysiaWsLike;
      const socket = adaptBackpressureSocket(ws);
      const state: SocketBackpressureState = {
        consecutiveDrops: 0,
        paused: false,
        closed: false,
      };

      if (app.realtime.isDraining()) {
        rejectDrainingOpen(socket, state);
        return;
      }

      const request =
        ws.data?.request ??
        new Request(`http://localhost${definition.path}`, {
          headers: (ws.data?.headers as Record<string, string>) ?? {},
        });

      // Principal resolution failures must never escape as unstructured errors;
      // protected channels fall through to the shared evaluator's null-deny 401.
      let principal: Readonly<Principal> | null = null;
      if (definition.resolvePrincipal !== undefined) {
        try {
          principal = await definition.resolvePrincipal(request);
        } catch {
          principal = null;
        }
      }

      let resolveClosed!: () => void;
      const closedPromise = new Promise<void>((resolve) => {
        resolveClosed = resolve;
      });

      const ctx: WsChannelContext<TMessage> = {
        socket,
        principal,
        state,
        metrics,
        policy,
        send(payload: string | Uint8Array): BackpressureSendOutcome {
          return sendWithBackpressure(
            socket,
            payload,
            policy,
            state,
            metrics,
            definition.onBackpressureTimeout,
          );
        },
      };

      if (routePolicy !== 'public') {
        const decision = await evaluatePolicy({ principal, policy: routePolicy, request, policyHook: hook, requireHookForRole: true });
        if (!decision.allowed) {
          const status: 401 | 403 = decision.status;
          metrics.policyDenials += 1;
          socket.send(JSON.stringify({ type: 'error', ...policyDenial(status) }));
          state.closed = true;
          socket.close(1008, 'VELORA_POLICY_DENIED');
          resolveClosed();
          return;
        }
      }

      // Re-check draining after async principal/policy resolution to avoid registering post-drain.
      if (app.realtime.isDraining()) {
        rejectDrainingOpen(socket, state);
        resolveClosed();
        return;
      }

      const unregister = app.realtime.trackWs({
        close(code: number, reason: string) {
          if (!state.closed) {
            state.closed = true;
            socket.close(code, reason);
          }
        },
        closedPromise,
      });

      connections.set(getSocketKey(ws), {
        ctx,
        unregister,
        resolveClosed,
        closedPromise,
        closedOnce: false,
        authorized: true,
      });
      metrics.activeConnections += 1;
      await definition.onOpen?.(ctx);
    },
    async message(rawWs, rawMessage) {
      const ws = rawWs as unknown as ElysiaWsLike;
      const rec = connections.get(getSocketKey(ws));
      if (rec === undefined || !rec.authorized || rec.ctx.state.closed) {
        return;
      }

      let parsed: TMessage;
      if (definition.validateMessage !== undefined) {
        let validation: MessageValidationResult<TMessage> | null = null;
        try {
          validation = definition.validateMessage(rawMessage);
        } catch {
          validation = null;
        }
        if (validation === null || !validation.ok) {
          metrics.schemaErrors += 1;
          rec.ctx.send(
            JSON.stringify({
              type: 'error',
              code: 'VELORA_SCHEMA_INVALID',
              message: validation?.message ?? 'Message payload failed schema validation.',
              hint: validation?.hint ?? 'Align payload with the channel schema contract.',
            }),
          );
          return;
        }
        parsed = validation.value;
      } else {
        parsed = rawMessage as TMessage;
      }

      await definition.onMessage(parsed, rec.ctx);
    },
    drain(rawWs) {
      const ws = rawWs as unknown as ElysiaWsLike;
      const rec = connections.get(getSocketKey(ws));
      if (rec === undefined || rec.ctx.state.closed) {
        return;
      }
      rec.ctx.state.consecutiveDrops = 0;
      if (rec.ctx.state.paused && typeof rec.ctx.socket.resume === 'function') {
        rec.ctx.socket.resume();
      }
      rec.ctx.state.paused = false;
      metrics.drainCount += 1;
      definition.onDrain?.(rec.ctx);
    },
    close(rawWs, code, reason) {
      finalize(rawWs as unknown as ElysiaWsLike, code, reason);
    },
  });

  return {
    path: definition.path,
    delivery: definition.delivery,
    policy,
    metrics,
  };
}

export interface SseEvent {
  readonly event?: string;
  readonly id?: string;
  readonly data: string;
}

export interface SseChannelContext {
  readonly request: Request;
  readonly principal: Readonly<Principal> | null;
  readonly signal: AbortSignal;
  send(event: SseEvent): boolean;
  close(): void;
}

export interface SseChannelDefinition {
  readonly path: string;
  readonly delivery: RealtimeDeliveryMode;
  readonly policy?: 'public' | 'authenticated' | (string & {});
  readonly policyHook?: PolicyHook;
  readonly resolvePrincipal?: (request: Request) => Readonly<Principal> | null | Promise<Readonly<Principal> | null>;
  readonly onSubscribe: (ctx: SseChannelContext) => (() => void | Promise<void>) | void | Promise<(() => void | Promise<void>) | void>;
}

export interface SseChannelMetrics {
  activeStreams: number;
  eventsSent: number;
  cleanupCalls: number;
  policyDenials: number;
  drainingRejections: number;
}

export interface RegisteredSseChannel {
  readonly path: string;
  readonly delivery: RealtimeDeliveryMode;
  readonly metrics: SseChannelMetrics;
}

export function defineSseChannel(definition: SseChannelDefinition): SseChannelDefinition {
  assertLocalDelivery(definition.delivery, 'SSE', definition.path);
  return definition;
}

export function formatSseEvent(event: SseEvent): string {
  let out = '';
  if (event.id !== undefined) {
    out += `id: ${event.id.replace(/[\r\n]/g, '')}\n`;
  }
  if (event.event !== undefined) {
    out += `event: ${event.event.replace(/[\r\n]/g, '')}\n`;
  }
  if (event.data.indexOf('\n') === -1 && event.data.indexOf('\r') === -1) {
    return `${out}data: ${event.data}\n\n`;
  }
  const lines = event.data.split(/\r\n|\r|\n/);
  for (const line of lines) {
    out += `data: ${line}\n`;
  }
  return `${out}\n`;
}

/**
 * Register a hardened SSE channel on a VeloraApp using Web standard ReadableStream.
 * Enforces explicit local delivery, pre-stream policy check (401/403 JSON),
 * draining rejection (503), and exact-once AbortSignal cleanup.
 */
export function registerSseChannel(
  app: VeloraApp,
  definition: SseChannelDefinition,
): RegisteredSseChannel {
  assertLocalDelivery(definition.delivery, 'SSE', definition.path);

  const metrics: SseChannelMetrics = {
    activeStreams: 0,
    eventsSent: 0,
    cleanupCalls: 0,
    policyDenials: 0,
    drainingRejections: 0,
  };
  const routePolicy = definition.policy ?? 'public';
  const hook: PolicyHook | undefined = definition.policyHook ?? app.authPolicy[0];
  const encoder = new TextEncoder();

  app.elysia.get(definition.path, async ({ request }) => {
    if (app.realtime.isDraining()) {
      metrics.drainingRejections += 1;
      return drainingResponse();
    }

    // Principal resolution failures normalize to anonymous: protected channels get
    // the shared evaluator's generic 401 VELORA_POLICY_DENIED; public streams proceed.
    let principal: Readonly<Principal> | null = null;
    if (definition.resolvePrincipal !== undefined) {
      try {
        principal = await definition.resolvePrincipal(request);
      } catch {
        principal = null;
      }
    }

    if (routePolicy !== 'public') {
      const decision = await evaluatePolicy({ principal, policy: routePolicy, request, policyHook: hook, requireHookForRole: true });
      if (!decision.allowed) {
        const status: 401 | 403 = decision.status;
        metrics.policyDenials += 1;
        return new Response(JSON.stringify(policyDenial(status)), {
          status,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      }
    }

    // Re-check draining after async principal/policy resolution to avoid registering post-drain.
    if (app.realtime.isDraining()) {
      metrics.drainingRejections += 1;
      return drainingResponse();
    }

    const abortController = new AbortController();
    let cleanedUp = false;
    let streamClosed = false;
    let subscribeSettled = false;
    let userCleanup: (() => void | Promise<void>) | undefined;
    let userCleanupPromise: Promise<void> | undefined;
    let unregister: (() => void) | undefined;
    let resolveCleanup!: () => void;
    const cleanupPromise = new Promise<void>((resolve) => {
      resolveCleanup = resolve;
    });

    const finalizeUserCleanup = (): Promise<void> => {
      if (userCleanupPromise !== undefined) {
        return userCleanupPromise;
      }
      userCleanupPromise = (async () => {
        try {
          await userCleanup?.();
        } finally {
          resolveCleanup();
        }
      })();
      return userCleanupPromise;
    };

    const runCleanup = async (): Promise<void> => {
      if (cleanedUp) {
        if (subscribeSettled) {
          await finalizeUserCleanup();
        }
        return;
      }
      cleanedUp = true;
      metrics.cleanupCalls += 1;
      metrics.activeStreams = Math.max(0, metrics.activeStreams - 1);
      unregister?.();
      request.signal.removeEventListener('abort', onRequestAbort);
      if (subscribeSettled) {
        await finalizeUserCleanup();
      }
    };

    const onRequestAbort = (): void => {
      if (!abortController.signal.aborted) {
        abortController.abort();
      }
      void runCleanup();
    };

    request.signal.addEventListener('abort', onRequestAbort, { once: true });

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        if (cleanedUp || request.signal.aborted || abortController.signal.aborted) {
          streamClosed = true;
          subscribeSettled = true;
          try {
            controller.close();
          } catch {
            // Already closed.
          }
          await runCleanup();
          return;
        }

        metrics.activeStreams += 1;
        unregister = app.realtime.trackSse({
          abort() {
            if (!abortController.signal.aborted) {
              abortController.abort();
            }
            if (!streamClosed) {
              streamClosed = true;
              try {
                controller.close();
              } catch {
                // Already closed by client.
              }
            }
            void runCleanup();
          },
          cleanupPromise,
        });

        const ctx: SseChannelContext = {
          request,
          principal,
          signal: abortController.signal,
          send(event: SseEvent): boolean {
            if (streamClosed || abortController.signal.aborted) {
              return false;
            }
            try {
              controller.enqueue(encoder.encode(formatSseEvent(event)));
              metrics.eventsSent += 1;
              return true;
            } catch {
              streamClosed = true;
              void runCleanup();
              return false;
            }
          },
          close(): void {
            if (streamClosed) {
              return;
            }
            streamClosed = true;
            try {
              controller.close();
            } catch {
              // Ignore double-close.
            }
            void runCleanup();
          },
        };

        try {
          const maybeCleanup = await definition.onSubscribe(ctx);
          if (typeof maybeCleanup === 'function') {
            userCleanup = maybeCleanup;
          }
        } catch {
          streamClosed = true;
          try {
            controller.close();
          } catch {
            // Ignore.
          }
          if (!cleanedUp) {
            subscribeSettled = true;
            await runCleanup();
            return;
          }
        } finally {
          subscribeSettled = true;
          if (cleanedUp) {
            await finalizeUserCleanup();
          }
        }
      },
      async cancel() {
        streamClosed = true;
        if (!abortController.signal.aborted) {
          abortController.abort();
        }
        await runCleanup();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
      },
    });
  });

  return {
    path: definition.path,
    delivery: definition.delivery,
    metrics,
  };
}

/**
 * Attach SIGTERM / SIGINT handlers to gracefully drain and stop a VeloraApp.
 * Returns a detach function for clean test teardown.
 */
export function attachSignalShutdown(
  app: VeloraApp,
  options: ShutdownOptions & { readonly onShutdown?: (report: ShutdownReport) => void } = {},
): () => void {
  let triggered = false;
  const handler = (): void => {
    if (triggered) {
      return;
    }
    triggered = true;
    void app.shutdown(options).then((report) => {
      options.onShutdown?.(report);
    });
  };
  process.on('SIGTERM', handler);
  process.on('SIGINT', handler);
  return () => {
    process.off('SIGTERM', handler);
    process.off('SIGINT', handler);
  };
}
