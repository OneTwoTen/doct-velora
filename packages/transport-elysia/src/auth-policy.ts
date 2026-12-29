import type { Principal } from '@doct-velora/core';

export type { Principal };

export interface PolicyHookContext {
  readonly principal: Readonly<Principal> | null;
  readonly policy: string;
  readonly request: Request;
}

export type PolicyHook = (ctx: PolicyHookContext) => boolean | Promise<boolean>;

export interface PolicyDenial {
  readonly code: 'VELORA_POLICY_DENIED';
  readonly message: string;
  readonly hint?: string;
}

/** Stable, non-sensitive structured denial body (0 stack traces, 0 secrets). */
export function policyDenial(status: 401 | 403, hint?: string): PolicyDenial {
  return {
    code: 'VELORA_POLICY_DENIED',
    message: status === 401 ? 'Authentication is required for this route.' : 'Principal lacks the required policy.',
    ...(hint === undefined ? {} : { hint }),
  };
}
