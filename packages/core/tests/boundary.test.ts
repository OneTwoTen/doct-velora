import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadConfig } from '../src/config';
import { loadTsconfigAliases, scanBoundary } from '../src/index';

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

describe('Renderer client subpath boundary allowlist', () => {
  test('allows @doct-velora/renderer-react/router while blocking the SSR entry under workspace aliases', async () => {
    const base = mkdtempSync(join(tmpdir(), 'velora-router-boundary-'));
    const dir = join(base, 'consumer');
    try {
      // Mirrors a consumer app whose tsconfig aliases the renderer package into a workspace SSR entry.
      writeFileSync(join(base, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: {
            '@doct-velora/core': ['packages/core/src/index.ts'],
            '@doct-velora/renderer-react': ['packages/renderer-react/src/index.ts'],
          },
        },
      }));
      mkdirSync(join(dir, 'app/routes'), { recursive: true });
      writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          baseUrl: '..',
          paths: {
            '@doct-velora/core': ['packages/core/src/index.ts'],
            '@doct-velora/renderer-react': ['packages/renderer-react/src/index.ts'],
          },
        },
      }));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({
        name: '@doct-velora/consumer-fixture',
        private: true,
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      }));
      const clientRoute = join(dir, 'app/routes/client-router.tsx');
      const ssrRoute = join(dir, 'app/routes/ssr-entry.tsx');
      writeFileSync(clientRoute, [
        "import type { RouteConfig } from '@doct-velora/core';",
        "import { Link } from '@doct-velora/renderer-react/router';",
        "import { compileRouteMatcher } from '@doct-velora/renderer-react/router-core';",
        'export const Page = () => [Link, compileRouteMatcher];',
        'export type Config = RouteConfig;',
        '',
      ].join('\n'));
      writeFileSync(ssrRoute, "import { renderHtml } from '@doct-velora/renderer-react';\nexport const x = renderHtml;\n");

      const config = loadConfig({
        name: '@doct-velora/consumer-fixture',
        rootDir: dir,
        routeGlob: 'app/routes/**/*.{ts,tsx}',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const result = await scanBoundary({ config, files: [clientRoute, ssrRoute] });
      expect(result.boundaryDiagnostics.map((d) => d.file)).toEqual(['app/routes/ssr-entry.tsx']);
      expect(result.boundaryDiagnostics[0]?.importChain).toEqual([
        'app/routes/ssr-entry.tsx',
        '@doct-velora/renderer-react',
      ]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('parses JSONC tsconfig comments without mangling glob strings containing /*', () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-tsconfig-jsonc-'));
    try {
      const tsconfig = join(dir, 'tsconfig.json');
      writeFileSync(tsconfig, [
        '{',
        '  // line comment',
        '  "compilerOptions": {',
        '    /* block comment */',
        '    "baseUrl": ".",',
        '    "paths": { "@fixture/*": ["./src/*"] }',
        '  },',
        '  "include": ["app/**/*"]',
        '}',
        '',
      ].join('\n'));
      expect(loadTsconfigAliases(dir, tsconfig)).toEqual({ '@fixture': 'src' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('allows type-only @doct-velora/core imports/exports but rejects runtime value imports', async () => {
    const base = mkdtempSync(join(tmpdir(), 'velora-core-typeonly-'));
    const dir = join(base, 'consumer');
    try {
      mkdirSync(join(dir, 'app/routes'), { recursive: true });
      writeFileSync(join(base, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: {
            '@velora/core': ['packages/core/src/index.ts'],
          },
        },
      }));
      writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          baseUrl: '..',
          paths: {
            '@velora/core': ['packages/core/src/index.ts'],
          },
        },
      }));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({
        name: '@doct-velora/core-typeonly-fixture',
        private: true,
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      }));

      const typeOnly = join(dir, 'app/routes/type-only.tsx');
      const value = join(dir, 'app/routes/value.tsx');
      const aliasTypeOnly = join(dir, 'app/routes/alias-type-only.tsx');
      const aliasValue = join(dir, 'app/routes/alias-value.tsx');
      const routerSafe = join(dir, 'app/routes/router-safe.tsx');
      writeFileSync(typeOnly, [
        "import type { VeloraConfig } from '@doct-velora/core';",
        "export type { BoundaryConfig } from '@doct-velora/core';",
        'export type Config = VeloraConfig;',
        '',
      ].join('\n'));
      writeFileSync(value, "import { loadConfig } from '@doct-velora/core';\nexport const config = loadConfig;\n");
      writeFileSync(aliasTypeOnly, "import type { VeloraConfig } from '@velora/core';\nexport type Config = VeloraConfig;\n");
      writeFileSync(aliasValue, "import { loadConfig } from '@velora/core';\nexport const config = loadConfig;\n");
      writeFileSync(routerSafe, [
        "import { Link } from '@doct-velora/renderer-react/router';",
        "import { compileRouteMatcher } from '@doct-velora/renderer-react/router-core';",
        'export const Page = () => [Link, compileRouteMatcher];',
        '',
      ].join('\n'));

      const config = loadConfig({
        name: '@doct-velora/core-typeonly-fixture',
        rootDir: dir,
        routeGlob: 'app/routes/**/*.{ts,tsx}',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const result = await scanBoundary({ config, files: [typeOnly, value, aliasTypeOnly, aliasValue, routerSafe] });
      expect(result.boundaryDiagnostics.map((d) => [d.file, d.importChain?.[1]])).toEqual([
        ['app/routes/alias-value.tsx', '@velora/core'],
        ['app/routes/value.tsx', '@doct-velora/core'],
      ]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('allows inline type-only clauses but rejects mixed, empty, and bare type value clauses', async () => {
    const base = mkdtempSync(join(tmpdir(), 'velora-core-inline-typeonly-'));
    const dir = join(base, 'consumer');
    try {
      mkdirSync(join(dir, 'app/routes'), { recursive: true });
      writeFileSync(join(base, 'tsconfig.json'), JSON.stringify({
        compilerOptions: { baseUrl: '.', paths: { '@velora/core': ['packages/core/src/index.ts'] } },
      }));
      writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({
        compilerOptions: { baseUrl: '..', paths: { '@velora/core': ['packages/core/src/index.ts'] } },
      }));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({
        name: '@doct-velora/core-inline-typeonly-fixture',
        private: true,
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      }));

      const inlineTypeOnly = join(dir, 'app/routes/inline-type-only.tsx');
      const inlineMixed = join(dir, 'app/routes/inline-mixed.tsx');
      const inlineEmpty = join(dir, 'app/routes/inline-empty.tsx');
      const inlineBareType = join(dir, 'app/routes/inline-bare-type.tsx');
      const exportMixed = join(dir, 'app/routes/export-mixed.tsx');
      const aliasInlineTypeOnly = join(dir, 'app/routes/alias-inline-type-only.tsx');
      const aliasInlineMixed = join(dir, 'app/routes/alias-inline-mixed.tsx');
      writeFileSync(inlineTypeOnly, [
        "import { type VeloraConfig } from '@doct-velora/core';",
        "import { type BoundaryConfig as BConfig, type VeloraConfig as VConfig } from '@doct-velora/core';",
        "export { type BoundaryConfig } from '@doct-velora/core';",
        'export type Config = VeloraConfig | BConfig | VConfig;',
        '',
      ].join('\n'));
      writeFileSync(inlineMixed, "import { type VeloraConfig, loadConfig } from '@doct-velora/core';\nexport const c = loadConfig;\n");
      writeFileSync(inlineEmpty, "import {} from '@doct-velora/core';\n");
      writeFileSync(inlineBareType, "import { type } from '@doct-velora/core';\nexport const t = type;\n");
      writeFileSync(exportMixed, "export { type VeloraConfig, loadConfig } from '@doct-velora/core';\n");
      writeFileSync(aliasInlineTypeOnly, "import { type VeloraConfig } from '@velora/core';\nexport type Config = VeloraConfig;\n");
      writeFileSync(aliasInlineMixed, "import { type VeloraConfig, loadConfig } from '@velora/core';\nexport const c = loadConfig;\n");

      const config = loadConfig({
        name: '@doct-velora/core-inline-typeonly-fixture',
        rootDir: dir,
        routeGlob: 'app/routes/**/*.{ts,tsx}',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const result = await scanBoundary({
        config,
        files: [
          inlineTypeOnly,
          inlineMixed,
          inlineEmpty,
          inlineBareType,
          exportMixed,
          aliasInlineTypeOnly,
          aliasInlineMixed,
        ],
      });
      expect(result.boundaryDiagnostics.map((d) => [d.file, d.importChain?.[1]])).toEqual([
        ['app/routes/alias-inline-mixed.tsx', '@velora/core'],
        ['app/routes/export-mixed.tsx', '@doct-velora/core'],
        ['app/routes/inline-bare-type.tsx', '@doct-velora/core'],
        ['app/routes/inline-empty.tsx', '@doct-velora/core'],
        ['app/routes/inline-mixed.tsx', '@doct-velora/core'],
      ]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

describe('Alias outside rootDir and JSONC trailing commas', () => {
  test('flags app -> sibling server alias outside rootDir while keeping external aliases valid', async () => {
    const base = mkdtempSync(join(tmpdir(), 'velora-sibling-server-'));
    const appRoot = join(base, 'apps/web');
    try {
      mkdirSync(join(appRoot, 'app/routes'), { recursive: true });
      mkdirSync(join(base, 'server/services'), { recursive: true });
      mkdirSync(join(base, 'vendor/ext'), { recursive: true });
      writeFileSync(join(base, 'server/services/db.ts'), 'export const db = { secret: "VELORA_SERVER_SECRET" };\n');
      writeFileSync(join(base, 'vendor/ext/index.ts'), 'export const helper = 1;\n');
      writeFileSync(join(appRoot, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          baseUrl: '../..',
          paths: {
            '@sibling-server/*': ['server/*'],
            '@external/*': ['vendor/ext/*'],
          },
        },
      }));
      const tsconfigAlias = join(appRoot, 'app/routes/tsconfig-alias.tsx');
      const boundaryAlias = join(appRoot, 'app/routes/boundary-alias.tsx');
      const externalAlias = join(appRoot, 'app/routes/external-alias.tsx');
      writeFileSync(tsconfigAlias, "import { db } from '@sibling-server/services/db';\nexport const x = db;\n");
      writeFileSync(boundaryAlias, "import { db } from '@business-server/services/db';\nexport const y = db;\n");
      writeFileSync(externalAlias, "import { helper } from '@external/index';\nexport const z = helper;\n");

      const config = loadConfig({
        name: '@doct-velora/monorepo-web',
        rootDir: appRoot,
        routeGlob: 'app/routes/**/*.{ts,tsx}',
        boundary: {
          forbidden: ['app/ -> server/'],
          allowed: ['server/ -> app/'],
          aliases: { '@business-server': '../../server' },
        },
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const result = await scanBoundary({ config, files: [tsconfigAlias, boundaryAlias, externalAlias] });
      expect(result.boundaryDiagnostics.map((d) => d.file)).toEqual([
        'app/routes/boundary-alias.tsx',
        'app/routes/tsconfig-alias.tsx',
      ]);
      expect(result.boundaryDiagnostics.every((d) => d.code === 'VELORA_BOUNDARY_VIOLATION')).toBe(true);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('parses JSONC tsconfig with BOM, comments, quoted comment markers, and trailing commas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'velora-tsconfig-jsonc-commas-'));
    try {
      const tsconfig = join(dir, 'tsconfig.json');
      writeFileSync(tsconfig, [
        '\uFEFF{',
        '  // line comment with "quotes" and /* marker */',
        '  "compilerOptions": {',
        '    /* block comment */',
        '    "baseUrl": ".",',
        '    "paths": {',
        '      "@fixture/*": ["./src/*",],',
        '      "@comment/*": ["./src/http://example/*"],',
        '    },',
        '  },',
        '  "include": ["app/**/*",],',
        '}',
        '',
      ].join('\n'));
      expect(loadTsconfigAliases(dir, tsconfig)).toEqual({
        '@comment': 'src/http:/example',
        '@fixture': 'src',
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('flags bare tsconfig and boundary aliases to the outside server directory itself while ignoring external aliases', async () => {
    const base = mkdtempSync(join(tmpdir(), 'velora-bare-server-alias-'));
    const appRoot = join(base, 'apps/web');
    try {
      mkdirSync(join(appRoot, 'app/routes'), { recursive: true });
      mkdirSync(join(base, 'server/services'), { recursive: true });
      mkdirSync(join(base, 'vendor/ext'), { recursive: true });
      writeFileSync(join(base, 'server/index.ts'), 'export const db = { secret: "VELORA_SERVER_SECRET" };\n');
      writeFileSync(join(base, 'server/services/db.ts'), 'export const db = 1;\n');
      writeFileSync(join(base, 'vendor/ext/index.ts'), 'export const helper = 1;\n');
      writeFileSync(join(appRoot, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          baseUrl: '../..',
          paths: {
            '@sibling-server-dir': ['server'],
            '@sibling-server/*': ['server/*'],
            '@external/*': ['vendor/ext/*'],
          },
        },
      }));
      const bareTsconfig = join(appRoot, 'app/routes/bare-tsconfig.tsx');
      const bareBoundary = join(appRoot, 'app/routes/bare-boundary.tsx');
      const subpathTsconfig = join(appRoot, 'app/routes/subpath-tsconfig.tsx');
      const externalTsconfig = join(appRoot, 'app/routes/external-tsconfig.tsx');
      const externalBoundary = join(appRoot, 'app/routes/external-boundary.tsx');
      writeFileSync(bareTsconfig, "import { db } from '@sibling-server-dir';\nexport const a = db;\n");
      writeFileSync(bareBoundary, "import { db } from '@business-server';\nexport const b = db;\n");
      writeFileSync(subpathTsconfig, "import { db } from '@sibling-server/services/db';\nexport const c = db;\n");
      writeFileSync(externalTsconfig, "import { helper } from '@external/index';\nexport const d = helper;\n");
      writeFileSync(externalBoundary, "import { helper } from '@business-external';\nexport const e = helper;\n");

      const config = loadConfig({
        name: '@doct-velora/monorepo-web',
        rootDir: appRoot,
        routeGlob: 'app/routes/**/*.{ts,tsx}',
        boundary: {
          forbidden: ['app/ -> server/'],
          allowed: ['server/ -> app/'],
          aliases: {
            '@business-server': '../../server',
            '@business-external': '../../vendor/ext',
          },
        },
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const result = await scanBoundary({
        config,
        files: [bareTsconfig, bareBoundary, subpathTsconfig, externalTsconfig, externalBoundary],
      });
      expect(result.boundaryDiagnostics.map((d) => d.file)).toEqual([
        'app/routes/bare-boundary.tsx',
        'app/routes/bare-tsconfig.tsx',
        'app/routes/subpath-tsconfig.tsx',
      ]);
      expect(result.boundaryDiagnostics.every((d) => d.code === 'VELORA_BOUNDARY_VIOLATION')).toBe(true);
      expect(result.boundaryDiagnostics.find((d) => d.file === 'app/routes/bare-tsconfig.tsx')?.importChain?.[1])
        .toContain('/server/index.ts');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('flags a bare directory alias to a configured sibling serverDir', async () => {
    const base = mkdtempSync(join(tmpdir(), 'velora-configured-server-alias-'));
    const appRoot = join(base, 'apps/web');
    try {
      mkdirSync(join(appRoot, 'app/routes'), { recursive: true });
      mkdirSync(join(base, 'api-server'), { recursive: true });
      writeFileSync(join(base, 'api-server/index.ts'), 'export const db = 1;\n');
      writeFileSync(join(appRoot, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          baseUrl: '../..',
          paths: { '@api': ['api-server'] },
        },
      }));
      const appRoute = join(appRoot, 'app/routes/bare-configured.tsx');
      writeFileSync(appRoute, "import { db } from '@api';\nexport const x = db;\n");

      const config = loadConfig({
        name: '@doct-velora/monorepo-web',
        rootDir: appRoot,
        serverDir: 'api-server',
        routeGlob: 'app/routes/**/*.{ts,tsx}',
        env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
      });
      const result = await scanBoundary({ config, files: [appRoute] });
      expect(result.boundaryDiagnostics.map((d) => [d.file, d.code])).toEqual([
        ['app/routes/bare-configured.tsx', 'VELORA_BOUNDARY_VIOLATION'],
      ]);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
