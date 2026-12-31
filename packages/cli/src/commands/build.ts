import { DEFAULT_BUILD_CONFIG, scanBoundary, VeloraConfigError } from '@doct-velora/core';
import type { Diagnostic } from '@doct-velora/core';
import { loadCliConfig } from '../config-loader';
import { collectArtifacts } from './check';

export interface BuildOutcome {
  readonly diagnostics: readonly Diagnostic[];
  readonly checksRun: number;
  readonly checksPassed: number;
  readonly artifacts: readonly string[];
  readonly invalid?: boolean;
}

function buildFailedDiagnostic(message: string, hint?: string): Diagnostic {
  return {
    code: 'VELORA_BUILD_FAILED',
    severity: 'error',
    file: null,
    line: null,
    message,
    hint: hint ?? 'Inspect stderr build logs and rerun the build command with Bun --bun --no-env-file.',
  };
}

/**
 * Contract `doct-velora build` path (Gate B US4/US6): pre-build AST boundary scan,
 * Bun-only Vite invocation, and post-build artifact scan. All third-party output
 * goes to stderr via `log`; stdout stays schema v1 JSON/NDJSON only.
 */
export async function runBuild(options: {
  readonly configPath?: string;
  readonly cwd?: string;
  readonly loaded?: ReturnType<typeof loadCliConfig>;
  readonly log?: (message: string) => void;
}): Promise<BuildOutcome> {
  const loaded = options.loaded ?? loadCliConfig(options.configPath, options.cwd ?? process.cwd());
  if (loaded.config === null) {
    return { diagnostics: loaded.diagnostics, checksRun: 1, checksPassed: 0, artifacts: [], invalid: true };
  }
  const config = loaded.config;
  const log = options.log ?? (() => {});
  const diagnostics: Diagnostic[] = [];
  let checksRun = 0;
  let checksPassed = 0;

  checksRun += 1;
  try {
    const pre = await scanBoundary({ config });
    if (pre.ok) {
      checksPassed += 1;
    } else {
      diagnostics.push(...pre.boundaryDiagnostics, ...pre.secretLeakDiagnostics);
      return { diagnostics, checksRun, checksPassed, artifacts: [] };
    }
  } catch (error) {
    if (error instanceof VeloraConfigError) {
      return { diagnostics: [error.diagnostic], checksRun, checksPassed, artifacts: [], invalid: true };
    }
    throw error;
  }

  const viteCommand = config.build?.viteCommand ?? DEFAULT_BUILD_CONFIG.viteCommand;
  const [bunBin, ...args] = viteCommand.split(/\s+/);
  if (bunBin !== 'bun' || args[0] !== '--bun' || args[1] !== '--no-env-file') {
    return {
      diagnostics: [buildFailedDiagnostic(
        'Build command violates the Bun-only Vite contract.',
        'Use bun --bun --no-env-file ./node_modules/vite/bin/vite.js build.',
      )],
      checksRun: checksRun + 1,
      checksPassed,
      artifacts: [],
    };
  }

  checksRun += 1;
  let viteExitCode = 1;
  try {
    const proc = Bun.spawn([process.execPath, ...args], {
      cwd: config.rootDir,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    viteExitCode = exitCode;
    for (const line of [...stdout.split('\n'), ...stderr.split('\n')]) {
      if (line.trim().length > 0) log(line);
    }
  } catch {
    viteExitCode = 1;
  }
  if (viteExitCode !== 0) {
    diagnostics.push(buildFailedDiagnostic('Vite build failed with a non-zero exit status.'));
    return { diagnostics, checksRun, checksPassed, artifacts: [] };
  }
  checksPassed += 1;

  checksRun += 1;
  const artifacts = collectArtifacts(config.rootDir);
  try {
    const post = await scanBoundary({ config, artifacts });
    if (post.ok) {
      checksPassed += 1;
    } else {
      diagnostics.push(...post.boundaryDiagnostics, ...post.secretLeakDiagnostics);
    }
  } catch (error) {
    if (error instanceof VeloraConfigError) {
      return { diagnostics: [error.diagnostic], checksRun, checksPassed, artifacts, invalid: true };
    }
    throw error;
  }

  return { diagnostics, checksRun, checksPassed, artifacts };
}
