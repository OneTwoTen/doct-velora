import type { VeloraErrorCode } from './errors.ts';

export type DiagnosticCategory =
  | 'boundary'
  | 'security'
  | 'route'
  | 'loader'
  | 'policy'
  | 'config'
  | 'cli'
  | 'hydration'
  | 'build'
  | 'test'
  | 'seo'
  | 'validation'
  | 'realtime'
  | 'performance'
  | 'context';

export interface DiagnosticCatalogEntry {
  readonly code: VeloraErrorCode;
  readonly severity: 'error' | 'warning';
  readonly category: DiagnosticCategory;
  readonly summary: string;
  readonly cause: string;
  readonly hint: string;
  readonly sinceGate: 'B' | 'C' | 'D';
}

/**
 * Authoritative machine-readable catalog for every VELORA_* diagnostic code.
 * Compile-time Record<VeloraErrorCode, ...> guarantees 100% parity with errors.ts.
 */
export const DIAGNOSTIC_CATALOG: Readonly<Record<VeloraErrorCode, DiagnosticCatalogEntry>> = {
  VELORA_BACKPRESSURE_TIMEOUT: {
    code: 'VELORA_BACKPRESSURE_TIMEOUT',
    severity: 'error',
    category: 'realtime',
    summary: 'Realtime channel buffer did not drain before backpressure timeout.',
    cause: 'Slow consumer exceeded backpressureLimit and drain() timed out (reserved for Gate D).',
    hint: 'Pause producer frames on high getBufferedAmount() and await drain() before resuming.',
    sinceGate: 'D',
  },
  VELORA_BOUNDARY_VIOLATION: {
    code: 'VELORA_BOUNDARY_VIOLATION',
    severity: 'error',
    category: 'boundary',
    summary: 'Client or app module imports a server-only module directly or transitively.',
    cause: 'An import/export-from/dynamic import crosses the immutable app/** -> server/** boundary.',
    hint: 'Move shared types/contracts into shared/ or fetch server data inside route loader().',
    sinceGate: 'B',
  },
  VELORA_BUILD_FAILED: {
    code: 'VELORA_BUILD_FAILED',
    severity: 'error',
    category: 'build',
    summary: 'Production client or SSR build exited with a non-zero status.',
    cause: 'Bundler/Vite build error, missing entrypoint, or invalid plugin configuration.',
    hint: 'Inspect stderr build logs and rerun the build command with Bun --bun --no-env-file.',
    sinceGate: 'B',
  },
  VELORA_CLI_INVALID_FLAG: {
    code: 'VELORA_CLI_INVALID_FLAG',
    severity: 'error',
    category: 'cli',
    summary: 'CLI command received an unknown command, flag, or invalid argument value.',
    cause: 'Unsupported flag, missing flag value, invalid --format value, or unknown --code filter.',
    hint: 'Use: doct-velora check|test|verify|context|diagnostics [--json] [--format json|ndjson] [--config <path>].',
    sinceGate: 'B',
  },
  VELORA_CONFIG_INVALID: {
    code: 'VELORA_CONFIG_INVALID',
    severity: 'error',
    category: 'config',
    summary: 'Velora project configuration is missing, unparseable, or fails validation.',
    cause: 'Invalid package.json velora block, missing file, or invalid configuration field.',
    hint: 'Check --config path and validate environments, boundary, and diagnostics schemaVersion: 1.',
    sinceGate: 'B',
  },
  VELORA_CONTEXT_SCOPE_INVALID: {
    code: 'VELORA_CONTEXT_SCOPE_INVALID',
    severity: 'error',
    category: 'context',
    summary: 'Requested context manifest scope is missing, non-file, or outside project root.',
    cause: 'Path traversal (../), absolute escape outside root, or nonexistent target file.',
    hint: 'Pass a relative source file path inside the project root via --scope <path>.',
    sinceGate: 'C',
  },
  VELORA_HYDRATION_MISMATCH: {
    code: 'VELORA_HYDRATION_MISMATCH',
    severity: 'error',
    category: 'hydration',
    summary: 'Server-rendered HTML does not match the client-hydrated React tree.',
    cause: 'Non-deterministic values (time, random, client-only globals) rendered during SSR.',
    hint: 'Keep SSR output deterministic and defer browser-only state to client effects.',
    sinceGate: 'B',
  },
  VELORA_LOADER_ERROR: {
    code: 'VELORA_LOADER_ERROR',
    severity: 'error',
    category: 'loader',
    summary: 'Route loader threw an unhandled error during request processing.',
    cause: 'Data fetch failure or exception raised inside route loader().',
    hint: 'Return structured errors and avoid leaking internal stack traces or secrets.',
    sinceGate: 'B',
  },
  VELORA_LOADER_TIMEOUT: {
    code: 'VELORA_LOADER_TIMEOUT',
    severity: 'error',
    category: 'loader',
    summary: 'Route loader exceeded its configured loaderTimeoutMs budget.',
    cause: 'Slow upstream dependency or unresolved promise inside loader().',
    hint: 'Respect ctx.signal AbortSignal and optimize or bound upstream calls.',
    sinceGate: 'B',
  },
  VELORA_PERF_BUDGET_EXCEEDED: {
    code: 'VELORA_PERF_BUDGET_EXCEEDED',
    severity: 'warning',
    category: 'performance',
    summary: 'Measured workload exceeded the declared performance overhead budget.',
    cause: 'Hot-path regression beyond the <= 5% baseline budget or unapproved allocation spike.',
    hint: 'Profile against bare baseline and verify raw p50/p95/p99 measurements before optimizing.',
    sinceGate: 'C',
  },
  VELORA_POLICY_DENIED: {
    code: 'VELORA_POLICY_DENIED',
    severity: 'error',
    category: 'policy',
    summary: 'Request or operation was rejected by route/channel authorization policy.',
    cause: 'Missing principal or insufficient role/claim for the declared policy.',
    hint: 'Verify authentication context and policy metadata on the route or channel.',
    sinceGate: 'B',
  },
  VELORA_ROUTE_INVALID: {
    code: 'VELORA_ROUTE_INVALID',
    severity: 'error',
    category: 'route',
    summary: 'Route module is missing required exports or declares invalid metadata.',
    cause: 'Missing config, metadata, loader, or Page export, or duplicate route path/method.',
    hint: 'Export config, metadata, loader, and Page with a unique path and method.',
    sinceGate: 'B',
  },
  VELORA_SCHEMA_INVALID: {
    code: 'VELORA_SCHEMA_INVALID',
    severity: 'error',
    category: 'validation',
    summary: 'Payload failed runtime schema validation.',
    cause: 'Incoming API request or realtime message violated the declared schema contract.',
    hint: 'Align producer payload with the shared schema contract and return structured 4xx/1008 errors.',
    sinceGate: 'C',
  },
  VELORA_SECRET_LEAK: {
    code: 'VELORA_SECRET_LEAK',
    severity: 'error',
    category: 'security',
    summary: 'Server-only secret literal or environment variable leaked into client surface.',
    cause: 'Secret env read or literal value reached AST client graph, client bundle, or SSR HTML.',
    hint: 'Keep secrets strictly in server/ modules and never embed env values in client props or HTML.',
    sinceGate: 'B',
  },
  VELORA_SEO_MISSING: {
    code: 'VELORA_SEO_MISSING',
    severity: 'warning',
    category: 'seo',
    summary: 'Route is missing required SEO metadata fields for crawlability.',
    cause: 'Route config.seo omits title, description, or canonical URL.',
    hint: 'Populate config.seo with non-empty title, description, and canonical values.',
    sinceGate: 'C',
  },
  VELORA_SERVICE_UNAVAILABLE: {
    code: 'VELORA_SERVICE_UNAVAILABLE',
    severity: 'error',
    category: 'realtime',
    summary: 'Realtime upgrade or stream rejected because the server is draining for shutdown.',
    cause: 'A new WebSocket upgrade or SSE request arrived after shutdown draining began.',
    hint: 'Retry with backoff against a healthy instance after respecting the Retry-After header.',
    sinceGate: 'D',
  },
  VELORA_TEST_FAILED: {
    code: 'VELORA_TEST_FAILED',
    severity: 'error',
    category: 'test',
    summary: 'One or more automated test suites failed during CLI test or verify.',
    cause: 'Assertion failure, runtime error, or recursive doct-velora test invocation.',
    hint: 'Inspect test output on stderr and fix the underlying defect without skipping tests.',
    sinceGate: 'B',
  },
};

/** Return all catalog entries sorted deterministically by diagnostic code. */
export function listDiagnosticCatalog(): readonly DiagnosticCatalogEntry[] {
  return (Object.keys(DIAGNOSTIC_CATALOG) as VeloraErrorCode[])
    .sort((a, b) => a.localeCompare(b))
    .map((code) => DIAGNOSTIC_CATALOG[code]);
}

/** Look up a single diagnostic catalog entry by code, or return null if unregistered. */
export function getDiagnosticCatalogEntry(code: string): DiagnosticCatalogEntry | null {
  return Object.prototype.hasOwnProperty.call(DIAGNOSTIC_CATALOG, code)
    ? DIAGNOSTIC_CATALOG[code as VeloraErrorCode]
    : null;
}
