/**
 * US3 — WebSocket echo, broadcast & slow-consumer backpressure.
 *
 * SCOPE: LOCAL SINGLE-PROCESS ONLY (Constitution Principle II, ADR-07).
 * No distributed broker, cross-node pub/sub, or clustering. Subscription
 * registry lives in this process memory and is closed on SIGTERM/SIGINT.
 *
 * Declared backpressure policy (local-only):
 *   - maxPayloadLength = 65536 bytes (64 KiB); oversized/binary/malformed JSON
 *     receives a structured `{"error":{"code":...}}` frame without crashing.
 *   - backpressureLimit = 65536 bytes; closeOnBackpressureLimit = false.
 *   - On every broadcast, check `ws.raw.getBufferedAmount() > BACKPRESSURE_LIMIT`
 *     or `ws.raw.send(...) <= 0` (Bun: 0 = dropped, -1 = backpressure).
 *     When exceeded, drop the message for that slow consumer; after
 *     REPEATED_DROP_CLOSE_THRESHOLD consecutive drops, close the slow socket
 *     with code 1013 ("Try again later"). `drain` clears the slow-consumer flag.
 */
import { Elysia } from 'elysia';

export const MAX_WS_PAYLOAD_BYTES = 64 * 1024;
export const BACKPRESSURE_LIMIT_BYTES = 64 * 1024;
const REPEATED_DROP_CLOSE_THRESHOLD = 8;

type RawSocket = {
  send: (data: string) => number;
  getBufferedAmount: () => number;
  close: (code?: number, reason?: string) => void;
  pause: () => void;
  resume: () => void;
};

type ElysiaSocket = { raw: RawSocket };

export interface WsRegistry {
  readonly active: number;
  readonly dropped: number;
  readonly backpressured: number;
  readonly rejected: number;
  readonly maxPayloadBytes: number;
  readonly backpressureLimitBytes: number;
  readonly scope: 'local-single-process';
  closeAll: () => void;
  // Elysia's route generics are invariant; mount is a wiring helper only and
  // never participates in Eden `App` type inference.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mount: (app: any) => void;
}

export function createWsRegistry(): WsRegistry {
  const clients = new Map<RawSocket, { id: number; slowDrops: number }>();
  let nextId = 1;
  let dropped = 0;
  let backpressured = 0;
  let rejected = 0;

  function safeSend(raw: RawSocket, frame: string): void {
    const client = clients.get(raw);
    const recordBackpressure = (status: number) => {
      if (status === -1) backpressured++;
      dropped++;
      if (client) {
        client.slowDrops++;
        if (client.slowDrops >= REPEATED_DROP_CLOSE_THRESHOLD) {
          try { raw.close(1013, 'Backpressure limit exceeded'); } catch { /* already closed */ }
        }
      }
    };

    if (raw.getBufferedAmount() > BACKPRESSURE_LIMIT_BYTES) {
      backpressured++;
      recordBackpressure(-1);
      return;
    }
    const status = raw.send(frame);
    if (status <= 0) recordBackpressure(status);
    else if (client) client.slowDrops = 0;
  }

  function broadcast(frame: string): void {
    for (const raw of clients.keys()) safeSend(raw, frame);
  }

  function reject(raw: RawSocket, code: string, message: string): void {
    rejected++;
    safeSend(raw, JSON.stringify({ error: { code, message } }));
  }

  const registry: WsRegistry = {
    get active() { return clients.size; },
    get dropped() { return dropped; },
    get backpressured() { return backpressured; },
    get rejected() { return rejected; },
    maxPayloadBytes: MAX_WS_PAYLOAD_BYTES,
    backpressureLimitBytes: BACKPRESSURE_LIMIT_BYTES,
    scope: 'local-single-process',
    closeAll() {
      for (const raw of clients.keys()) {
        try { raw.close(1001, 'Server shutting down'); } catch { /* already closed */ }
      }
      clients.clear();
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mount(app: any) {
      return app.ws('/ws', {
        idleTimeout: 120,
        open(ws: ElysiaSocket) {
          clients.set(ws.raw, { id: nextId++, slowDrops: 0 });
        },
        message(ws: ElysiaSocket, message: unknown) {
          const raw = ws.raw;
          const client = clients.get(raw);
          if (!client) return;
          if (typeof message !== 'string') {
            reject(raw, 'BINARY_NOT_SUPPORTED', 'Text frames only');
            return;
          }
          if (Buffer.byteLength(message) > MAX_WS_PAYLOAD_BYTES) {
            reject(raw, 'PAYLOAD_TOO_LARGE', `Max ${MAX_WS_PAYLOAD_BYTES} bytes`);
            return;
          }
          // Text frame contract: raw UTF-8 text; JSON-looking frames are validated.
          if (/^\s*[{[]/.test(message)) {
            try { JSON.parse(message); }
            catch { reject(raw, 'INVALID_JSON', 'Malformed JSON frame'); return; }
          }
          safeSend(raw, JSON.stringify({ type: 'echo', senderId: client.id, payload: message }));
          broadcast(JSON.stringify({ type: 'broadcast', senderId: client.id, payload: message }));
        },
        drain(ws: ElysiaSocket) {
          const client = clients.get(ws.raw);
          if (client) client.slowDrops = 0;
        },
        close(ws: ElysiaSocket) {
          clients.delete(ws.raw);
        },
      });
    },
  };

  return registry;
}
