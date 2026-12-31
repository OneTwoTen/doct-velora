export {
  DEFAULT_BUILD_CONFIG,
  DEFAULT_CLI_CONFIG,
  IMMUTABLE_BOUNDARY_POLICY,
  loadConfig,
} from './config.ts';
export type { BoundaryConfig, BuildConfig, CliConfig, EnvConfig, VeloraConfig } from './config.ts';
export { loadTsconfigAliases, scanBoundary } from './boundary-guard.ts';
export type { BoundaryScanOptions, BoundaryScanResult } from './boundary-guard.ts';
export { evaluatePolicy } from './policy.ts';
export type {
  PolicyEvaluationInput,
  PolicyEvaluationResult,
  PolicyHook,
  PolicyHookContext,
} from './policy.ts';
export {
  buildClientRouteManifest,
  createRouteRegistry,
  createRouteRegistryAsync,
} from './route-registry.ts';
export type { ClientRouteEntry, CreateRouteRegistryOptions, SoftNavPayload } from './route-registry.ts';
export {
  sanitizeDiagnostic,
  sanitizeDiagnosticText,
  VeloraConfigError,
} from './errors.ts';
export type {
  BoundaryDiagnostic,
  Diagnostic,
  GenericDiagnostic,
  SecretLeakDiagnostic,
  StructuredRouteError,
  VeloraErrorCode,
} from './errors.ts';
export {
  DIAGNOSTIC_CATALOG,
  getDiagnosticCatalogEntry,
  listDiagnosticCatalog,
} from './diagnostics-catalog.ts';
export type { DiagnosticCatalogEntry, DiagnosticCategory } from './diagnostics-catalog.ts';
export { buildContextManifest } from './context-manifest.ts';
export type {
  BuildContextManifestOptions,
  ContextBoundaryFlag,
  ContextManifest,
  ContextManifestEntry,
  ContextManifestSummary,
  ContextReason,
  ContextRole,
} from './context-manifest.ts';
export type {
  CliCommand,
  CliSummary,
  CliVerificationReport,
  CliVerificationStatus,
  EvaluationRecord,
  FeatureCompletenessRecord,
  FeatureId,
  HydrationMode,
  PillarRecord,
  PillarStatus,
  Principal,
  RegisteredRoute,
  RenderContext,
  RouteConfig,
  RouteContext,
  RouteLoader,
  RouteMetadata,
  RouteModule,
  RouteModuleFactory,
  RoutePage,
  RouteRegistry,
  SeoMetadata,
  VeloraRenderer,
  Verdict,
} from './types.ts';
