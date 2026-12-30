import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { Diagnostic } from '@doct-velora/core';

export interface InitOptions {
  readonly cwd: string;
  readonly targetDir?: string;
  readonly name?: string;
}

export interface InitReport {
  readonly schemaVersion: 1;
  readonly command: 'init';
  readonly status: 'pass' | 'invalid';
  readonly exitCode: 0 | 2;
  readonly diagnostics: readonly Diagnostic[];
  readonly summary: {
    readonly errors: number;
    readonly warnings: number;
    readonly checksRun: number;
    readonly checksPassed: number;
    readonly durationMs: number;
    readonly artifacts: readonly string[];
  };
  readonly packageName: string | null;
  readonly targetDir: string | null;
  readonly createdFiles: readonly string[];
}

const VALID_PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

function derivePackageName(dirName: string): string {
  const cleaned = dirName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'velora-app';
}

function invalidResult(
  started: number,
  message: string,
  hint: string,
  file: string | null = null,
): InitReport {
  return {
    schemaVersion: 1,
    command: 'init',
    status: 'invalid',
    exitCode: 2,
    diagnostics: [
      {
        code: 'VELORA_CLI_INVALID_FLAG',
        severity: 'error',
        file,
        line: null,
        message,
        hint,
      },
    ],
    summary: {
      errors: 1,
      warnings: 0,
      checksRun: 1,
      checksPassed: 0,
      durationMs: Number((performance.now() - started).toFixed(2)),
      artifacts: [],
    },
    packageName: null,
    targetDir: file,
    createdFiles: [],
  };
}

function buildTemplates(packageName: string): Record<string, string> {
  const pkg = {
    name: packageName,
    version: '0.1.0',
    private: true,
    type: 'module',
    scripts: {
      dev: 'bun --watch server/index.ts',
      start: 'bun server/index.ts',
      typecheck: 'tsc --noEmit -p tsconfig.json',
      check: 'doct-velora check --json',
      context: 'doct-velora context --json',
    },
    velora: {
      env: {
        singleSource: 'bun',
        exposeToClientPrefix: 'VITE_',
        forbidInClient: ['VELORA_SERVER_SECRET'],
      },
    },
    dependencies: {
      elysia: '1.4.34',
      react: '19.3.1',
      'react-dom': '19.3.1',
    },
    devDependencies: {
      '@types/bun': '1.5.0',
      '@types/react': '19.3.4',
      '@types/react-dom': '19.3.0',
      typescript: '7.1.2',
    },
  };

  const tsconfig = {
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      jsx: 'react-jsx',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: ['bun-types'],
      paths: {
        '@app/*': ['./app/*'],
        '@shared/*': ['./shared/*'],
      },
    },
    include: ['app/**/*.ts', 'app/**/*.tsx', 'server/**/*.ts', 'shared/**/*.ts'],
  };

  return {
    '.env.example': [
      '# Local development environment variables (never commit .env)',
      'PORT=3000',
      'VELORA_SERVER_SECRET=replace-with-local-dev-secret',
      'VITE_PUBLIC_APP_NAME=' + packageName,
      '',
    ].join('\n'),
    '.gitignore': ['node_modules/', 'dist/', '.env', '.env.*', '!.env.example', '*.log', ''].join('\n'),
    'AGENTS.md': [
      `# AGENTS.md — ${packageName}`,
      '',
      'Starter application scaffolded with `doct-velora init` (100% Bun 1.5.x toolchain).',
      '',
      '## Layout & Guardrails',
      '',
      '- `server/` — backend entrypoint (Elysia + Bun). Never import `server/` from `app/`.',
      '- `app/routes/` — UI routes. Default to `hydration: false` (zero client JS) unless interactive.',
      '- `shared/` — shared types and serializable contracts only.',
      '- Run `doct-velora context --json` before editing and `doct-velora check --json` before finishing.',
      '- Do not leak `VELORA_SERVER_SECRET` or server-only modules into client code.',
      '',
    ].join('\n'),
    'app/routes/home.tsx': [
      "import type { HealthResponse } from '../../shared/contracts';",
      '',
      'export interface HomeData {',
      '  readonly heading: string;',
      '  readonly health: HealthResponse;',
      '}',
      '',
      'export const config = {',
      "  path: '/',",
      "  method: 'GET',",
      '  hydration: false,',
      '  seo: {',
      `    title: '${packageName}',`,
      "    description: 'Zero-JS streaming SSR starter route powered by Velora.',",
      "    canonical: '/',",
      '  },',
      '} as const;',
      '',
      'export const metadata = {',
      "  policy: 'public',",
      "  scope: 'scoped',",
      "  title: 'Home',",
      "  tags: ['ssr', 'zero-js'],",
      '} as const;',
      '',
      'export const loader = async (): Promise<HomeData> => ({',
      `  heading: '${packageName}',`,
      "  health: { ok: true, status: 'healthy', app: '" + packageName + "' },",
      '});',
      '',
      'export function Page(data: HomeData) {',
      '  return (',
      '    <main>',
      '      <h1>{data.heading}</h1>',
      '      <p>Zero-JS SSR route powered by Velora (Bun 1.5.x + Elysia + React 19).</p>',
      '      <p>Status: {data.health.status}</p>',
      '    </main>',
      '  );',
      '}',
      '',
    ].join('\n'),
    'app/routes/interactive.tsx': [
      "import { useState } from 'react';",
      '',
      'export interface InteractiveData {',
      '  readonly initialCount: number;',
      '}',
      '',
      'export const config = {',
      "  path: '/interactive',",
      "  method: 'GET',",
      '  hydration: true,',
      '  seo: {',
      `    title: '${packageName} — Interactive',`,
      "    description: 'Opt-in hydrated route powered by Velora.',",
      "    canonical: '/interactive',",
      '  },',
      '} as const;',
      '',
      'export const metadata = {',
      "  policy: 'public',",
      "  scope: 'scoped',",
      "  title: 'Interactive',",
      "  tags: ['ssr', 'hydrated'],",
      '} as const;',
      '',
      'export const loader = async (): Promise<InteractiveData> => ({',
      '  initialCount: 0,',
      '});',
      '',
      'export function Page(data: InteractiveData) {',
      '  const [count, setCount] = useState(data.initialCount);',
      '  return (',
      '    <button type="button" onClick={() => setCount((n) => n + 1)}>',
      '      Count: {count}',
      '    </button>',
      '  );',
      '}',
      '',
    ].join('\n'),
    'package.json': `${JSON.stringify(pkg, null, 2)}\n`,
    'server/index.ts': [
      "import { Elysia } from 'elysia';",
      "import type { HealthResponse } from '../shared/contracts';",
      '',
      'const port = Number(process.env.PORT ?? 3000);',
      '',
      'export const app = new Elysia().get("/api/health", (): HealthResponse => ({',
      '  ok: true,',
      "  status: 'healthy',",
      `  app: '${packageName}',`,
      '}));',
      '',
      'if (import.meta.main) {',
      '  const server = app.listen(port);',
      '  const shutdown = () => {',
      '    server.stop(false);',
      '    process.exit(0);',
      '  };',
      "  process.once('SIGTERM', shutdown);",
      "  process.once('SIGINT', shutdown);",
      '  console.log(`${process.env.VITE_PUBLIC_APP_NAME ?? ' + JSON.stringify(packageName) + '} listening on http://localhost:${port}`);',
      '}',
      '',
    ].join('\n'),
    'shared/contracts.ts': [
      'export interface HealthResponse {',
      '  readonly ok: boolean;',
      "  readonly status: 'healthy' | 'degraded';",
      '  readonly app: string;',
      '}',
      '',
    ].join('\n'),
    'tsconfig.json': `${JSON.stringify(tsconfig, null, 2)}\n`,
  };
}

