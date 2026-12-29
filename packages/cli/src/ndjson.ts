import type { CliCommand, Diagnostic } from '@doct-velora/core';

export type CliOutputFormat = 'json' | 'ndjson';
export type CliEventType = 'start' | 'check' | 'diagnostic' | 'summary';

export interface CliEvent {
  readonly schemaVersion: 1;
  readonly seq: number;
  readonly command: CliCommand;
  readonly type: CliEventType;
  readonly phase: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly exitCode?: 0 | 1 | 2;
}

export function serializeCliEvent(event: CliEvent): string {
  return `${JSON.stringify(event)}\n`;
}

export interface NdjsonEmitter {
  emit(
    type: CliEventType,
    phase: string,
    data: Readonly<Record<string, unknown>>,
    exitCode?: 0 | 1 | 2,
  ): CliEvent;
  readonly events: readonly CliEvent[];
}

export function createNdjsonEmitter(command: CliCommand): NdjsonEmitter {
  const events: CliEvent[] = [];
  let seq = 0;

  return {
    events,
    emit(type, phase, data, exitCode) {
      seq += 1;
      const event: CliEvent = {
        schemaVersion: 1,
        seq,
        command,
        type,
        phase,
        data,
        ...(type === 'summary' && exitCode !== undefined ? { exitCode } : {}),
      };
      events.push(event);
      return event;
    },
  };
}

/** Convert a completed CLI result into deterministic NDJSON lines ending with summary. */
export function buildNdjsonStream(params: {
  readonly command: CliCommand;
  readonly status: 'pass' | 'fail' | 'invalid';
  readonly exitCode: 0 | 1 | 2;
  readonly diagnostics: readonly Diagnostic[];
  readonly summary: Readonly<Record<string, unknown>>;
}): readonly CliEvent[] {
  const emitter = createNdjsonEmitter(params.command);
  emitter.emit('start', 'init', { command: params.command });
  emitter.emit('check', params.command, {
    status: params.status,
    diagnosticCount: params.diagnostics.length,
  });
  for (const diagnostic of params.diagnostics) {
    emitter.emit('diagnostic', diagnostic.code, { ...diagnostic });
  }
  emitter.emit('summary', 'done', { status: params.status, ...params.summary }, params.exitCode);
  return emitter.events;
}
