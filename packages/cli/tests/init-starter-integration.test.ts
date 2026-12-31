import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI_REPO_ROOT, installPackedConsumer, type PackedConsumer } from './helpers/pack-fixtures';

const tempDirs: string[] = [];
const rootVersion = (JSON.parse(readFileSync(join(CLI_REPO_ROOT, 'package.json'), 'utf8')) as { version: string }).version;

afterAll(() => {
  for (const dir of tempDirs.splice(0)) {
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  }
});

async function runBun(args: readonly string[], cwd: string, env: Record<string, string> = {}) {
  const proc = Bun.spawn([process.execPath, ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, ...env },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

/** Point only the local test's generated manifest at local tarballs; assert exact pins before rewriting. */
function redirectFrameworkDepsToTarballs(starterDir: string, packed: PackedConsumer): void {
  const manifestPath = join(starterDir, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    overrides?: Record<string, string>;
  };
  const frameworkNames = ['@doct-velora/core', '@doct-velora/renderer-react', '@doct-velora/transport-elysia'];
  for (const name of frameworkNames) {
    expect(manifest.dependencies[name]).toBe(rootVersion);
  }
  expect(manifest.devDependencies['@doct-velora/cli']).toBe(rootVersion);

  const overrides: Record<string, string> = {};
  for (const name of frameworkNames) {
    const short = name.replace('@doct-velora/', '') as 'core' | 'renderer-react' | 'transport-elysia';
    const fileSpec = `file:${packed.tarballs[short]}`;
    overrides[name] = fileSpec;
    if (name in manifest.dependencies) manifest.dependencies[name] = fileSpec;
    if (name in manifest.devDependencies) manifest.devDependencies[name] = fileSpec;
  }
  overrides['@doct-velora/cli'] = `file:${packed.tarballs.cli}`;
  manifest.overrides = overrides;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

describe('US2/US3 packed CLI -> generated Velora starter outside the monorepo', () => {
  test('Bunx packed CLI generates an installable, typechecked, SSR-serving starter', async () => {
    const packed = installPackedConsumer();
    tempDirs.push(packed.workDir);
    expect(packed.workDir.startsWith(CLI_REPO_ROOT)).toBe(false);

    const starterDir = join(packed.workDir, 'external-starter');
    const init = await runBun(
      ['x', '--bun', 'doct-velora', 'init', starterDir, '--name', 'beta3-starter', '--json'],
      packed.consumerDir,
    );
    expect(init.exitCode).toBe(0);
    expect(init.stderr).toBe('');
    const initDoc = JSON.parse(init.stdout.trim()) as { command: string; status: string; createdFiles: string[] };
    expect(initDoc.command).toBe('init');
    expect(initDoc.status).toBe('pass');
    expect(initDoc.createdFiles).toEqual([
      '.env.example',
      '.gitignore',
      'AGENTS.md',
      'README.md',
      'app/client/Counter.tsx',
      'app/client/entry.tsx',
      'app/routes/home.tsx',
      'app/routes/interactive.tsx',
      'package.json',
      'server/index.ts',
      'shared/contracts.ts',
      'tsconfig.json',
      'vite.config.ts',
    ]);

    redirectFrameworkDepsToTarballs(starterDir, packed);

    const install = await runBun(['install', '--no-env-file'], starterDir);
    expect(install.exitCode).toBe(0);
    expect(install.stderr).not.toContain('error:');

    const typecheck = await runBun(['run', 'typecheck'], starterDir);
    expect(typecheck.exitCode, `${typecheck.stdout}\n${typecheck.stderr}`).toBe(0);

    // Deliberately run check BEFORE build:vite to prove / and /api/health are independent of client build.
    const checkBeforeBuild = await runBun(['x', '--bun', 'doct-velora', 'check', '--json'], starterDir);
    expect(checkBeforeBuild.exitCode).toBe(0);
    expect((JSON.parse(checkBeforeBuild.stdout.trim()) as { diagnostics: unknown[] }).diagnostics).toEqual([]);

    const buildVite = await runBun(['run', 'build:vite'], starterDir);
    expect(buildVite.exitCode).toBe(0);
    expect(existsSync(join(starterDir, 'dist/client/.vite/manifest.json'))).toBe(true);

    const check = await runBun(['run', 'check'], starterDir);
    expect(check.exitCode).toBe(0);
    expect((JSON.parse(check.stdout.trim()) as { diagnostics: unknown[] }).diagnostics).toEqual([]);

    const context = await runBun(['run', 'context'], starterDir);
    expect(context.exitCode).toBe(0);

    const server = Bun.spawn([process.execPath, 'server/index.ts'], {
      cwd: starterDir,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, PORT: '0' },
    });
    let base = '';
    try {
      const reader = server.stdout.getReader();
      const decoder = new TextDecoder();
      for (let i = 0; i < 50 && base === ''; i += 1) {
        const { value, done } = await reader.read();
        if (done) break;
        const match = decoder.decode(value).match(/http:\/\/127\.0\.0\.1:(\d+)/);
        if (match) base = `http://127.0.0.1:${match[1]}`;
      }
      expect(base).not.toBe('');

      const healthRes = await fetch(`${base}/api/health`);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ ok: true, status: 'healthy', app: 'beta3-starter' });

      const homeRes = await fetch(`${base}/`);
      expect(homeRes.status).toBe(200);
      expect(homeRes.headers.get('content-type')).toContain('text/html');
      const homeHtml = await homeRes.text();
      expect(homeHtml).toContain('<title>beta3-starter</title>');
      expect(homeHtml).toContain('<h1>beta3-starter</h1>');
      expect(homeHtml).toContain('Zero-JS SSR route powered by Velora');
      expect(homeHtml).toContain('href="/interactive"');
      expect(homeHtml).not.toMatch(/<script\b/i);

      const interactiveRes = await fetch(`${base}/interactive`);
      expect(interactiveRes.status).toBe(200);
      expect(interactiveRes.headers.get('content-type')).toContain('text/html');
      const interactiveHtml = await interactiveRes.text();
      expect(interactiveHtml).toContain('data-velora-hydration-boundary="true"');
      expect(interactiveHtml).toMatch(/Count: (?:<!-- -->)?0/);
      expect(interactiveHtml).toContain('id="velora-data"');
      const scriptMatch = interactiveHtml.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/);
      expect(scriptMatch).not.toBeNull();
      const assetRes = await fetch(`${base}${scriptMatch![1]}`);
      expect(assetRes.status).toBe(200);
      expect((await assetRes.text()).length).toBeGreaterThan(0);

      const softNavRes = await fetch(`${base}/__velora/data?path=/`, { headers: { 'x-velora-data': '1' } });
      expect(softNavRes.status).toBe(200);
      const softNav = await softNavRes.json() as { schemaVersion: number; routeKey: string };
      expect(softNav.schemaVersion).toBe(1);
      expect(softNav.routeKey).toBe('GET:/');
    } finally {
      server.kill('SIGTERM');
      const exitCode = await server.exited;
      expect(exitCode).toBe(0);
    }
  }, 180_000);
});
