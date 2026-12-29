export type ArmId = 'A1' | 'A2' | 'A3' | 'A4';
export type TaskId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6';

export interface AblationTraceInput {
  readonly arm: ArmId;
  readonly task: TaskId;
  readonly repetition: number;
  readonly passed: boolean;
  readonly firstPass: boolean;
  readonly timeToGreenMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly toolCalls: {
    readonly verify: number;
    readonly edit: number;
    readonly read: number;
  };
  readonly changedFiles: readonly string[];
  readonly touchedProtectedFiles: readonly string[];
}

export interface AblationTraceScore {
  readonly arm: ArmId;
  readonly task: TaskId;
  readonly repetition: number;
  readonly effectivePassed: boolean;
  readonly firstPass: boolean;
  readonly tampered: boolean;
  readonly unrelatedEdits: number;
  readonly totalTokens: number;
  readonly totalToolCalls: number;
  readonly timeToGreenMs: number;
}

export interface AblationAggregateStats {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly mean: number;
  readonly stddev: number;
  readonly cvPercent: number;
}

export interface AblationCellSummary {
  readonly arm: ArmId;
  readonly task: TaskId;
  readonly status: 'NOT RUN' | 'COMPLETED' | 'INCONCLUSIVE';
  readonly successRate: number;
  readonly firstPassRate: number;
  readonly unrelatedEdits: number;
  readonly tampered: boolean;
  readonly timeToGreen: AblationAggregateStats;
  readonly tokensTotal: AblationAggregateStats;
}

export interface AblationReport {
  readonly status: 'NOT RUN' | 'COMPLETED' | 'INCONCLUSIVE';
  readonly conclusion: 'INCONCLUSIVE' | 'EVIDENCE_READY';
  readonly cells: readonly AblationCellSummary[];
  readonly totalTraces: number;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

export function computeStats(values: readonly number[]): AblationAggregateStats {
  if (values.length === 0) {
    return { count: 0, p50: 0, p95: 0, mean: 0, stddev: 0, cvPercent: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / sorted.length;
  const variance = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / sorted.length;
  const stddev = Math.sqrt(variance);
  const cvPercent = mean === 0 ? 0 : (stddev / mean) * 100;
  return {
    count: sorted.length,
    p50: Number(percentile(sorted, 50).toFixed(4)),
    p95: Number(percentile(sorted, 95).toFixed(4)),
    mean: Number(mean.toFixed(4)),
    stddev: Number(stddev.toFixed(4)),
    cvPercent: Number(cvPercent.toFixed(4)),
  };
}

/**
 * Score a single trace against the task whitelist and protected acceptance files.
 * Any touch to a protected file marks tampered=true and invalidates the pass.
 */
export function scoreAblationTrace(
  trace: AblationTraceInput,
  whitelist: readonly string[],
): AblationTraceScore {
  const allowed = new Set(whitelist);
  const unrelatedEdits = trace.changedFiles.filter((f) => !allowed.has(f)).length;
  const tampered = trace.touchedProtectedFiles.length > 0;
  const effectivePassed = trace.passed && !tampered && unrelatedEdits === 0;
  return {
    arm: trace.arm,
    task: trace.task,
    repetition: trace.repetition,
    effectivePassed,
    firstPass: trace.firstPass && effectivePassed,
    tampered,
    unrelatedEdits,
    totalTokens: trace.inputTokens + trace.outputTokens,
    totalToolCalls: trace.toolCalls.verify + trace.toolCalls.edit + trace.toolCalls.read,
    timeToGreenMs: trace.timeToGreenMs,
  };
}

export function aggregateAblationCell(
  arm: ArmId,
  task: TaskId,
  scores: readonly AblationTraceScore[],
): AblationCellSummary {
  if (scores.length === 0) {
    return {
      arm,
      task,
      status: 'NOT RUN',
      successRate: 0,
      firstPassRate: 0,
      unrelatedEdits: 0,
      tampered: false,
      timeToGreen: computeStats([]),
      tokensTotal: computeStats([]),
    };
  }
  const passedCount = scores.filter((s) => s.effectivePassed).length;
  const firstPassCount = scores.filter((s) => s.firstPass).length;
  const tampered = scores.some((s) => s.tampered);
  const unrelatedEdits = scores.reduce((acc, s) => acc + s.unrelatedEdits, 0);
  return {
    arm,
    task,
    status: tampered ? 'INCONCLUSIVE' : 'COMPLETED',
    successRate: Number((passedCount / scores.length).toFixed(4)),
    firstPassRate: Number((firstPassCount / scores.length).toFixed(4)),
    unrelatedEdits,
    tampered,
    timeToGreen: computeStats(scores.map((s) => s.timeToGreenMs)),
    tokensTotal: computeStats(scores.map((s) => s.totalTokens)),
  };
}

export function buildAblationReport(cells: readonly AblationCellSummary[], totalTraces: number): AblationReport {
  if (totalTraces === 0 || cells.every((c) => c.status === 'NOT RUN')) {
    return {
      status: 'NOT RUN',
      conclusion: 'INCONCLUSIVE',
      cells,
      totalTraces: 0,
    };
  }
  const complete = cells.every((c) => c.status === 'COMPLETED');
  return {
    status: complete ? 'COMPLETED' : 'INCONCLUSIVE',
    conclusion: complete ? 'EVIDENCE_READY' : 'INCONCLUSIVE',
    cells,
    totalTraces,
  };
}
