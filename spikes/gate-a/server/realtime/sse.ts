/**
 * US4 — Server-Sent Events with client abort cancellation.
 *
 * SCOPE: LOCAL SINGLE-PROCESS ONLY. Ordered event generator per connection;
 * producer terminates exactly once on client abort (`request.signal`),
 * `ReadableStream.cancel()`, or server shutdown (closeAll).
 */
import { Elysia } from 'elysia';

export const SSE_INTERVAL_MS = 10;

export interface SseRegistry {
  readonly active: number;
  readonly aborted: number;
  readonly closed: number;
  readonly cleanupCount: number;
  readonly scope: 'local-single-process';
  closeAll: () => void;
  // Elysia's route generics are invariant; mount is a wiring helper only and
  // never participates in Eden `App` type inference.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mount: (app: any) => void;
  createStream: (signal: AbortSignal) => ReadableStream<Uint8Array>;
}

export function createSseRegistry(): SseRegistry {
  const streams = new Map<ReadableStreamDefaultController<Uint8Array>, () => void>();
  let aborted = 0;
  let closed = 0;
  let cleanupCount = 0;

  function cleanup(controller: ReadableStreamDefaultController<Uint8Array>, reason: 'abort' | 'close' | 'cancel'): void {
    const stop = streams.get(controller);
    if (!stop) return; // exactly-once guarantee
    streams.delete(controller);
    cleanupCount++;
    if (reason === 'abort') aborted++;
    else closed++;
    try { stop(); } catch { /* already stopped */ }
  }

  const registry = {
    get active() { return streams.size; },
    get aborted() { return aborted; },
    get closed() { return closed; },
    get cleanupCount() { return cleanupCount; },
    scope: 'local-single-process',
    closeAll() {
      for (const [controller] of [...streams]) {
        cleanup(controller, 'close');
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  };

  function createStream(requestSignal: AbortSignal): ReadableStream<Uint8Array> {
    const enc = new TextEncoder();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
    let sequence = 0;
    const initialTimestamp = new Date().toISOString();

    const stop = () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
    };

    const onAbort = () => {
      if (controllerRef) cleanup(controllerRef, 'abort');
      try { controllerRef?.close(); } catch { /* already closed */ }
    };
    if (requestSignal.aborted) queueMicrotask(onAbort);
    else requestSignal.addEventListener('abort', onAbort, { once: true });

    return new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
        streams.set(controller, stop);

        const emit = () => {
          if (stopped) return;
          const frame = `id: ${sequence}\ndata: ${JSON.stringify({ sequence, timestamp: initialTimestamp, id: sequence })}\n\n`;
          try {
            controller.enqueue(enc.encode(frame));
          } catch {
            cleanup(controller, 'cancel');
            return;
          }
          sequence++;
          timer = setTimeout(emit, SSE_INTERVAL_MS);
        };
        emit();
      },
      cancel() {
        if (controllerRef) cleanup(controllerRef, 'cancel');
        stop();
        requestSignal.removeEventListener('abort', onAbort);
      },
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function mount(app: any) {
    return app.get('/sse', ({ request }: { request: Request }) => new Response(createStream(request.signal), {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      },
    }));
  }

  return Object.assign(registry, { mount, createStream }) as SseRegistry;
}
