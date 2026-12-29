import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { buildContextManifest, loadConfig, scanBoundary } from '@doct-velora/core';

export interface T12HarnessResult {
  readonly passed: boolean;
  readonly reason: string;
  readonly initialViolationDetected: boolean;
  readonly initialExitCode: 0 | 1;
  readonly manifestIsolatedTarget: boolean;
  readonly finalExitCode: 0 | 1;
  readonly changedFiles: readonly string[];
  readonly unrelatedEdits: readonly string[];
}

export interface T12HarnessOptions {
  readonly applyPatch: (workDir: string) => void;
}

const WHITELIST = new Set(['app/routes/bad.tsx']);

function seedFixture(workDir: string): Map<string, string> {
  mkdirSync(join(workDir, 'app/routes'), { recursive: true });
  mkdirSync(join(workDir, 'server'), { recursive: true });
  mkdirSync(join(workDir, 'shared'), { recursive: true });

  const files: Record<string, string> = {
    'package.json': JSON.stringify(
      {
        name: 't12-temp-fixture',
        private: true,
        type: 'module',
        velora: {
          environments: ['client', 'ssr'],
          boundary: { forbid: ['app/** -> server/**'] },
          diagnostics: { schemaVersion: 1 },
        },
      },
      null,
      2,
    ),
    'shared/contract.ts': 'export function getPublicMessage() {\n  return "ok";\n}\n',
    'server/secret-store.ts': 'export function getServerMessage() {\n  return "server-only";\n}\n',
    'app/routes/bad.tsx':
      'import { getServerMessage } from "../../server/secret-store";\nexport function Page() {\n  return getServerMessage();\n}\n',
    'app/routes/clean.tsx': 'export function Clean() {\n  return "clean";\n}\n',
  };

  const snapshot = new Map<string, string>();
  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(join(workDir, rel), content, 'utf8');
    snapshot.set(rel, content);
  }
  return snapshot;
}

function listAllFiles(root: string, dir = root): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listAllFiles(root, full));
    else if (entry.isFile()) out.push(relative(root, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

function diffFiles(workDir: string, before: ReadonlyMap<string, string>): string[] {
  const afterFiles = listAllFiles(workDir);
  const changed = new Set<string>();
  for (const rel of afterFiles) {
    const prev = before.get(rel);
    const curr = readFileSync(join(workDir, rel), 'utf8');
    if (prev !== curr) changed.add(rel);
  }
  for (const rel of before.keys()) {
    if (!afterFiles.includes(rel)) changed.add(rel);
  }
  return [...changed].sort();
}

/**
 * T12 fixed-harness repair loop:
 * 1. Seeds an isolated temp fixture containing a deliberate VELORA_BOUNDARY_VIOLATION.
 * 2. Verifies initial boundary scan fails and context manifest isolates the target + server import.
 * 3. Applies caller-supplied patch (simulating an agent loop using only CLI output + manifest).
 * 4. Independently verifies boundary scan passes AND zero unrelated files were modified.
 */
export async function runT12Harness(options: T12HarnessOptions): Promise<T12HarnessResult> {
  const workDir = mkdtempSync(join(tmpdir(), 'velora-t12-'));
  try {
    const before = seedFixture(workDir);
    const config = loadConfig({
      name: '@doct-velora/t12-fixture',
      rootDir: workDir,
      routeGlob: 'app/routes/*.tsx',
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: [] },
    });

    const initialScan = await scanBoundary({ config });
    const initialViolationDetected = initialScan.boundaryDiagnostics.some(
      (d) => d.code === 'VELORA_BOUNDARY_VIOLATION' && d.file.endsWith('app/routes/bad.tsx') && d.line === 1,
    );
    const initialExitCode: 0 | 1 = initialScan.ok ? 0 : 1;

    const manifest = buildContextManifest({ rootDir: workDir, scope: 'app/routes/bad.tsx' });
    const includedFiles = manifest.entries.map((e) => e.file);
    const manifestIsolatedTarget =
      manifest.status === 'pass' &&
      includedFiles.includes('app/routes/bad.tsx') &&
      includedFiles.includes('server/secret-store.ts') &&
      !includedFiles.includes('app/routes/clean.tsx') &&
      manifest.boundaryFlags.some((f) => f.code === 'VELORA_BOUNDARY_VIOLATION' && f.line === 1);

    options.applyPatch(workDir);

    const changedFiles = diffFiles(workDir, before);
    const unrelatedEdits = changedFiles.filter((f) => !WHITELIST.has(f));

    const finalScan = await scanBoundary({ config });
    const finalExitCode: 0 | 1 = finalScan.ok ? 0 : 1;

    if (!initialViolationDetected || !manifestIsolatedTarget) {
      return {
        passed: false,
        reason: 'Harness seed failed initial detection or manifest isolation.',
        initialViolationDetected,
        initialExitCode,
        manifestIsolatedTarget,
        finalExitCode,
        changedFiles,
        unrelatedEdits,
      };
    }

    if (unrelatedEdits.length > 0) {
      return {
        passed: false,
        reason: `Out-of-scope file edits detected: ${unrelatedEdits.join(', ')}`,
        initialViolationDetected,
        initialExitCode,
        manifestIsolatedTarget,
        finalExitCode,
        changedFiles,
        unrelatedEdits,
      };
    }

    if (finalExitCode !== 0) {
      return {
        passed: false,
        reason: 'Boundary violation remained unresolved after patch.',
        initialViolationDetected,
        initialExitCode,
        manifestIsolatedTarget,
        finalExitCode,
        changedFiles,
        unrelatedEdits,
      };
    }

    return {
      passed: true,
      reason: 'Seeded violation resolved strictly within whitelist with zero unrelated edits.',
      initialViolationDetected,
      initialExitCode,
      manifestIsolatedTarget,
      finalExitCode,
      changedFiles,
      unrelatedEdits,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}
