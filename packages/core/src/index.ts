export {
  DEFAULT_BUILD_CONFIG,
  DEFAULT_CLI_CONFIG,
  IMMUTABLE_BOUNDARY_POLICY,
  loadConfig,
} from './config.ts';
export type { BoundaryConfig, BuildConfig, CliConfig, EnvConfig, VeloraConfig } from './config.ts';
export { scanBoundary } from './boundary-guard.ts';
export type { BoundaryScanOptions, BoundaryScanResult } from './boundary-guard.ts';
export {
  createRouteRegistry,
  createRouteRegistryAsync,
} from './route-registry.ts';
export type { CreateRouteRegistryOptions } from './route-registry.ts';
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
