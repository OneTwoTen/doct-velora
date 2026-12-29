#!/usr/bin/env bun
/**
 * T048 raw-output writer: consolidates build comparison, mixed-load, and
 * SSR/WS p99 captures into docs/research/gate-a/raw/us5-build-routing-mixed.json
 * (plan.md Per-Feature Deliverable Matrix canonical path) without fabricating data.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const RAW = resolve(ROOT, '..', '..', 'docs', 'research', 'gate-a', 'raw');
const OUT = resolve(RAW, 'us5-build-routing-mixed.json');

async function readJson(name: string) {
  return JSON.parse(await readFile(resolve(RAW, name), 'utf8'));
}

const build = await readJson('us5-build-compare.json');
const mixed = await readJson('us5-mixed-load.json');
const ssrWs = await readJson('us5-ssr-ws-p99.json');

const combined = {
  feature: 'US5 — Tooling & Build Comparison, Routing, Shutdown, Mixed-Load Baseline',
  generatedAt: new Date().toISOString(),
  sources: ['us5-build-compare.json', 'us5-mixed-load.json', 'us5-ssr-ws-p99.json'],
  environment: build.environment,
  buildComparison: build,
  mixedLoad: mixed,
  ssrWsP99: ssrWs,
  declaredBaseline: 'Vite 8.4.6 build as provisional baseline for Bun.build; N/A for mixed-load (first Gate A baseline); oha/autocannon/k6: NOT RUN (absent on host; Bun native harness used).',
};

await mkdir(RAW, { recursive: true });
await writeFile(OUT, JSON.stringify(combined, null, 2) + '\n');
console.log(`US5 consolidated raw output written to ${OUT}`);
process.exit(0);
