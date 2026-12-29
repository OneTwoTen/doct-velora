import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface BenchmarkEnvironment {
  readonly bun: string;
  readonly node: string;
  readonly typescript: string;
  readonly elysia: string;
  readonly react: string;
  readonly uname: string;
}

export async function captureEnvironment(repoRoot: string): Promise<BenchmarkEnvironment> {
  const pkg = async (name: string): Promise<string> =>
    (await import(`${name}/package.json`, { with: { type: 'json' } })).default.version as string;
  return {
    bun: Bun.version,
    node: execFileSync('node', ['--version'], { encoding: 'utf8' }).trim(),
    typescript: await pkg('typescript'),
    elysia: await pkg('elysia'),
    react: await pkg('react'),
    uname: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
  };
}

export function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

export interface Summary {
  readonly samples: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly meanMs: number;
}

export function summarize(values: readonly number[]): Summary {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    samples: sorted.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    meanMs: sorted.reduce((sum, n) => sum + n, 0) / sorted.length,
  };
}

export function writeRawJson(repoRoot: string, name: string, payload: Record<string, unknown>): string {
  const dir = resolve(repoRoot, 'docs/research/gate-b/raw');
  mkdirSync(dir, { recursive: true });
  const path = resolve(dir, name);
  writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return path;
}
