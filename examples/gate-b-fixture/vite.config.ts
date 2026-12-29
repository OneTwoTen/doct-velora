import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { loadConfig, scanBoundary } from '@doct-velora/core';

const fixtureRoot = resolve(import.meta.dirname ?? '.');
const repoRoot = resolve(fixtureRoot, '../..');

const boundaryConfig = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: fixtureRoot,
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  boundary: {
    forbidden: ['app/ -> server/'],
    allowed: ['server/ -> app/'],
    aliases: { '@fixture': '.' },
    secretValues: ['gate-b-server-only-sentinel-do-not-expose'],
  },
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

// Vite client environment boundary guard: AST scan before and after client bundle emit (FR-010/FR-011).
const assertCleanBoundary = async (phase: 'pre' | 'post') => {
  const artifacts = phase === 'post'
    ? [resolve(fixtureRoot, 'dist/client/.vite/manifest.json'), ...readdirSync(resolve(fixtureRoot, 'dist/client/assets')).map((f) => resolve(fixtureRoot, 'dist/client/assets', f))]
    : [];
  const result = await scanBoundary({ config: boundaryConfig, artifacts });
  if (!result.ok) {
    const messages = [...result.boundaryDiagnostics, ...result.secretLeakDiagnostics]
      .map((d) => `${d.code} ${d.file}:${d.line ?? 'artifact'}`)
      .join('; ');
    throw new Error(`Vite client environment boundary guard (${phase}) failed: ${messages}`);
  }
};

await assertCleanBoundary('pre');

// Vite 8.4.6 Environment API: explicit `client` and `ssr` environments.
// Invoked via `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build` on Bun 1.5.0 (ADR-13).
// singleEnvLoader: Bun preloads .env once for the app; `--no-env-file` blocks preload in the Vite build process.
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'doct-velora-boundary-guard',
      async closeBundle() {
        await assertCleanBoundary('post');
      },
    },
  ],
  root: fixtureRoot,
  resolve: {
    alias: {
      '@fixture': fixtureRoot,
      '@doct-velora/core': resolve(repoRoot, 'packages/core/src/index.ts'),
      '@doct-velora/transport-elysia': resolve(repoRoot, 'packages/transport-elysia/src/index.ts'),
      '@doct-velora/renderer-react': resolve(repoRoot, 'packages/renderer-react/src/index.ts'),
    },
  },
  environments: {
    client: {
      build: {
        outDir: resolve(fixtureRoot, 'dist/client'),
        manifest: '.vite/manifest.json',
        rollupOptions: {
          input: {
            entry: resolve(fixtureRoot, 'app/client/entry.tsx'),
          },
        },
      },
    },
    ssr: {
      build: {
        outDir: resolve(fixtureRoot, 'dist/ssr'),
      },
    },
  },
  build: {
    manifest: '.vite/manifest.json',
    outDir: resolve(fixtureRoot, 'dist/client'),
  },
});
