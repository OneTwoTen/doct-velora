import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Elysia } from '../packages/transport-elysia/node_modules/elysia';
import {
  DEFAULT_BUILD_CONFIG,
  DEFAULT_CLI_CONFIG,
  createRouteRegistry,
  type RouteModule,
} from '../packages/core/src/index';
import { veloraPlugin } from '../packages/transport-elysia/src/index';

interface TimingStats {
  readonly runs: number;
  readonly minMs: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}

function summarize(samples: number[]): TimingStats {
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
  const round = (v: number) => Number(v.toFixed(4));
  return {
    runs: sorted.length,
    minMs: round(sorted[0]!),
    medianMs: round(pick(0.5)),
    p95Ms: round(pick(0.95)),
    maxMs: round(sorted[sorted.length - 1]!),
  };
}

async function measureBundleSize(entry: string, external: string[]) {
  const out = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    format: 'esm',
    minify: true,
    external,
  });
  if (!out.success) {
    throw new Error(`Bun.build failed for ${entry}: ${out.logs.map((l) => l.message).join('; ')}`);
  }
  const code = await out.outputs[0]!.arrayBuffer();
  const rawBytes = code.byteLength;
  const gzipBytes = Bun.gzipSync(new Uint8Array(code)).byteLength;
  return { rawBytes, gzipBytes, gzipKb: Number((gzipBytes / 1024).toFixed(2)) };
}

async function main() {
  const rootDir = resolve(import.meta.dir, '..');
  const coreEntry = resolve(rootDir, 'packages/renderer-react/src/router-core.ts');
  const reactEntry = resolve(rootDir, 'packages/renderer-react/src/router.tsx');

  const coreBundle = await measureBundleSize(coreEntry, []);
  const reactRouterBundle = await measureBundleSize(reactEntry, ['react', 'react/jsx-runtime', 'react-dom']);

  const tempRoot = mkdtempSync(join(tmpdir(), 'velora-gate-g-bench-'));
  mkdirSync(join(tempRoot, 'dist/client/.vite'), { recursive: true });
  writeFileSync(
    join(tempRoot, 'dist/client/.vite/manifest.json'),
    JSON.stringify({ 'app/client/entry.tsx': { file: 'assets/entry.js', isEntry: true, css: [] } }),
  );

  const config = {
    name: 'gate-g-bench-app',
    rootDir: tempRoot,
    loaderTimeoutMs: 5000,
    build: DEFAULT_BUILD_CONFIG,
    cli: DEFAULT_CLI_CONFIG,
  };

  const routes: RouteModule[] = [
    {
      config: {
        path: '/static',
        hydration: false,
        seo: { title: 'Static', description: 'Zero JS', canonical: '/static' },
      },
      metadata: { policy: 'public' },
      loader: () => ({ ok: true }),
      Page: () => 'static-page',
    },
    {
      config: {
        path: '/users/:id',
        hydration: true,
        seo: { title: 'User', description: 'Hydrated user route', canonical: '/users' },
      },
      metadata: { policy: 'public' },
      loader: ({ params }) => ({ id: params.id, label: `User ${params.id}` }),
      Page: (data) => `user:${(data as { label: string }).label}`,
    },
  ];

  const registry = createRouteRegistry({ ...config, routes });
  const veloraApp = new Elysia().use(veloraPlugin({ routes: registry.routes, config }));
  const bareElysia = new Elysia().get('/users/:id', ({ params }) => ({
    id: params.id,
    label: `User ${params.id}`,
  }));

  const veloraServer = veloraApp.listen({ port: 0, hostname: '127.0.0.1' });
  const bareServer = bareElysia.listen({ port: 0, hostname: '127.0.0.1' });

  try {
    const vBase = `http://127.0.0.1:${veloraServer.server!.port}`;
    const bBase = `http://127.0.0.1:${bareServer.server!.port}`;

    // RTR-B01: Zero-JS invariant for hydration: false
    const staticHtml = await (await fetch(`${vBase}/static`)).text();
    const staticScriptTagCount = (staticHtml.match(/<script\b/gi) ?? []).length;

    // Warmup
    for (let i = 0; i < 25; i += 1) {
      await fetch(`${bBase}/users/42`);
      await fetch(`${vBase}/users/42`, { headers: { 'x-velora-data': '1' } });
      await fetch(`${vBase}/users/42`);
    }

    const runs = 200;
    const bareSamples: number[] = [];
    const softNavSamples: number[] = [];
    const hardSsrSamples: number[] = [];
    let softNavBytes = 0;
    let hardSsrBytes = 0;

    for (let i = 0; i < runs; i += 1) {
      const t0 = performance.now();
      const bRes = await fetch(`${bBase}/users/42`);
      await bRes.arrayBuffer();
      bareSamples.push(performance.now() - t0);

      const t1 = performance.now();
      const sRes = await fetch(`${vBase}/users/42`, { headers: { 'x-velora-data': '1' } });
      const sBuf = await sRes.arrayBuffer();
      softNavBytes = sBuf.byteLength;
      softNavSamples.push(performance.now() - t1);

      const t2 = performance.now();
      const hRes = await fetch(`${vBase}/users/42`);
      const hBuf = await hRes.arrayBuffer();
      hardSsrBytes = hBuf.byteLength;
      hardSsrSamples.push(performance.now() - t2);
    }

    const bareStats = summarize(bareSamples);
    const softStats = summarize(softNavSamples);
    const hardStats = summarize(hardSsrSamples);
    const softVsBareOverheadPct = Number(
      (((softStats.medianMs - bareStats.medianMs) / bareStats.medianMs) * 100).toFixed(2),
    );
    const softVsHardSpeedupPct = Number(
      (((hardStats.medianMs - softStats.medianMs) / hardStats.medianMs) * 100).toFixed(2),
    );

    const outDir = resolve(rootDir, 'docs/research/gate-g/raw');
    mkdirSync(outDir, { recursive: true });
    const report = {
      schemaVersion: 1,
      benchmark: 'gate-g-client-router',
      timestamp: new Date().toISOString(),
      runtime: {
        bun: Bun.version,
        nodeInvoked: false,
        platform: process.platform,
        arch: process.arch,
      },
      bundleSize: {
        routerCore: coreBundle,
        routerReactExcludingReact: reactRouterBundle,
        budgetGzipBytes: 5120,
        withinBudget: reactRouterBundle.gzipBytes <= 5120,
      },
      zeroJsInvariant: {
        staticScriptTagCount,
        pass: staticScriptTagCount === 0,
      },
      latency: {
        bareElysiaJson: bareStats,
        veloraSoftNavJson: { ...softStats, payloadBytes: softNavBytes },
        veloraHardSsrHtml: { ...hardStats, payloadBytes: hardSsrBytes },
        softVsBareMedianOverheadPct: softVsBareOverheadPct,
        softVsHardMedianSpeedupPct: softVsHardSpeedupPct,
      },
      playwrightE2E: {
        status: 'NOT RUN (separate script)',
        script: 'scripts/verify-client-router-e2e.ts',
        raw: 'docs/research/gate-g/raw/router-e2e.json',
      },
    };

    const outPath = join(outDir, 'router-bench.json');
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify(report, null, 2));

    if (!report.bundleSize.withinBudget || !report.zeroJsInvariant.pass) {
      process.exitCode = 1;
    }
  } finally {
    await veloraApp.stop();
    await bareElysia.stop();
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

await main();
