import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

/**
 * Vite 8.4.6 configuration — executed under Bun 1.5.0 via
 * `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build` (ADR-14;
 * NEVER bare `bun --bun vite` without `--no-env-file`).
 *
 * Environment API / RunnableDevEnvironment & ModuleRunner are exposed through
 * Vite 8's `environments` config; SSR entry `server/ssr/render.tsx` is built as
 * a separate environment so client and server bundles stay mechanically distinct.
 */
export default defineConfig(({ mode }) => {
  // Single-.env contract: loadEnv is called for VITE_* client config only.
  // VELORA_SERVER_SECRET is server-only and never forwarded to define/env.
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  void env;

  const root = import.meta.dirname;

  return {
    root,
    plugins: [react()],
    appType: 'custom',
    publicDir: false,
    environments: {
      client: {
        build: {
          outDir: 'dist/client',
          emptyOutDir: true,
          manifest: true,
          rollupOptions: {
            input: {
              csr: resolve(root, 'client/entry-csr.tsx'),
              'ssr-hydrate': resolve(root, 'client/entry-ssr-hydrate.tsx'),
            },
          },
        },
      },
      ssr: {
        resolve: { conditions: ['node', 'module', 'import'] },
        build: {
          outDir: 'dist/ssr',
          emptyOutDir: true,
          ssr: true,
          rollupOptions: {
            input: {
              render: resolve(root, 'server/ssr/render.tsx'),
            },
          },
        },
      },
    },
    build: {
      outDir: 'dist/client',
      emptyOutDir: true,
      manifest: true,
      rollupOptions: {
        input: {
          csr: resolve(root, 'client/entry-csr.tsx'),
          'ssr-hydrate': resolve(root, 'client/entry-ssr-hydrate.tsx'),
        },
      },
    },
  };
});
