import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repoRoot = resolve(import.meta.dir, '../../..');
const fixtureRoot = resolve(repoRoot, 'examples/gate-b-fixture');

describe('US6 build comparison, manifest, secret scan & raw evidence', () => {
  test('Vite 8 default and Bun.build control outputs both exist', () => {
    expect(existsSync(resolve(fixtureRoot, 'dist/client/.vite/manifest.json'))).toBe(true);
    expect(existsSync(resolve(fixtureRoot, 'dist/bun-client/entry.js'))).toBe(true);
    expect(existsSync(resolve(repoRoot, 'docs/research/gate-b/raw/us6-build-bun.json'))).toBe(true);
  });

  test('emitted client artifacts contain 0 secret sentinel values', () => {
    const sentinel = 'gate-b-server-only-sentinel-do-not-expose';
    for (const rel of [
      'examples/gate-b-fixture/dist/client/.vite/manifest.json',
      'examples/gate-b-fixture/dist/bun-client/entry.js',
    ]) {
      expect(readFileSync(resolve(repoRoot, rel), 'utf8')).not.toContain(sentinel);
    }
  });

  test('R1–R5 raw output files contain versions, uname, and command metadata', () => {
    const rawFiles = [
      'us1-api.json',
      'us2-registry.json',
      'us3-rendering.json',
      'us4-boundary.json',
      'us5-cli.json',
      'us6-build-overhead.json',
      'adr-poc.json',
    ];
    for (const name of rawFiles) {
      const file = resolve(repoRoot, 'docs/research/gate-b/raw', name);
      expect(existsSync(file)).toBe(true);
      const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      expect(data.command).toBeDefined();
      expect(data.uname).toBeDefined();
      expect(data.versions).toBeDefined();
    }
  });
});
