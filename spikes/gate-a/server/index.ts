/**
 * Gate A single-process server entry (Bun 1.4.5 + Elysia 1.4.34).
 * Boots createApp() on configurable PORT (default 3000, 0 supported for tests),
 * tracks active WebSocket/SSE connections, and implements graceful shutdown on
 * SIGTERM/SIGINT: stop accepting new connections, close/drain HTTP + WS + SSE
 * within a 10s timeout, then exit 0.
 */
import { createApp } from './app.ts';

export interface RuntimeHandle {
  port: number;
  activeWs: { active: number; closeAll: () => void };
  activeSse: { active: number; closeAll: () => void };
  stop: () => Promise<void>;
}

const SHUTDOWN_TIMEOUT_MS = 10_000;

export function createServerRuntime(options: { port?: number } = {}): RuntimeHandle {
  const app = createApp({
    serverSecret: process.env.VELORA_SERVER_SECRET,
  });
  const requestedPort = options.port ?? Number(process.env.PORT ?? '3000');

  // Elysia .listen() delegates to Bun.serve with .ws() routes; WebSocket limits
  // apply natively via Bun.serve options (escape hatch, Constitution Principle I).
  const listenOptions = {
    port: requestedPort,
    hostname: '127.0.0.1',
    maxPayloadLength: app.wsRegistry.maxPayloadBytes,
    backpressureLimit: app.wsRegistry.backpressureLimitBytes,
    closeOnBackpressureLimit: false,
  };
  const server = app.listen(listenOptions as Parameters<typeof app.listen>[0]);
  const port = server.server?.port ?? requestedPort;

  let shuttingDown = false;
  const stop = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;

    app.wsRegistry.closeAll();
    app.sseRegistry.closeAll();

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, SHUTDOWN_TIMEOUT_MS);
      try {
        server.stop?.();
        server.server?.stop(true);
      } finally {
        setTimeout(finish, 0);
      }
    });
  };

  return { port, activeWs: app.wsRegistry, activeSse: app.sseRegistry, stop };
}

const isMain = process.argv[1] && import.meta.path === process.argv[1];

if (isMain) {
  const runtime = createServerRuntime();
  console.log(`gate-a server listening on http://127.0.0.1:${runtime.port}`);

  let exitStarted = false;
  const shutdown = (signal: string) => {
    if (exitStarted) return;
    exitStarted = true;
    console.log(`gate-a received ${signal}; shutting down`);
    const timer = setTimeout(() => {
      console.error(`gate-a shutdown exceeded ${SHUTDOWN_TIMEOUT_MS}ms`);
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    runtime.stop().then(() => {
      clearTimeout(timer);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
