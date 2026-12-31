import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runCli, runInit } from '../src/index';

const CLI_ENTRY = resolve(import.meta.dir, '../src/bin.ts');
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'velora-init-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  }
});

describe('doct-velora init (Gate F US1)', () => {
  it('scaffolds a deterministic starter app with private: true and zero LLM deps', () => {
    const base = makeTempDir();
    const targetA = join(base, 'app-a');
    const targetB = join(base, 'app-b');

    const resA = runInit({ cwd: base, targetDir: 'app-a', name: 'my-velora-app' });
    const resB = runInit({ cwd: base, targetDir: 'app-b', name: 'my-velora-app' });

    expect(resA.exitCode).toBe(0);
    expect(resA.status).toBe('pass');
    expect(resA.schemaVersion).toBe(1);
    expect(resA.command).toBe('init');
    expect(resA.diagnostics).toEqual([]);
    expect(resA.createdFiles).toEqual(resB.createdFiles);
    expect(resA.createdFiles).toEqual([...resA.createdFiles].sort());

    for (const rel of resA.createdFiles) {
      expect(readFileSync(join(targetA, rel), 'utf8')).toBe(readFileSync(join(targetB, rel), 'utf8'));
    }

    const pkg = JSON.parse(readFileSync(join(targetA, 'package.json'), 'utf8')) as {
      name: string;
      private: boolean;
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
      velora?: { env?: { singleSource?: string } };
    };
    expect(pkg.name).toBe('my-velora-app');
    expect(pkg.private).toBe(true);
    expect(pkg.velora?.env?.singleSource).toBe('bun');
    const cliVersion = JSON.parse(readFileSync(resolve(import.meta.dir, '../package.json'), 'utf8')) as { version: string };
    expect(pkg.dependencies['@doct-velora/core']).toBe(cliVersion.version);
    expect(pkg.dependencies['@doct-velora/renderer-react']).toBe(cliVersion.version);
    expect(pkg.dependencies['@doct-velora/transport-elysia']).toBe(cliVersion.version);
    expect(pkg.devDependencies['@doct-velora/cli']).toBe(cliVersion.version);
    expect(pkg.dependencies['elysia']).toBe('1.4.34');
    expect(pkg.dependencies['react']).toBe('19.3.1');
    expect(pkg.devDependencies['vite']).toBe('8.4.6');
    expect(pkg.scripts['build:vite']).toContain('bun --bun --no-env-file');
    expect(pkg.scripts['start']).toBe('bun server/index.ts');
    expect(pkg.scripts['typecheck']).toContain('tsc --noEmit');
    expect(Object.keys(pkg.dependencies).some((d) => /openai|anthropic|langchain|ai$/i.test(d))).toBe(false);

    // Real Velora starter wiring and typed SSR routes.
    const server = readFileSync(join(targetA, 'server/index.ts'), 'utf8');
    expect(server).toContain('loadConfig');
    expect(server).toContain('createRouteRegistryAsync');
    expect(server).toContain('createApp');
    expect(server).toContain("'/api/health'");
    expect(server).toContain("'/assets/:file'");
    const home = readFileSync(join(targetA, 'app/routes/home.tsx'), 'utf8');
    const interactive = readFileSync(join(targetA, 'app/routes/interactive.tsx'), 'utf8');
    for (const source of [home, interactive]) {
      expect(source).toContain('export const config');
      expect(source).toContain('export const metadata');
      expect(source).toContain('export const loader');
      expect(source).toContain('export const Page');
    }
    expect(home).toContain('hydration: false');
    expect(interactive).toContain('hydration: true');
    expect(readFileSync(join(targetA, 'app/client/entry.tsx'), 'utf8')).toContain('hydrateRoot');
    expect(readFileSync(join(targetA, 'vite.config.ts'), 'utf8')).toContain("'.vite/manifest.json'");
  });

  it('refuses missing target directory, non-empty directory, and invalid package names (exit 2)', () => {
    const base = makeTempDir();

    const missing = runInit({ cwd: base });
    expect(missing.exitCode).toBe(2);
    expect(missing.status).toBe('invalid');
    expect(missing.diagnostics[0]?.code).toBe('VELORA_CLI_INVALID_FLAG');

    const nonEmpty = join(base, 'existing');
    const marker = join(nonEmpty, 'keep.txt');
    Bun.spawnSync(['mkdir', '-p', nonEmpty]);
    writeFileSync(marker, 'do-not-overwrite', 'utf8');
    const refused = runInit({ cwd: base, targetDir: 'existing' });
    expect(refused.exitCode).toBe(2);
    expect(refused.diagnostics[0]?.code).toBe('VELORA_CLI_INVALID_FLAG');
    expect(readFileSync(marker, 'utf8')).toBe('do-not-overwrite');

    const badName = runInit({ cwd: base, targetDir: 'bad-pkg', name: 'INVALID NAME!!' });
    expect(badName.exitCode).toBe(2);
    expect(badName.diagnostics[0]?.code).toBe('VELORA_CLI_INVALID_FLAG');
    expect(existsSync(join(base, 'bad-pkg'))).toBe(false);
  });

  it('produces a scaffolded app that passes `doct-velora context` and `doct-velora check`', async () => {
    const base = makeTempDir();
    const target = join(base, 'starter');

    const init = await runCli({ command: 'init', json: true, targetDir: 'starter' }, base);
    expect(init.exitCode).toBe(0);

    const ctx = await runCli({ command: 'context', json: true }, target);
    expect(ctx.exitCode).toBe(0);

    // Link workspace node_modules offline to simulate `bun install` for JSX route module loading.
    const { symlinkSync } = await import('node:fs');
    symlinkSync(resolve(import.meta.dir, '../../../examples/gate-b-fixture/node_modules'), join(target, 'node_modules'), 'dir');

    const check = await runCli({ command: 'check', json: true }, target);
    expect(check.exitCode).toBe(0);
    expect(check.report.diagnostics).toEqual([]);
  });

  it('supports positional target dir, --name, and --format ndjson via CLI binary', async () => {
    const base = makeTempDir();
    const proc = Bun.spawn(
      [process.execPath, CLI_ENTRY, 'init', 'ndjson-app', '--name', 'ndjson-starter', '--format', 'ndjson'],
      { cwd: base, stdout: 'pipe', stderr: 'pipe' },
    );
    const [stdout, exitCode] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    expect(exitCode).toBe(0);

    const lines = stdout.trim().split('\n').map((l) => JSON.parse(l) as { type: string; command?: string; exitCode?: number });
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines[0]?.type).toBe('start');
    expect(lines[0]?.command).toBe('init');
    const last = lines[lines.length - 1];
    expect(last?.type).toBe('summary');
    expect(last?.exitCode).toBe(0);
  });
});
