import { Elysia } from 'elysia';
import type { AnyElysia } from 'elysia';
import type { RegisteredRoute, RouteRegistry, VeloraConfig } from '@doct-velora/core';
import { veloraPlugin } from './plugin';
import type { PolicyHook, Principal } from './auth-policy';
import { RealtimeRegistry } from './realtime';
import type { ShutdownOptions, ShutdownReport } from './realtime';

export interface VeloraPluginOptions {
  readonly config: Readonly<VeloraConfig>;
  readonly registry?: Readonly<RouteRegistry>;
  readonly policy?: PolicyHook;
}

export interface VeloraListenOptions {
  readonly port?: number;
  readonly hostname?: string;
}

export interface VeloraListenResult {
  readonly port: number;
  stop(): Promise<void>;
}

export interface VeloraApp {
  readonly config: Readonly<VeloraConfig>;
  readonly elysia: Elysia;
  readonly registry: Readonly<RouteRegistry>;
  readonly authPolicy: readonly PolicyHook[];
  readonly realtime: RealtimeRegistry;
  readonly plugin: () => Elysia;
  handle(request: Request): Promise<Response>;
  native(): Elysia;
  use(plugin: AnyElysia): VeloraApp;
  listen(options?: VeloraListenOptions): Promise<VeloraListenResult>;
  shutdown(options?: ShutdownOptions): Promise<ShutdownReport>;
}

function emptyRegistry(): Readonly<RouteRegistry> {
  const routes: readonly RegisteredRoute[] = [];
  return Object.freeze({
    version: 1,
    routes,
    byKey: new Map<string, RegisteredRoute>(),
    resolvedAt: 'startup',
    diagnostics: [],
  });
}

export function createApp(options: VeloraPluginOptions): VeloraApp {
  const registry = options.registry ?? emptyRegistry();
  const authPolicy: readonly PolicyHook[] = options.policy === undefined ? [] : [options.policy];
  const elysia = new Elysia({ name: 'doct-velora-app' });
  const realtime = new RealtimeRegistry();
  const plugin = () => veloraPlugin({
    routes: registry.routes,
    config: options.config,
    ...(options.policy === undefined ? {} : { policyHook: options.policy }),
  });

  const app: VeloraApp = {
    config: options.config,
    elysia,
    registry,
    authPolicy,
    realtime,
    plugin,
    handle(request: Request): Promise<Response> {
      return elysia.handle(request);
    },
    native(): Elysia {
      return elysia;
    },
    use(ext: AnyElysia): VeloraApp {
      elysia.use(ext);
      return app;
    },
    async listen(listenOptions: VeloraListenOptions = {}): Promise<VeloraListenResult> {
      const port = listenOptions.port ?? 3000;
      const hostname = listenOptions.hostname ?? '127.0.0.1';
      const instance = elysia.listen({ port, hostname });
      const actualPort = (instance.server?.port as number | undefined) ?? port;
      return {
        port: actualPort,
        async stop(): Promise<void> {
          await elysia.stop();
        },
      };
    },
    async shutdown(shutdownOptions: ShutdownOptions = {}): Promise<ShutdownReport> {
      const report = await realtime.drain(shutdownOptions.timeoutMs ?? 5_000);
      if (elysia.server) {
        try {
          await elysia.stop();
        } catch {
          // Ignore stop race if already closed.
        }
      }
      return report;
    },
  };

  return app;
}

export type { Principal };
