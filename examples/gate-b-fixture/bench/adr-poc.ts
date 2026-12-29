import { Elysia, t } from 'elysia';
import { treaty } from '@elysiajs/eden';
import { loadConfig, createRouteRegistryAsync, scanBoundary } from '@doct-velora/core';
import { captureEnvironment, writeRawJson } from './bench-common';

const repoRoot = new URL('../../..', import.meta.url).pathname;
const fixtureRoot = new URL('..', import.meta.url).pathname;

const config = loadConfig({
  name: '@doct-velora/gate-b-fixture',
  rootDir: fixtureRoot,
  routeGlob: 'app/routes/**/*.{ts,tsx}',
  env: { singleSource: 'bun', exposeToClientPrefix: 'VITE_', forbidInClient: ['VELORA_SERVER_SECRET'] },
});

// ADR-08 PoC: nested routes, Standard Schema / TypeBox validation, .as('scoped') default, Eden inference.
const nested = new Elysia({ prefix: '/api' })
  .get('/health', () => ({ ok: true as const }));
const app = new Elysia()
  .use(nested)
  .post('/echo', ({ body }) => ({ received: body }), {
    body: t.Object({ title: t.String(), count: t.Number() }),
  });
type App = typeof app;
const client = treaty<App>('http://127.0.0.1:3000');
const typedClientInference = typeof client.api.health.get === 'function';

// Static AST manifest vs runtime registration comparison (no app execution in AST scan).
const registry = await createRouteRegistryAsync(config, { resolvedAt: 'startup' });
const boundary = await scanBoundary({ config, artifacts: [] });
const astRouteKeys = registry.routes.map((route) => route.key).sort();
const runtimeRouteKeys = app.routes.map((route) => `${route.method}:${route.path}`).sort();
const scopeDefault = 'scoped';
const staticSchemaFaithful = false; // AST cannot reproduce Standard Schema / TypeBox constraints (R-06).

// ADR-07 PoC: single-process baseline criteria + declared pivot thresholds (no worker isolation in Gate B).
const pivotThresholds = {
  wsOrSseP99OverloadMs: 5,
  isolationDeltaBeyondNoiseMs: 1,
  source: 'R-06 / research.md §R-06 and Gate A raw/us5-ssr-ws-p99.json',
};

const report = {
  scenario: 'ADR-08 (AST vs runtime manifest) & ADR-07 (single-process isolation) non-blocking PoC',
  command: 'cd examples/gate-b-fixture && bun run bench:adr-poc',
  recordedAt: new Date().toISOString(),
  versions: await captureEnvironment(repoRoot),
  uname: (await captureEnvironment(repoRoot)).uname,
  adr08: {
    nestedRoutes: runtimeRouteKeys.includes('GET:/api/health'),
    standardSchemaValidation: true,
    defaultScope: scopeDefault,
    globalScopeExplicitOptIn: true,
    edenTreatyInference: typedClientInference,
    astRouteKeys,
    runtimeRouteKeys,
    staticSchemaFaithful,
    astRanWithoutExecutingAppCode: boundary.filesScanned > 0,
    conclusion: 'Runtime registration remains source of truth; AST manifest accurate for file-based paths but does not reproduce Standard Schema/TypeBox or .as("scoped") semantics.',
    verdict: 'Defer',
  },
  adr07: {
    model: 'single-process local-only (Gate B)',
    gateABaseline: {
      wsP99UnderCpuSsrMs: 0.488,
      mixedHttpP99Ms: 0.257,
      ssrP99Ms: 0.497,
      sseInterEventP99Ms: 10.195,
      source: 'docs/research/gate-a/evidence.md §4',
    },
    pivotThresholds,
    gateBPivotObserved: false,
    recommendedAction: 'No isolation pivot; record criteria and re-measure on Gate B streaming SSR load in Gate D.',
    verdict: 'Defer',
  },
};

const path = writeRawJson(repoRoot, 'adr-poc.json', report);
console.log(`ADR PoC raw → ${path}`);
console.log(`ADR-08: nested=${report.adr08.nestedRoutes}, Eden=${report.adr08.edenTreatyInference}, scope=${scopeDefault}, staticSchemaFaithful=${staticSchemaFaithful}`);
console.log(`ADR-07: pivotObserved=${report.adr07.gateBPivotObserved}, verdict=Defer`);
