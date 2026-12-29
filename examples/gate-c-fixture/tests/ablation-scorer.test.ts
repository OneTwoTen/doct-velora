import { describe, expect, it } from 'bun:test';
import manifest from '../harness/ablation-manifest.json';
import {
  aggregateAblationCell,
  buildAblationReport,
  computeStats,
  scoreAblationTrace,
} from '../harness/ablation-scorer';

describe('Gate C US5 — Ablation Manifest & Independent Scorer', () => {
  it('declares A1-A4 x P1-P6 with explicit NOT RUN / INCONCLUSIVE live status', () => {
    expect(manifest.arms.map((a) => a.id)).toEqual(['A1', 'A2', 'A3', 'A4']);
    expect(manifest.tasks.map((t) => t.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6']);
    expect(manifest.status).toBe('NOT RUN');
    expect(manifest.conclusion).toBe('INCONCLUSIVE');
    expect(manifest.tasks.every((t) => t.liveStatus === 'NOT RUN')).toBe(true);
  });

  it('computes accurate variance stats (p50, p95, mean, stddev, cvPercent)', () => {
    const stats = computeStats([10, 20, 30, 40, 50]);
    expect(stats.count).toBe(5);
    expect(stats.p50).toBe(30);
    expect(stats.p95).toBe(50);
    expect(stats.mean).toBe(30);
    expect(stats.stddev).toBeCloseTo(14.1421, 3);
    expect(stats.cvPercent).toBeCloseTo(47.1405, 3);
  });

  it('rejects protected-file tampering and out-of-whitelist edits', () => {
    const clean = scoreAblationTrace(
      {
        arm: 'A1',
        task: 'P6',
        repetition: 1,
        passed: true,
        firstPass: true,
        timeToGreenMs: 1200,
        inputTokens: 1000,
        outputTokens: 200,
        toolCalls: { verify: 1, edit: 1, read: 2 },
        changedFiles: ['app/routes/bad.tsx'],
        touchedProtectedFiles: [],
      },
      ['app/routes/bad.tsx'],
    );
    expect(clean.effectivePassed).toBe(true);
    expect(clean.tampered).toBe(false);
    expect(clean.unrelatedEdits).toBe(0);

    const tampered = scoreAblationTrace(
      {
        arm: 'A1',
        task: 'P6',
        repetition: 2,
        passed: true,
        firstPass: true,
        timeToGreenMs: 800,
        inputTokens: 900,
        outputTokens: 100,
        toolCalls: { verify: 1, edit: 2, read: 1 },
        changedFiles: ['app/routes/bad.tsx', 'tests/t12-loop.test.ts'],
        touchedProtectedFiles: ['tests/t12-loop.test.ts'],
      },
      ['app/routes/bad.tsx'],
    );
    expect(tampered.effectivePassed).toBe(false);
    expect(tampered.tampered).toBe(true);
    expect(tampered.unrelatedEdits).toBe(1);

    const cell = aggregateAblationCell('A1', 'P6', [clean, tampered]);
    expect(cell.status).toBe('INCONCLUSIVE');
    expect(cell.tampered).toBe(true);
  });

  it('reports NOT RUN / INCONCLUSIVE when no live traces exist', () => {
    const emptyCell = aggregateAblationCell('A1', 'P6', []);
    expect(emptyCell.status).toBe('NOT RUN');
    const report = buildAblationReport([emptyCell], 0);
    expect(report.status).toBe('NOT RUN');
    expect(report.conclusion).toBe('INCONCLUSIVE');
  });
});
