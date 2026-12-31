import type { Diagnostic } from './errors.ts';

export type HydrationMode = false | true;

export interface Principal {
  readonly id: string;
  readonly roles: readonly string[];
  readonly [claim: string]: unknown;
}

export interface SeoMetadata {
  readonly title: string;
  readonly description: string;
  readonly canonical: string;
}

export interface RouteConfig {
  readonly path: string;
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly hydration: HydrationMode;
  readonly loaderTimeoutMs?: number;
  readonly seo: SeoMetadata;
}

export interface RouteMetadata {
  readonly policy?: 'public' | 'authenticated' | (string & {});
  readonly scope?: 'scoped' | 'global';
  readonly title?: string;
  readonly tags?: readonly string[];
}

export interface RouteContext {
  readonly request: Request;
  readonly params: Readonly<Record<string, string>>;
  readonly principal: Readonly<Principal> | null;
  readonly signal: AbortSignal;
}

export type RouteLoader<TData> = (ctx: RouteContext) => TData | Promise<TData>;
export type RoutePage<TData> = (props: TData) => unknown;

export interface RouteModule<TData = unknown> {
  readonly config: RouteConfig;
  readonly metadata: RouteMetadata;
  readonly loader: RouteLoader<TData>;
  readonly Page: RoutePage<TData>;
  /** Optional diagnostic file attribution for inline route modules. */
  readonly file?: string;
}

export type RouteModuleFactory<TData = unknown> = () => RouteModule<TData> | Promise<RouteModule<TData>>;

export interface RegisteredRoute {
  readonly key: string;
  readonly file: string;
  readonly config: Readonly<RouteConfig>;
  readonly metadata: Readonly<RouteMetadata>;
  readonly loader: RouteLoader<unknown>;
  readonly Page: RoutePage<unknown>;
  readonly assetManifest: readonly string[] | null;
}

export interface RouteRegistry {
  readonly version: 1;
  readonly routes: readonly RegisteredRoute[];
  readonly byKey: ReadonlyMap<string, RegisteredRoute>;
  readonly resolvedAt: 'build' | 'startup';
  readonly diagnostics: readonly Diagnostic[];
}

export interface RenderContext {
  readonly config: Readonly<import('./config').VeloraConfig>;
  readonly route: Readonly<RegisteredRoute>;
  readonly data: unknown;
  readonly principal: Readonly<Principal> | null;
}

export interface VeloraRenderer {
  render(request: Request, ctx: RenderContext): ReadableStream<Uint8Array>;
}

export type CliCommand = 'check' | 'test' | 'verify' | 'build' | 'context' | 'diagnostics' | 'init';
export type CliVerificationStatus = 'pass' | 'fail' | 'invalid';

export interface CliSummary {
  readonly errors: number;
  readonly warnings: number;
  readonly checksRun: number;
  readonly checksPassed: number;
  readonly durationMs?: number;
  readonly artifacts?: readonly string[];
}

export interface CliVerificationReport {
  readonly schemaVersion: 1;
  readonly command: CliCommand;
  readonly status: CliVerificationStatus;
  readonly exitCode: 0 | 1 | 2;
  readonly diagnostics: readonly Diagnostic[];
  readonly summary: CliSummary;
}

export type FeatureId = 'US1' | 'US2' | 'US3' | 'US4' | 'US5' | 'US6';
export type PillarStatus = 'complete' | 'NOT RUN' | 'N/A';
export type Verdict = 'Pass' | 'Adjust' | 'Defer' | 'Reject';

export interface PillarRecord {
  readonly status: PillarStatus;
  readonly artifactPaths: readonly string[];
  readonly reason?: string | null;
  readonly commands?: readonly string[];
}

export interface EvaluationRecord {
  readonly tradeOffs: string;
  readonly criteriaCheck: string;
  readonly risks: readonly string[];
  readonly verdict: Verdict;
  readonly evidencePaths: readonly string[];
}

export interface FeatureCompletenessRecord {
  readonly featureId: FeatureId;
  readonly title: string;
  readonly documentation: PillarRecord;
  readonly tests: PillarRecord;
  readonly benchmarks: PillarRecord;
  readonly evaluation: EvaluationRecord;
  readonly verdict: Verdict;
}
