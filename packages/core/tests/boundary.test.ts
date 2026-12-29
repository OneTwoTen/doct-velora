import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfig } from '../src/config';
import { scanBoundary } from '../src/index';

const tmpRoot = resolve(import.meta.dir, '../../../examples/gate-b-fixture/tests/fixtures/boundary-unit');
rmSync(tmpRoot, { recursive: true, force: true });

function write(rel: string, content: string): string {
  const full = resolve(tmpRoot, rel);
  mkdirSync(resolve(full, '..'), { recursive: true });
  writeFileSync(full, content, 'utf8');
  return full;
}

describe('T2 static boundary guard (AST, no execution)', () => {
  test('direct app/ -> server/ import produces VELORA_BOUNDARY_VIOLATION with file, line, hint', async () => {
    const file = write('app/routes/direct.ts', "import { secret } from '../../server/services/secret';\nexport const x = secret;\n");
    const files = [file];
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: tmpRoot,
      routeGlob: 'none',
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const result = await scanBoundary({ config, files });
    expect(result.ok).toBe(false);
    expect(result.boundaryDiagnostics.length).toBeGreaterThanOrEqual(1);
    const d = result.boundaryDiagnostics[0]!;
    expect(d.code).toBe('VELORA_BOUNDARY_VIOLATION');
    expect(d.severity).toBe('error');
    expect(d.file).toContain('app/routes/direct.ts');
    expect(d.line).toBe(1);
    expect(d.hint.length).toBeGreaterThan(0);
  });

  test('transitive app/ -> shared/ -> server/ chain flagged with originating app/ import', async () => {
    const appFile = write('app/routes/transitive.ts', "import { helper } from '../../shared/helpers/chain';\nexport const x = helper;\n");
    const sharedFile = write('shared/helpers/chain.ts', "export { secret } from '../../server/services/secret';\nexport const helper = 1;\n");
    const serverFile = write('server/services/secret.ts', 'export const secret = "sentinel";\n');
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: tmpRoot,
      routeGlob: 'none',
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const result = await scanBoundary({ config, files: [appFile, sharedFile, serverFile] });
    expect(result.ok).toBe(false);
    const d = result.boundaryDiagnostics.find((item) => item.file.includes('app/routes/transitive.ts'));
    expect(d).toBeDefined();
    expect(d?.line).toBe(1);
    expect(d?.importChain?.length).toBeGreaterThanOrEqual(3);
  });

  test('barrel re-exports, tsconfig aliases, static dynamic import(), and fail-closed computed import()', async () => {
    const barrel = write('app/routes/barrel.ts', "export * from '../../shared/index';\n");
    const sharedIndex = write('shared/index.ts', "export { secret } from '@server/services/secret';\n");
    const dynamicStatic = write('app/routes/dynamic.ts', "export const load = () => import('@server/services/secret');\n");
    const computed = write('app/routes/computed.ts', "export const load = (spec: string) => import(spec);\n");
    const serverFile = write('server/services/secret.ts', 'export const secret = 1;\n');
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: tmpRoot,
      routeGlob: 'none',
      boundary: {
        forbidden: ['app/ -> server/'],
        allowed: ['server/ -> app/'],
        aliases: { '@server': 'server' },
      },
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const result = await scanBoundary({ config, files: [barrel, sharedIndex, dynamicStatic, computed, serverFile] });
    const files = result.boundaryDiagnostics.map((d) => d.file);
    expect(files.some((f) => f.includes('app/routes/barrel.ts'))).toBe(true);
    expect(files.some((f) => f.includes('app/routes/dynamic.ts'))).toBe(true);
    expect(files.some((f) => f.includes('app/routes/computed.ts'))).toBe(true);
  });

  test('server/ -> app/ contract import passes with 0 diagnostics', async () => {
    const serverFile = write('server/services/reader.ts', "import type { FixtureItem } from '../../app/routes/contract';\nexport const read = (item: FixtureItem) => item.id;\n");
    const appFile = write('app/routes/contract.ts', 'export interface FixtureItem { id: string }\n');
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: tmpRoot,
      routeGlob: 'none',
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const result = await scanBoundary({ config, files: [serverFile, appFile] });
    expect(result.ok).toBe(true);
    expect(result.boundaryDiagnostics).toEqual([]);
    expect(result.secretLeakDiagnostics).toEqual([]);
  });

  test('static server-only env reference in app/ produces VELORA_SECRET_LEAK without echoing value', async () => {
    const appFile = write('app/routes/leak.ts', 'export const leaked = process.env.VELORA_SERVER_SECRET;\n');
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: tmpRoot,
      routeGlob: 'none',
      boundary: {
        forbidden: ['app/ -> server/'],
        allowed: ['server/ -> app/'],
        secretValues: ['gate-b-server-only-sentinel-do-not-expose'],
      },
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const result = await scanBoundary({
      config,
      files: [appFile],
      artifacts: [write('dist/client/assets/leak.js', 'const s="gate-b-server-only-sentinel-do-not-expose";')],
    });
    expect(result.ok).toBe(false);
    const secret = result.secretLeakDiagnostics[0];
    expect(secret?.code).toBe('VELORA_SECRET_LEAK');
    expect(secret?.severity).toBe('error');
    expect(secret?.source === 'ast' || secret?.source === 'bundle').toBe(true);
    expect(JSON.stringify(result.secretLeakDiagnostics)).not.toContain('gate-b-server-only-sentinel-do-not-expose');
  });

  test('detects Bun.env and import.meta.env server-only references in app/', async () => {
    const appFile = write(
      'app/routes/bun-env-leak.ts',
      'export const a = Bun.env.VELORA_SERVER_SECRET;\nexport const b = import.meta.env.DATABASE_URL;\nexport const c = Bun.env["SERVER_TOKEN"];\n',
    );
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: tmpRoot,
      routeGlob: 'none',
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const result = await scanBoundary({ config, files: [appFile] });
    expect(result.ok).toBe(false);
    const envNames = result.secretLeakDiagnostics.map((d) => d.envName);
    expect(envNames).toContain('VELORA_SERVER_SECRET');
    expect(envNames).toContain('DATABASE_URL');
    expect(envNames).toContain('SERVER_TOKEN');
  });

  test('resolves tsconfig.json compilerOptions.paths aliases pointing into server/', async () => {
    const tsconfigFile = write(
      'tsconfig.json',
      JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: { '@internal-server/*': ['server/*'] },
        },
      }),
    );
    const appFile = write('app/routes/tsconfig-alias.ts', "import { db } from '@internal-server/services/db';\nexport const x = db;\n");
    const serverFile = write('server/services/db.ts', 'export const db = 1;\n');
    const config = loadConfig({
      name: '@doct-velora/core',
      rootDir: tmpRoot,
      routeGlob: 'none',
      env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
    });
    const result = await scanBoundary({ config, files: [appFile, serverFile], tsconfigPath: tsconfigFile });
    expect(result.ok).toBe(false);
    expect(result.boundaryDiagnostics.some((d) => d.file.includes('app/routes/tsconfig-alias.ts'))).toBe(true);
  });
});
