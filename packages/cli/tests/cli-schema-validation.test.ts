import { afterAll, describe, expect, test } from 'bun:test';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ValidateFunction } from 'ajv';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '../../..');
const CLI_ENTRY = resolve(ROOT, 'packages/cli/src/index.ts');
const GATE_B_PKG = resolve(ROOT, 'examples/gate-b-fixture/package.json');
const GATE_C_ROOT = resolve(ROOT, 'examples/gate-c-fixture');

const CONTRACTS = {
  cliJson: resolve(ROOT, 'specs/002-gate-b-minimal-framework/contracts/cli-json-v1.schema.json'),
  contextManifest: resolve(ROOT, 'specs/003-gate-c-ai-dx-slice/contracts/context-manifest-v1.schema.json'),
  diagnosticsCatalog: resolve(ROOT, 'specs/003-gate-c-ai-dx-slice/contracts/diagnostics-catalog-v1.schema.json'),
  cliNdjson: resolve(ROOT, 'specs/003-gate-c-ai-dx-slice/contracts/cli-ndjson-v1.schema.json'),
} as const;

type ContractName = keyof typeof CONTRACTS;

// strictTypes: false avoids warnings for already-published conditional Gate B schemas;
// all other strict schema checks and draft 2020-12 validation stay enabled.
const ajv = new Ajv2020({ allErrors: true, strictTypes: false });
const validators: Record<ContractName, ValidateFunction> = {
  cliJson: ajv.compile(JSON.parse(readFileSync(CONTRACTS.cliJson, 'utf8')) as object),
  contextManifest: ajv.compile(JSON.parse(readFileSync(CONTRACTS.contextManifest, 'utf8')) as object),
  diagnosticsCatalog: ajv.compile(JSON.parse(readFileSync(CONTRACTS.diagnosticsCatalog, 'utf8')) as object),
  cliNdjson: ajv.compile(JSON.parse(readFileSync(CONTRACTS.cliNdjson, 'utf8')) as object),
};

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Real CLI binary invocation; VELORA_CLI_SUBTEST=1 prevents recursive `bun test` spawning. */
async function cli(args: readonly string[], cwd = ROOT): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([process.execPath, CLI_ENTRY, ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, VELORA_CLI_SUBTEST: '1' },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

function assertContract(name: ContractName, value: unknown): void {
  const validate = validators[name];
  const valid = validate(value);
  if (!valid) {
    throw new Error(`${name} validation failed: ${ajv.errorsText(validate.errors)}\n${JSON.stringify(value, null, 2)}`);
  }
  expect(valid).toBe(true);
}

async function expectJson(args: readonly string[], contract: ContractName, exitCode: number, status: string, cwd = ROOT): Promise<Record<string, unknown>> {
  const res = await cli(args, cwd);
  expect(res.exitCode).toBe(exitCode);
  const lines = res.stdout.trim().split('\n');
  expect(lines.length).toBe(1);
  const doc = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
  assertContract(contract, doc);
  expect(doc.status).toBe(status);
  expect(doc.exitCode).toBe(exitCode);
  return doc;
}

async function expectNdjson(args: readonly string[], command: string, exitCode: number, status: string, cwd = ROOT): Promise<Record<string, unknown>[]> {
  const res = await cli(args, cwd);
  expect(res.exitCode).toBe(exitCode);
  const lines = res.stdout.trim().split('\n');
  expect(lines.length).toBeGreaterThanOrEqual(3);
  const events: Record<string, unknown>[] = [];
  for (const line of lines) {
    const event = JSON.parse(line) as Record<string, unknown>;
    assertContract('cliNdjson', event);
    expect(event.command).toBe(command);
    events.push(event);
  }
  expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
  expect(events[0]?.type).toBe('start');
  expect(events[1]?.type).toBe('check');
  const last = events[events.length - 1];
  expect(last?.type).toBe('summary');
  expect(last?.exitCode).toBe(exitCode);
  expect((last?.data as Record<string, unknown>).status).toBe(status);
  expect(events.some((e) => e.type === 'diagnostic')).toBe(status !== 'pass');
  return events;
}

function makeFailingCheckFixture(): string {
  const dir = makeTempDir('velora-schema-fail-');
  mkdirSync(join(dir, 'app/routes'), { recursive: true });
  mkdirSync(join(dir, 'server'), { recursive: true });
  writeFileSync(join(dir, 'server/secret.ts'), 'export const SECRET = "VELORA_SERVER_SECRET";\n');
  writeFileSync(
    join(dir, 'app/routes/bad.tsx'),
    'import { SECRET } from "../../server/secret";\nexport const Page = () => SECRET;\n',
  );
  writeFileSync(
    join(dir, 'package.json'),
    `${JSON.stringify({
      name: 'schema-fail-fixture',
      private: true,
      velora: {
        env: {
          singleSource: 'bun',
          exposeToClientPrefix: 'VITE_',
          forbidInClient: ['VELORA_SERVER_SECRET'],
        },
      },
    }, null, 2)}\n`,
  );
  return dir;
}

function makeBrokenRouteImportFixture(): string {
  const dir = makeTempDir('velora-schema-route-load-');
  mkdirSync(join(dir, 'app/routes'), { recursive: true });
  writeFileSync(
    join(dir, 'app/routes/broken-import.tsx'),
    "import { missing } from './does-not-exist-runtime-dep';\nexport const Page = () => missing;\n",
  );
  writeFileSync(
    join(dir, 'app/routes/broken-throw.ts'),
    "throw new Error('VELORA_ROUTE_SENTINEL=do-not-leak-123');\n",
  );
  writeFileSync(
    join(dir, 'package.json'),
    `${JSON.stringify({
      name: 'schema-route-load-fixture',
      private: true,
      velora: {
        env: {
          singleSource: 'bun',
          exposeToClientPrefix: 'VITE_',
          forbidInClient: ['VELORA_SERVER_SECRET'],
        },
      },
    }, null, 2)}\n`,
  );
  return dir;
}

const RAW_IMPORT_ERROR = /Cannot find module|registry\.npmjs\.org|GET https?:\/\/|VELORA_ROUTE_SENTINEL|do-not-leak-123|\n\s+at /;

describe('Gate B/C CLI JSON & NDJSON contracts (Ajv draft 2020-12)', () => {
  test('all four Gate B/C JSON Schemas compile as draft 2020-12', () => {
    for (const name of Object.keys(CONTRACTS) as ContractName[]) {
      const raw = JSON.parse(readFileSync(CONTRACTS[name], 'utf8')) as Record<string, unknown>;
      expect(raw.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect((raw.properties as Record<string, { const?: unknown }>).schemaVersion?.const).toBe(1);
      expect(validators[name].errors).toBeNull();
    }
    expect((JSON.parse(readFileSync(CONTRACTS.cliNdjson, 'utf8')) as {
      properties: { command: { enum: string[] } };
    }).properties.command.enum).toContain('init');
  });

  test('check --json validates pass, fail, and invalid against cli-json-v1', async () => {
    const pass = await expectJson(['check', '--json', '--config', GATE_B_PKG], 'cliJson', 0, 'pass');
    expect(pass.diagnostics).toEqual([]);

    const failDir = makeFailingCheckFixture();
    const fail = await expectJson(['check', '--json', '--config', join(failDir, 'package.json')], 'cliJson', 1, 'fail');
    expect((fail.diagnostics as { code: string }[]).some((d) => d.code === 'VELORA_BOUNDARY_VIOLATION')).toBe(true);

    await expectJson(['check', '--json', '--config', '/nonexistent/velora-config.json'], 'cliJson', 2, 'invalid');
  });

  test('test and verify failure reports match cli-json-v1', async () => {
    for (const command of ['test', 'verify']) {
      const doc = await expectJson([command, '--json', '--config', GATE_B_PKG], 'cliJson', 1, 'fail');
      expect(doc.command).toBe(command);
    }
  });

  test('broken route imports produce schema-valid check/verify fail reports and sanitized NDJSON', async () => {
    const dir = makeBrokenRouteImportFixture();
    const config = join(dir, 'package.json');

    const json = await cli(['check', '--json', '--config', config], ROOT);
    expect(json.exitCode).toBe(1);
    const doc = JSON.parse(json.stdout) as Record<string, unknown>;
    assertContract('cliJson', doc);
    expect(doc.status).toBe('fail');
    expect(doc.exitCode).toBe(1);
    expect((doc.diagnostics as { code: string; file: string }[]).map((d) => [d.file, d.code])).toEqual([
      ['app/routes/broken-import.tsx', 'VELORA_ROUTE_INVALID'],
      ['app/routes/broken-throw.ts', 'VELORA_ROUTE_INVALID'],
    ]);
    expect(`${json.stdout}\n${json.stderr}`).not.toMatch(RAW_IMPORT_ERROR);

    const ndjson = await cli(['check', '--format', 'ndjson', '--config', config], ROOT);
    expect(ndjson.exitCode).toBe(1);
    const events = ndjson.stdout.trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(events.length).toBeGreaterThanOrEqual(5);
    for (const event of events) assertContract('cliNdjson', event);
    expect(events[0]?.type).toBe('start');
    expect(events[events.length - 1]?.type).toBe('summary');
    expect(events[events.length - 1]?.exitCode).toBe(1);
    expect((events[events.length - 1]?.data as Record<string, unknown>).status).toBe('fail');
    const diagnostics = events.filter((event) => event.type === 'diagnostic');
    expect(diagnostics).toHaveLength(2);
    expect((diagnostics[0]?.data as Record<string, unknown>).code).toBe('VELORA_ROUTE_INVALID');
    expect(`${ndjson.stdout}\n${ndjson.stderr}`).not.toMatch(RAW_IMPORT_ERROR);

    const verify = await cli(['verify', '--json', '--config', config], ROOT);
    expect(verify.exitCode).toBe(1);
    const verifyDoc = JSON.parse(verify.stdout) as Record<string, unknown>;
    assertContract('cliJson', verifyDoc);
    expect(verifyDoc.status).toBe('fail');
    expect((verifyDoc.diagnostics as { code: string }[]).some((d) => d.code === 'VELORA_ROUTE_INVALID')).toBe(true);
    expect(`${verify.stdout}\n${verify.stderr}`).not.toMatch(RAW_IMPORT_ERROR);
  });

  test('context --json validates pass and invalid against context-manifest-v1', async () => {
    const pass = await expectJson(
      ['context', '--json', '--scope', 'app/routes/home.tsx'],
      'contextManifest',
      0,
      'pass',
      GATE_C_ROOT,
    );
    expect(pass.command).toBe('context');

    await expectJson(
      ['context', '--json', '--scope', '../../etc/passwd'],
      'contextManifest',
      2,
      'invalid',
      GATE_C_ROOT,
    );

    const invalidConfig = await expectJson(
      ['context', '--json', '--config', '/nonexistent/velora-config.json'],
      'contextManifest',
      2,
      'invalid',
      GATE_C_ROOT,
    );
    expect((invalidConfig.diagnostics as { code: string }[])[0]?.code).toBe('VELORA_CONFIG_INVALID');
  });

  test('diagnostics --json validates pass and invalid against diagnostics-catalog-v1', async () => {
    const pass = await expectJson(['diagnostics', '--json'], 'diagnosticsCatalog', 0, 'pass');
    expect((pass.summary as { totalCodes: number }).totalCodes).toBe(17);

    await expectJson(['diagnostics', '--json', '--code', 'UNKNOWN_CODE'], 'diagnosticsCatalog', 2, 'invalid');
  });

  test('init --json emits deterministic pass and invalid v1 envelopes', async () => {
    const base = makeTempDir('velora-schema-init-');
    const passProc = await cli(['init', 'starter-app', '--name', 'schema-starter', '--json'], base);
    expect(passProc.exitCode).toBe(0);
    const pass = JSON.parse(passProc.stdout) as Record<string, unknown>;
    expect(pass.schemaVersion).toBe(1);
    expect(pass.command).toBe('init');
    expect(pass.status).toBe('pass');
    expect(pass.exitCode).toBe(0);
    expect(pass.diagnostics).toEqual([]);
    expect((pass.summary as { errors: number }).errors).toBe(0);

    const invalidProc = await cli(['init', '--json'], base);
    expect(invalidProc.exitCode).toBe(2);
    const invalid = JSON.parse(invalidProc.stdout) as Record<string, unknown>;
    expect(invalid.schemaVersion).toBe(1);
    expect(invalid.command).toBe('init');
    expect(invalid.status).toBe('invalid');
    expect(invalid.exitCode).toBe(2);
    expect((invalid.diagnostics as { code: string }[])[0]?.code).toBe('VELORA_CLI_INVALID_FLAG');
  });

  test('all six commands emit Ajv-valid NDJSON for pass, fail, and invalid outcomes', async () => {
    const failDir = makeFailingCheckFixture();
    const initDir = makeTempDir('velora-schema-init-ndjson-');

    // check: pass, fail, invalid
    await expectNdjson(['check', '--format', 'ndjson', '--config', GATE_B_PKG], 'check', 0, 'pass');
    await expectNdjson(['check', '--format', 'ndjson', '--config', join(failDir, 'package.json')], 'check', 1, 'fail');
    await expectNdjson(['check', '--format', 'ndjson', '--config', '/nonexistent/velora-config.json'], 'check', 2, 'invalid');

    // test: fail (recursion guard keeps validation isolated from nested suites)
    await expectNdjson(['test', '--format', 'ndjson'], 'test', 1, 'fail');

    // verify: fail (config valid, test recursion guard) and invalid (missing config)
    await expectNdjson(['verify', '--format', 'ndjson', '--config', GATE_B_PKG], 'verify', 1, 'fail');
    await expectNdjson(['verify', '--format', 'ndjson', '--config', '/nonexistent/velora-config.json'], 'verify', 2, 'invalid');

    // context: pass and invalid
    await expectNdjson(['context', '--format', 'ndjson', '--scope', 'app/routes/home.tsx'], 'context', 0, 'pass', GATE_C_ROOT);
    await expectNdjson(['context', '--format', 'ndjson', '--scope', '../../etc/passwd'], 'context', 2, 'invalid', GATE_C_ROOT);
    await expectNdjson(['context', '--format', 'ndjson', '--config', '/nonexistent/velora-config.json'], 'context', 2, 'invalid', GATE_C_ROOT);

    // diagnostics: pass and invalid
    await expectNdjson(['diagnostics', '--format', 'ndjson'], 'diagnostics', 0, 'pass');
    await expectNdjson(['diagnostics', '--format', 'ndjson', '--code', 'UNKNOWN_CODE'], 'diagnostics', 2, 'invalid');

    // init: pass and invalid
    await expectNdjson(['init', 'starter-app', '--format', 'ndjson'], 'init', 0, 'pass', initDir);
    await expectNdjson(['init', '--format', 'ndjson'], 'init', 2, 'invalid', initDir);
  });
});
