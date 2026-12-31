import type { Principal } from './types.ts';

export interface PolicyHookContext {
  readonly principal: Readonly<Principal> | null;
  readonly policy: string;
  readonly request: Request;
}

export type PolicyHook = (ctx: PolicyHookContext) => boolean | Promise<boolean>;

export type PolicyEvaluationResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly status: 401 | 403 };

export interface PolicyEvaluationInput {
  readonly principal: Readonly<Principal> | null;
  readonly policy?: string | undefined;
  readonly request: Request;
  readonly policyHook?: PolicyHook | undefined;
  /** Realtime requires an explicit hook for named policies. */
  readonly requireHookForRole?: boolean;
}

/**
 * Single shared policy evaluator for SSR, soft-navigation, WebSocket, and SSE.
 * `public` allows anonymous access; every other policy denies a null principal (401)
 * before the hook runs. When a hook is supplied it is authoritative for all non-public
 * policies (including `authenticated`); with no hook, `authenticated` allows any
 * non-null principal. Named policies require a matching role on HTTP and a hook on realtime.
 */
export async function evaluatePolicy(input: PolicyEvaluationInput): Promise<PolicyEvaluationResult> {
  const policy = input.policy ?? 'public';
  if (policy === 'public') return { allowed: true };

  const principal = input.principal ?? null;
  if (principal === null) return { allowed: false, status: 401 };

  const hook = input.policyHook;
  if (hook !== undefined) {
    let allowed = false;
    try {
      allowed = (await hook({ principal, policy, request: input.request })) === true;
    } catch {
      allowed = false;
    }
    return allowed ? { allowed: true } : { allowed: false, status: 403 };
  }

  if (policy === 'authenticated') return { allowed: true };
  if (input.requireHookForRole) return { allowed: false, status: 403 };
  const roles = Array.isArray(principal.roles) ? principal.roles : [];
  return roles.includes(policy) ? { allowed: true } : { allowed: false, status: 403 };
}
