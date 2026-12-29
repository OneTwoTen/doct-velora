import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { buildNdjsonStream, serializeCliEvent } from '../src/ndjson';
import type { CliEvent } from '../src/ndjson';

const CLI_ENTRY = resolve(import.meta.dir, '../src/index.ts');
const FIXTURE_PKG = resolve(import.meta.dir, '../../../examples/gate-c-fixture/package.json');

describe('Gate C US3 — NDJSON Streaming & Backward Compatibility', () => {
  it('emits monotonic seq ending in summary with matching exitCode', () => {
    const events = buildNdjsonStream({
      command: 'check',
      status: 'fail',
      exitCode: 1,
      diagnostics: [
        {
          code: 'VELORA_BOUNDARY_VIOLATION',
          severity: 'error',
          file: 'app/routes/bad.tsx',
          line: 1,
          message: 'Forbidden import',
          hint: 'Move to shared/',
        },
      ],
      summary: { errors: 1, warnings: 0 },
    });

    expect(events.length).toBe(4);
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    expect(events[0]?.type).toBe('start');
    expect(events[1]?.type).toBe('check');
    expect(events[2]?.type).toBe('diagnostic');
    expect(events[3]?.type).toBe('summary');
    expect(events[3]?.exitCode).toBe(1);

    for (const ev of events) {
      const parsed = JSON.parse(serializeCliEvent(ev)) as CliEvent;
      expect(parsed.schemaVersion).toBe(1);
      expect(parsed.seq).toBe(ev.seq);
    }
  });

  it('streams valid standalone NDJSON lines via CLI binary --format ndjson', async () => {
    const proc = Bun.spawn(
      [process.execPath, CLI_ENTRY, 'diagnostics', '--format', 'ndjson'],
      { stdout: 'pipe', stderr: 'pipe' },
    );
    const stdout = await new Response(proc.stdout).text();
    const exitCode = await proc.exited;

    expect(exitCode).toBe(0);
    const lines = stdout.trim().split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(3);
    const events = lines.map((line) => JSON.parse(line) as CliEvent);
    expect(events[events.length - 1]?.type).toBe('summary');
    expect(events[events.length - 1]?.exitCode).toBe(0);
  });

  it('preserves Gate B single-document JSON default and rejects unknown --format with exit 2', async () => {
    const okProc = Bun.spawn(
      [process.execPath, CLI_ENTRY, 'diagnostics', '--json'],
      { stdout: 'pipe', stderr: 'pipe' },
    );
    const okOut = await new Response(okProc.stdout).text();
    expect(await okProc.exited).toBe(0);
    const doc = JSON.parse(okOut) as { schemaVersion: number; command: string };
    expect(doc.schemaVersion).toBe(1);
    expect(doc.command).toBe('diagnostics');

    const badProc = Bun.spawn(
      [process.execPath, CLI_ENTRY, 'check', '--format', 'yaml', '--config', FIXTURE_PKG],
      { stdout: 'pipe', stderr: 'pipe' },
    );
    const badOut = await new Response(badProc.stdout).text();
    expect(await badProc.exited).toBe(2);
    const badDoc = JSON.parse(badOut) as { exitCode: number; status: string };
    expect(badDoc.exitCode).toBe(2);
    expect(badDoc.status).toBe('invalid');

    const swallowedProc = Bun.spawn(
      [process.execPath, CLI_ENTRY, 'context', '--scope', '--json'],
      { stdout: 'pipe', stderr: 'pipe' },
    );
    const swallowedOut = await new Response(swallowedProc.stdout).text();
    expect(await swallowedProc.exited).toBe(2);
    const swallowedDoc = JSON.parse(swallowedOut) as { exitCode: number; status: string; diagnostics: { code: string }[] };
    expect(swallowedDoc.exitCode).toBe(2);
    expect(swallowedDoc.status).toBe('invalid');
    expect(swallowedDoc.diagnostics[0]?.code).toBe('VELORA_CLI_INVALID_FLAG');
  });
});
