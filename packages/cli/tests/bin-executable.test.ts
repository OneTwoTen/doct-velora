import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CLI_REPO_ROOT, installPackedConsumer } from './helpers/pack-fixtures';

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs.splice(0)) {
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  }
});

function readJson(rel: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(CLI_REPO_ROOT, rel), 'utf8')) as Record<string, unknown>;
}

async function runBun(args: readonly string[], cwd: string): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([process.execPath, ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

describe('US1 published doct-velora executable (Bunx)', () => {
  test('bin entries declare an executable Bun-shebang entry; library entry stays side-effect-free', () => {
    const cliPkg = readJson('packages/cli/package.json');
    const rootPkg = readJson('package.json');
    expect((cliPkg.bin as Record<string, string>)['doct-velora']).toBe('./src/bin.ts');
    expect((rootPkg.bin as Record<string, string>)['doct-velora']).toBe('./packages/cli/src/bin.ts');
    expect(cliPkg.main).toBe('./src/index.ts');
    expect(cliPkg.types).toBe('./src/index.ts');
    expect((cliPkg.exports as Record<string, string>)['.']).toBe('./src/index.ts');

    const binPath = join(CLI_REPO_ROOT, 'packages/cli/src/bin.ts');
    const binSource = readFileSync(binPath, 'utf8');
    expect(binSource.split('\n')[0]).toBe('#!/usr/bin/env bun');
    expect(statSync(binPath).mode & 0o111).not.toBe(0);

    const libSource = readFileSync(join(CLI_REPO_ROOT, 'packages/cli/src/index.ts'), 'utf8');
    expect(libSource).not.toContain('import.meta.main');
    expect(libSource).not.toContain('await main(process.argv');
  });

  test('packed CLI executes through Bunx and direct installed bin from a directory outside the monorepo', async () => {
    const packed = installPackedConsumer();
    tempDirs.push(packed.workDir);
    expect(packed.workDir.startsWith(CLI_REPO_ROOT)).toBe(false);

    // Executable mode must survive `bun pm pack`.
    const tar = Bun.spawnSync(['tar', '-tvzf', packed.tarballs.cli], { stdout: 'pipe', stderr: 'pipe' });
    expect(tar.exitCode).toBe(0);
    const tarList = new TextDecoder().decode(tar.stdout);
    expect(tarList).toMatch(/-rwxr-xr-x[^\n]*package\/src\/bin\.ts/);

    const bunx = await runBun(['x', '--bun', 'doct-velora', 'diagnostics', '--json'], packed.consumerDir);
    expect(bunx.exitCode).toBe(0);
    expect(bunx.stderr).toBe('');
    const catalog = JSON.parse(bunx.stdout.trim()) as { schemaVersion: number; command: string; status: string; entries: unknown[] };
    expect(catalog.schemaVersion).toBe(1);
    expect(catalog.command).toBe('diagnostics');
    expect(catalog.status).toBe('pass');
    expect(catalog.entries.length).toBe(17);

    const direct = await runBun(['./node_modules/.bin/doct-velora', 'diagnostics', '--json'], packed.consumerDir);
    expect(direct.exitCode).toBe(0);
    const directDoc = JSON.parse(direct.stdout.trim()) as { schemaVersion: number; command: string; status: string; entries: unknown[] };
    expect(directDoc.schemaVersion).toBe(1);
    expect(directDoc.command).toBe('diagnostics');
    expect(directDoc.status).toBe('pass');
    expect(directDoc.entries.length).toBe(17);

    const invalid = await runBun(['x', '--bun', 'doct-velora', 'unknown-command', '--json'], packed.consumerDir);
    expect(invalid.exitCode).toBe(2);
    const invalidDoc = JSON.parse(invalid.stdout.trim()) as { schemaVersion: number; status: string; exitCode: number };
    expect(invalidDoc.schemaVersion).toBe(1);
    expect(invalidDoc.status).toBe('invalid');
    expect(invalidDoc.exitCode).toBe(2);

    const ndjson = await runBun(['x', '--bun', 'doct-velora', 'diagnostics', '--format', 'ndjson'], packed.consumerDir);
    expect(ndjson.exitCode).toBe(0);
    const events = ndjson.stdout.trim().split('\n').map((line) => JSON.parse(line) as { type: string });
    expect(events[0]?.type).toBe('start');
    expect(events[events.length - 1]?.type).toBe('summary');
  }, 60_000);

  test('importing the packed CLI package as a library has no CLI side effects', async () => {
    const packed = installPackedConsumer();
    tempDirs.push(packed.workDir);
    const proc = await runBun(
      ['-e', "import { runCli, main } from '@doct-velora/cli'; console.log(JSON.stringify({ runCli: typeof runCli, main: typeof main }));"],
      packed.consumerDir,
    );
    expect(proc.exitCode).toBe(0);
    expect(proc.stdout.trim()).toBe('{"runCli":"function","main":"function"}');
    expect(proc.stderr).toBe('');
  }, 60_000);
});
