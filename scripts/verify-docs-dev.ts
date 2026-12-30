import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const DOCS_DIR = join(ROOT, 'docs');
const OUT_PATH = join(ROOT, 'docs/research/gate-e/raw/us1-dev-docs.json');
const SENTINEL = 'VELORA_GATE_E_SENTINEL_SECRET_DO_NOT_LEAK_9f3c';

function walkMarkdown(dir: string): string[] {
  const results: string[] = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    if (entry === 'raw' || entry === '.vitepress' || entry === 'node_modules') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkMarkdown(full));
    } else if (entry.endsWith('.md')) {
      results.push(full);
    }
  }
  return results;
}

function docRouteExists(routePath: string): boolean {
  const clean = routePath.split('#')[0].split('?')[0].replace(/\/$/, '');
  if (!clean || clean === '/') return existsSync(join(DOCS_DIR, 'index.md'));
  const rel = clean.replace(/^\//, '');
  const candidates = [
    join(DOCS_DIR, `${rel}.md`),
    join(DOCS_DIR, rel, 'index.md'),
    join(DOCS_DIR, rel, 'README.md'),
  ];
  return candidates.some((c) => existsSync(c));
}

function auditInternalLinks(): string[] {
  const broken: string[] = [];

  // 1. Audit VitePress config.mts nav & sidebar links
  const configText = readFileSync(join(DOCS_DIR, '.vitepress/config.mts'), 'utf8');
  for (const match of configText.matchAll(/link:\s*'(\/[^']*)'/g)) {
    const link = match[1];
    if (!docRouteExists(link)) {
      broken.push(`config.mts -> ${link}`);
    }
  }

  // 2. Audit internal Markdown links inside docs/guide/, docs/adr/, docs/index.md
  const governedFiles = [
    join(DOCS_DIR, 'index.md'),
    ...walkMarkdown(join(DOCS_DIR, 'guide')),
    ...walkMarkdown(join(DOCS_DIR, 'adr')),
  ];

  for (const file of governedFiles) {
    const text = readFileSync(file, 'utf8');
    // Skip fenced code blocks
    const stripped = text.replace(/```[\s\S]*?```/g, '');
    for (const match of stripped.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const raw = match[1].trim();
      if (
        !raw ||
        raw.startsWith('http://') ||
        raw.startsWith('https://') ||
        raw.startsWith('mailto:') ||
        raw.startsWith('#')
      ) {
        continue;
      }
      const target = raw.split('#')[0].split('?')[0];
      if (!target) continue;
      if (target.startsWith('/')) {
        if (!docRouteExists(target)) {
          broken.push(`${file.slice(ROOT.length + 1)} -> ${raw}`);
        }
      } else {
        const abs = resolve(dirname(file), target);
        if (!existsSync(abs) && !existsSync(`${abs}.md`)) {
          broken.push(`${file.slice(ROOT.length + 1)} -> ${raw}`);
        }
      }
    }
  }

  return Array.from(new Set(broken)).sort();
}

async function waitForHttp(url: string, timeoutMs: number): Promise<string> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status === 200) {
        return await res.text();
      }
    } catch {
      // retry until ready
    }
    await Bun.sleep(150);
  }
  throw new Error(`Timed out waiting for ${url} after ${timeoutMs}ms`);
}

async function smokeVitepressServer(
  mode: 'preview' | 'dev',
  port: number,
): Promise<{ startupMs: number; shutdownMs: number; leaked: boolean; status: number }> {
  const t0 = performance.now();
  const proc = Bun.spawn(
    [
      process.execPath,
      '--bun',
      '--no-env-file',
      './node_modules/vitepress/bin/vitepress.js',
      mode,
      'docs',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    {
      cwd: ROOT,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        VELORA_SERVER_SECRET: SENTINEL,
      },
    },
  );

  try {
    const url = `http://127.0.0.1:${port}/doct-velora/`;
    const html = await waitForHttp(url, 15_000);
    const startupMs = Number((performance.now() - t0).toFixed(2));
    const guideHtml = await waitForHttp(`http://127.0.0.1:${port}/doct-velora/guide/deployment`, 5_000);
    const leaked = html.includes(SENTINEL) || guideHtml.includes(SENTINEL);

    const stopStart = performance.now();
    proc.kill('SIGTERM');
    const exitTimer = setTimeout(() => proc.kill('SIGKILL'), 5_000);
    await proc.exited;
    clearTimeout(exitTimer);
    const shutdownMs = Number((performance.now() - stopStart).toFixed(2));

    return { startupMs, shutdownMs, leaked, status: 200 };
  } catch (err) {
    proc.kill('SIGKILL');
    await proc.exited.catch(() => {});
    throw err;
  }
}

async function main() {
  const buildStart = performance.now();
  const buildProc = Bun.spawn(
    [process.execPath, '--bun', '--no-env-file', './node_modules/vitepress/bin/vitepress.js', 'build', 'docs'],
    {
      cwd: ROOT,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, VELORA_SERVER_SECRET: SENTINEL },
    },
  );
  const buildExit = await buildProc.exited;
  const docsBuildMs = Number((performance.now() - buildStart).toFixed(2));
  if (buildExit !== 0) {
    const errText = await new Response(buildProc.stderr).text();
    throw new Error(`docs:build failed with exit ${buildExit}: ${errText}`);
  }

  const brokenInternalLinks = auditInternalLinks();
  const preview = await smokeVitepressServer('preview', 4173);
  const dev = await smokeVitepressServer('dev', 5173);

  const secretLeakCount = (preview.leaked ? 1 : 0) + (dev.leaked ? 1 : 0);
  const result = {
    capturedAt: new Date().toISOString(),
    bunVersion: Bun.version,
    nodeInvoked: false,
    docsBuildMs,
    docsPreviewStartupMs: preview.startupMs,
    docsPreviewShutdownMs: preview.shutdownMs,
    docsDevStartupMs: dev.startupMs,
    docsDevShutdownMs: dev.shutdownMs,
    brokenInternalLinks,
    secretLeakCount,
    exampleViteHmr: {
      status: 'NOT RUN',
      reason: 'Interactive browser HMR edit/reload loop on examples/gate-b-fixture is not executed inside this headless docs verifier; verified via Vite build on Bun 1.5.0 (ADR-13/ADR-14).',
    },
    pass:
      preview.startupMs < 15_000 &&
      dev.startupMs < 15_000 &&
      brokenInternalLinks.length === 0 &&
      secretLeakCount === 0,
  };

  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));

  if (!result.pass) {
    process.exit(1);
  }
}

await main();
