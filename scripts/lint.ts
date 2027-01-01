/**
 * Deterministic Bun-only repository lint (ADR-13 / ADR-14).
 *
 * Checks:
 *  - hygiene of tracked code, workflow and manifest text files (trailing whitespace,
 *    tab indentation, final newline, no trailing blank lines); CRLF/LF are both accepted
 *  - strict JSON validity of tracked manifests, tsconfigs and release approval records
 *  - workflow guardrails: no actions/setup-node, no npm/node command invocation in run
 *    steps, no `--tag latest` / `tag: latest`
 *  - secret-shaped strings in workflows, manifests, approval records and .npmrc
 *    (locations only; secret values are never printed)
 *
 * No external toolchain binaries, no network calls, no test weakening.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'bun';

export interface LintResult {
  pass: boolean;
  checks: Record<string, 'pass' | 'fail' | 'skipped'>;
  failures: string[];
  filesScanned: number;
}

const HYGIENE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.yml',
  '.yaml',
]);
const TEXT_EXTENSIONS = new Set([...HYGIENE_EXTENSIONS, '.md']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.vitepress']);
const SECRET_PATTERNS: readonly RegExp[] = [
  /npm_[A-Za-z0-9]{20,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const SETUP_NODE_USE = /^\s*uses:\s*['"]?actions\/setup-node@/;
const LATEST_TAG = /--tag\s+['"]?latest\b|\btag:\s*['"]?latest\b/;
const FORBIDDEN_COMMAND =
  /(?:^|[;&|]|\(\s*|\bthen\s+|\bdo\s+|&&|\|\|)\s*(?:command\s+)?(?:node|npm)(?:\.exe)?\s+[A-Za-z_./-]/;

function toPosix(path: string): string {
  return path.split(sep).join('/');
}

function trackedFiles(root: string): string[] | null {
  const proc = spawnSync(['git', 'ls-files', '-z'], {
    cwd: root,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (proc.exitCode !== 0) return null;
  const decoded = new TextDecoder().decode(proc.stdout);
  return decoded
    .split('\0')
    .filter(Boolean)
    .map((file) => toPosix(file))
    .sort();
}

function walkFiles(root: string): string[] {
  const found: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) found.push(toPosix(relative(root, full)));
    }
  };
  visit(root);
  return found.sort();
}

function isSecretScanTarget(file: string): boolean {
  return (
    /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file) ||
    /(^|\/)package\.json$/.test(file) ||
    file === 'docs/guide/release-approval.json' ||
    file === '.npmrc'
  );
}

function isWorkflow(file: string): boolean {
  return /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file);
}

function readTextFile(root: string, file: string): string | null {
  const full = resolve(root, file);
  if (!full.startsWith(resolve(root) + sep) && full !== resolve(root)) return null;
  if (!existsSync(full)) return null;
  const bytes = readFileSync(full);
  if (bytes.includes(0)) return null;
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function stripYamlComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1] ?? ''))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function checkHygiene(
  root: string,
  files: readonly string[],
  failures: string[],
): number {
  let scanned = 0;
  for (const file of files) {
    const ext = file.slice(file.lastIndexOf('.'));
    if (!HYGIENE_EXTENSIONS.has(ext)) continue;
    const text = readTextFile(root, file);
    if (text === null) continue;
    scanned++;
    if (text.length === 0) continue;
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    lines.forEach((line, index) => {
      const where = `${file}:${index + 1}`;
      if (/[ \t]+$/.test(line)) failures.push(`hygiene: trailing whitespace at ${where}`);
      if (ext !== '.json' && /^\t/.test(line)) {
        failures.push(`hygiene: tab indentation at ${where}`);
      }
    });
    if (!text.endsWith('\n')) {
      failures.push(`hygiene: missing final newline in ${file}`);
    } else if (text.endsWith('\n\n')) {
      failures.push(`hygiene: trailing blank line at EOF in ${file}`);
    }
  }
  return scanned;
}

function checkJson(root: string, files: readonly string[], failures: string[]): number {
  const targets = files.filter(
    (file) =>
      TEXT_EXTENSIONS.has(file.slice(file.lastIndexOf('.'))) &&
      (/(^|\/)(package|tsconfig|jsconfig)\.json$/.test(file) ||
        /\.tsconfig\.json$/.test(file) ||
        file === 'docs/guide/release-approval.json'),
  );
  const seen = new Set<string>();
  let scanned = 0;
  for (const file of targets) {
    const key = resolve(root, file);
    if (seen.has(key)) continue;
    seen.add(key);
    const text = readTextFile(root, file);
    if (text === null) continue;
    scanned++;
    try {
      JSON.parse(text);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`json: invalid JSON in ${file}: ${message}`);
    }
  }
  return scanned;
}

function checkWorkflows(
  root: string,
  files: readonly string[],
  failures: string[],
): number {
  const workflows = files.filter(isWorkflow);
  let scanned = 0;
  for (const file of workflows) {
    const text = readTextFile(root, file);
    if (text === null) continue;
    scanned++;
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    let inRunBlock = false;
    let runIndent = -1;
    lines.forEach((rawLine, index) => {
      const line = rawLine.replace(/\r$/, '');
      const where = `${file}:${index + 1}`;
      if (/^\s*(?:-\s+)?uses:\s*['"]?actions\/setup-node@/.test(line)) {
        failures.push(`workflow: actions/setup-node is forbidden at ${where}`);
      }
      if (LATEST_TAG.test(stripYamlComment(line))) {
        failures.push(`workflow: latest tag is forbidden at ${where}`);
      }
      const runMatch = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(line);
      if (runMatch) {
        runIndent = runMatch[1]!.length;
        const command = stripYamlComment(runMatch[2] ?? '').trim();
        if (command && FORBIDDEN_COMMAND.test(command)) {
          failures.push(`workflow: forbidden command invocation at ${where}`);
        }
        inRunBlock = command === '' || command === '|' || command === '>';
        return;
      }
      if (inRunBlock) {
        const indent = line.search(/\S/);
        if (indent === -1) {
          inRunBlock = false;
          return;
        }
        if (indent <= runIndent) {
          inRunBlock = false;
        } else {
          const command = stripYamlComment(line).trim();
          if (command && !command.startsWith('#') && FORBIDDEN_COMMAND.test(command)) {
            failures.push(`workflow: forbidden command invocation at ${where}`);
          }
        }
      }
    });
  }
  return scanned;
}

function checkSecrets(
  root: string,
  files: readonly string[],
  failures: string[],
): number {
  const targets = files.filter(isSecretScanTarget);
  let scanned = 0;
  for (const file of targets) {
    const text = readTextFile(root, file);
    if (text === null) continue;
    scanned++;
    text.replace(/\r\n/g, '\n').split('\n').forEach((line, index) => {
      if (SECRET_PATTERNS.some((pattern) => pattern.test(line))) {
        failures.push(`secrets: secret-shaped string in ${file}:${index + 1} (value redacted)`);
      }
    });
  }
  return scanned;
}

export async function lintRepository(root: string): Promise<LintResult> {
  const base = resolve(root);
  const gitFiles = trackedFiles(base);
  const files = gitFiles ?? walkFiles(base);
  const failures: string[] = [];

  // Historical generated/fixture JSON files and docs/research raw captures predate
  // the final-newline convention; hygiene covers tracked source, workflow and
  // manifest text (excluding those generated artifacts).
  const hygieneFiles = files.filter(
    (file) =>
      !file.startsWith('docs/research/') &&
      file !== '.specify/workflows/workflow-registry.json' &&
      file !== 'examples/gate-b-fixture/tests/fixtures/boundary-unit/tsconfig.json',
  );
  const hygieneScanned = checkHygiene(base, hygieneFiles, failures);
  const jsonScanned = checkJson(base, files, failures);
  const workflowScanned = checkWorkflows(base, files, failures);
  const secretScanned = checkSecrets(base, files, failures);

  const uniqueFailures = [...new Set(failures)].sort();
  const checks: LintResult['checks'] = {
    hygiene: failures.some((f) => f.startsWith('hygiene:')) ? 'fail' : 'pass',
    json: failures.some((f) => f.startsWith('json:')) ? 'fail' : 'pass',
    workflows: failures.some((f) => f.startsWith('workflow:')) ? 'fail' : 'pass',
    secrets: failures.some((f) => f.startsWith('secrets:')) ? 'fail' : 'pass',
    'git-tracked': gitFiles === null ? 'skipped' : 'pass',
  };

  return {
    pass: uniqueFailures.length === 0,
    checks,
    failures: uniqueFailures,
    filesScanned: Math.max(hygieneScanned, jsonScanned, workflowScanned, secretScanned),
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let root = resolve(import.meta.dir, '..');
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--root' && args[i + 1]) {
      const candidate = args[++i];
      if (candidate) root = isAbsolute(candidate) ? candidate : resolve(process.cwd(), candidate);
    }
  }
  const result = await lintRepository(root);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.pass) process.exit(1);
}
