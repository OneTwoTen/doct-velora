import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const sampleRoot = resolve(import.meta.dirname ?? '.');
const repoRoot = resolve(sampleRoot, '../..');

// Vite 8 Environment API: môi trường `client` (bundle hydration) và `ssr` tách riêng.
// Chạy qua `bun --bun --no-env-file ./node_modules/vite/bin/vite.js build` trên Bun 1.5.0.
export default defineConfig({
  plugins: [react()],
  root: sampleRoot,
  resolve: {
    alias: {
      '@sample': sampleRoot,
      '@doct-velora/core': resolve(repoRoot, 'packages/core/src/index.ts'),
      '@doct-velora/transport-elysia': resolve(repoRoot, 'packages/transport-elysia/src/index.ts'),
      '@doct-velora/renderer-react': resolve(repoRoot, 'packages/renderer-react/src/index.ts'),
    },
  },
  environments: {
    client: {
      build: {
        outDir: resolve(sampleRoot, 'dist/client'),
        manifest: '.vite/manifest.json',
        rollupOptions: {
          input: {
            entry: resolve(sampleRoot, 'app/client/entry.tsx'),
          },
        },
      },
    },
    ssr: {
      build: {
        outDir: resolve(sampleRoot, 'dist/ssr'),
      },
    },
  },
  build: {
    manifest: '.vite/manifest.json',
    outDir: resolve(sampleRoot, 'dist/client'),
  },
});
