/**
 * Stable diagnostic code catalog (ADR-09) and structured error/diagnostic types.
 * No diagnostic message or hint may contain stack traces, env values, or secret values.
 */
export type VeloraErrorCode =
  | 'VELORA_BOUNDARY_VIOLATION'
  | 'VELORA_SECRET_LEAK'
  | 'VELORA_ROUTE_INVALID'
  | 'VELORA_LOADER_ERROR'
  | 'VELORA_LOADER_TIMEOUT'
  | 'VELORA_POLICY_DENIED'
  | 'VELORA_CONFIG_INVALID'
  | 'VELORA_CLI_INVALID_FLAG'
  | 'VELORA_HYDRATION_MISMATCH'
  | 'VELORA_BUILD_FAILED'
  | 'VELORA_TEST_FAILED'
  | 'VELORA_SEO_MISSING'
  | 'VELORA_SCHEMA_INVALID'
  | 'VELORA_BACKPRESSURE_TIMEOUT'
  | 'VELORA_PERF_BUDGET_EXCEEDED'
  | 'VELORA_CONTEXT_SCOPE_INVALID'
  | 'VELORA_SERVICE_UNAVAILABLE';

export interface StructuredRouteError {
  readonly code:
    | 'VELORA_LOADER_ERROR'
    | 'VELORA_LOADER_TIMEOUT'
    | 'VELORA_POLICY_DENIED'
    | 'VELORA_ROUTE_INVALID';
  readonly message: string;
  readonly status: 401 | 403 | 404 | 408 | 500;
  readonly hint?: string;
}

export interface BoundaryDiagnostic {
  readonly code: 'VELORA_BOUNDARY_VIOLATION';
  readonly severity: 'error';
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly hint: string;
  readonly importChain?: readonly string[];
  readonly column?: number;
}

export interface SecretLeakDiagnostic {
  readonly code: 'VELORA_SECRET_LEAK';
  readonly severity: 'error';
  readonly file: string;
  readonly line: number | null;
  readonly message: string;
  readonly hint: string;
  readonly source: 'ast' | 'bundle' | 'ssr-html';
  readonly envName?: string | null;
}

export interface GenericDiagnostic {
  readonly code:
    | 'VELORA_ROUTE_INVALID'
    | 'VELORA_LOADER_ERROR'
    | 'VELORA_LOADER_TIMEOUT'
    | 'VELORA_POLICY_DENIED'
    | 'VELORA_CONFIG_INVALID'
    | 'VELORA_CLI_INVALID_FLAG'
    | 'VELORA_HYDRATION_MISMATCH'
    | 'VELORA_BUILD_FAILED'
    | 'VELORA_TEST_FAILED'
    | 'VELORA_SEO_MISSING'
    | 'VELORA_SCHEMA_INVALID'
    | 'VELORA_BACKPRESSURE_TIMEOUT'
    | 'VELORA_PERF_BUDGET_EXCEEDED'
    | 'VELORA_CONTEXT_SCOPE_INVALID'
    | 'VELORA_SERVICE_UNAVAILABLE';
  readonly severity: 'error' | 'warning';
  readonly file: string | null;
  readonly line: number | null;
  readonly message: string;
  readonly hint?: string;
}

export type Diagnostic = BoundaryDiagnostic | SecretLeakDiagnostic | GenericDiagnostic;

const STACK_FRAME = /\n\s+at\s+[^\n]+/g;
const SECRET_ASSIGNMENT = /(?:secret|token|password|api[_-]?key)\s*[:=]\s*\S+/gi;
// Authorization headers and space-separated credential forms do not use `key=value`.
const BEARER_CREDENTIAL = /\bBearer\s+\S+/gi;
const AUTHORIZATION_HEADER = /\bAuthorization\s*[:=]\s*(?:(?:Bearer|Basic)\s+)?\S+/gi;
// Require a credential-looking value (8+ chars) so prose such as "token expired" is not mangled.
const SPACE_SEPARATED_SECRET = /\b(?:secret|token|password|api[_-]?key)\s+(?:Bearer\s+)?(?=[A-Za-z0-9._~+/=-]{8,}\b)\S+/gi;

/** Redact stack frames, auth headers, and inline secret assignments from diagnostic text (Principle VI). */
export function sanitizeDiagnosticText(text: string): string {
  return text
    .replace(STACK_FRAME, '')
    .replace(AUTHORIZATION_HEADER, 'Authorization=[REDACTED]')
    .replace(BEARER_CREDENTIAL, 'Bearer [REDACTED]')
    .replace(SPACE_SEPARATED_SECRET, (match) => match.split(/\s+/)[0] + '=[REDACTED]')
    .replace(SECRET_ASSIGNMENT, (match) => match.split(/[:=]/)[0] + '=[REDACTED]')
    .trim();
}

/** Enforce hygiene invariants on every diagnostic before it crosses the CLI boundary. */
export function sanitizeDiagnostic<T extends Diagnostic>(diagnostic: T): T {
  return {
    ...diagnostic,
    message: sanitizeDiagnosticText(diagnostic.message),
    ...(diagnostic.hint === undefined ? {} : { hint: sanitizeDiagnosticText(diagnostic.hint) }),
    ...('envName' in diagnostic && diagnostic.envName !== undefined
      ? { envName: diagnostic.envName }
      : {}),
  } as T;
}

/** Thrown by loadConfig and config validation with a stable VELORA_CONFIG_INVALID code. */
export class VeloraConfigError extends Error {
  readonly code = 'VELORA_CONFIG_INVALID' as const;
  readonly diagnostic: GenericDiagnostic;

  constructor(message: string, hint?: string, file: string | null = null) {
    const safeMessage = sanitizeDiagnosticText(message);
    super(safeMessage);
    this.name = 'VeloraConfigError';
    this.diagnostic = {
      code: 'VELORA_CONFIG_INVALID',
      severity: 'error',
      file,
      line: null,
      message: safeMessage,
      ...(hint === undefined ? {} : { hint: sanitizeDiagnosticText(hint) }),
    };
  }
}