/** Deterministic, dependency-free project scaffolder (`doct-velora init`). */
export function runInit(options: InitOptions): InitReport {
  const started = performance.now();
  const rawTarget = options.targetDir?.trim();

  if (!rawTarget) {
    return invalidResult(
      started,
      'Missing target directory for `doct-velora init`.',
      'Use: doct-velora init <target-dir> [--name <pkg>] [--json]',
    );
  }

  if (rawTarget.includes('\0')) {
    return invalidResult(
      started,
      'Target directory path contains a null byte.',
      'Provide a valid relative or absolute directory path.',
    );
  }

  const resolvedTarget = resolve(options.cwd, rawTarget);
  const packageName = options.name?.trim() || derivePackageName(basename(resolvedTarget));

  if (!VALID_PACKAGE_NAME.test(packageName)) {
    return invalidResult(
      started,
      `Invalid package name: "${packageName}".`,
      'Use lowercase npm package naming (e.g. my-velora-app or @scope/my-app).',
      resolvedTarget,
    );
  }

  if (existsSync(resolvedTarget)) {
    const stat = statSync(resolvedTarget);
    if (!stat.isDirectory()) {
      return invalidResult(
        started,
        `Target path already exists and is not a directory: ${rawTarget}.`,
        'Choose a new or empty directory for `doct-velora init`.',
        resolvedTarget,
      );
    }
    const existing = readdirSync(resolvedTarget);
    if (existing.length > 0) {
      return invalidResult(
        started,
        `Target directory is not empty: ${rawTarget}.`,
        'Refusing to overwrite existing files. Provide a new or empty directory.',
        resolvedTarget,
      );
    }
  }

  const templates = buildTemplates(packageName);
  const createdFiles = Object.keys(templates).sort();

  for (const relPath of createdFiles) {
    const content = templates[relPath];
    if (content === undefined) continue;
    const fullPath = join(resolvedTarget, relPath);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content, 'utf8');
  }

  return {
    schemaVersion: 1,
    command: 'init',
    status: 'pass',
    exitCode: 0,
    diagnostics: [],
    summary: {
      errors: 0,
      warnings: 0,
      checksRun: 1,
      checksPassed: 1,
      durationMs: Number((performance.now() - started).toFixed(2)),
      artifacts: createdFiles,
    },
    packageName,
    targetDir: resolvedTarget,
    createdFiles,
  };
}
