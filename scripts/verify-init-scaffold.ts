import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runCli, runInit } from '../packages/cli/src/index';

const ROOT = resolve(import.meta.dir, '..');
const OUT_PATH = join(ROOT, 'docs/research/gate-f/raw/us1-init-scaffold.json');

async function main() {
  const base = mkdtempSync(join(tmpdir(), 'velora-init-bench-'));
  try {
    const runsMs: number[] = [];
    let fileCount = 0;
    let deterministic = true;
    let baselineFiles: Record<string, string> | null = null;

    for (let i = 0; i < 5; i += 1) {
      const targetName = `bench-app-${i}`;
      const t0 = performance.now();
      const res = runInit({ cwd: base, targetDir: targetName, name: 'velora-bench-starter' });
      const elapsed = Number((performance.now() - t0).toFixed(2));
      if (res.exitCode !== 0) throw new Error(`runInit failed on run ${i}`);
      runsMs.push(elapsed);
      fileCount = res.createdFiles.length;

      const snapshot: Record<string, string> = {};
      for (const rel of res.createdFiles) {
        snapshot[rel] = readFileSync(join(base, targetName, rel), 'utf8');
      }
      if (baselineFiles === null) {
        baselineFiles = snapshot;
      } else {
        for (const rel of res.createdFiles) {
          if (snapshot[rel] !== baselineFiles[rel]) deterministic = false;
        }
      }
    }

    const sorted = [...runsMs].sort((a, b) => a - b);
    const medianMs = sorted[Math.floor(sorted.length / 2)];
    const minMs = sorted[0];
    const maxMs = sorted[sorted.length - 1];

    const appDir = join(base, 'bench-app-0');
    const ctx = await runCli({ command: 'context', json: true }, appDir);
    const { symlinkSync } = await import('node:fs');
    symlinkSync(join(ROOT, 'examples/gate-b-fixture/node_modules'), join(appDir, 'node_modules'), 'dir');
    const check = await runCli({ command: 'check', json: true }, appDir);

    const result = {
      capturedAt: new Date().toISOString(),
      bunVersion: Bun.version,
      nodeInvoked: false,
      iterations: runsMs.length,
      runsMs,
      minMs,
      medianMs,
      maxMs,
      fileCount,
      deterministic,
      downstreamContextExitCode: ctx.exitCode,
      downstreamCheckExitCode: check.exitCode,
      pass:
        deterministic &&
        medianMs < 100 &&
        ctx.exitCode === 0 &&
        check.exitCode === 0,
    };

    mkdirSync(resolve(OUT_PATH, '..'), { recursive: true });
    writeFileSync(OUT_PATH, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify(result, null, 2));
    if (!result.pass) process.exitCode = 1;
  } finally {
    if (existsSync(base)) rmSync(base, { recursive: true, force: true });
  }
}

await main();
