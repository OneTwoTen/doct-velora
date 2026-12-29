/**
 * ADR-03 thin static route/UI mapping PoC.
 *
 * NOT an HTTP router — Elysia owns HTTP dispatch. This module only maps a
 * resolved pathname to a UI kind + typed params for client-side navigation
 * decisions, assembled statically at module load (Constitution Principle V).
 *
 * Trade-off vs TanStack Router 1.172.1 / Start 1.170.3 / React Router 8.5.5:
 * ~30 lines, zero extra dependencies, no manifest lock-in, but no nested
 * layouts, loaders, or typed search/params code generation. Those comparisons
 * are hypotheses unless a PoC is actually run (NOT RUN in Gate A).
 */
import type { App } from '../server/app.ts';
import { ROUTE_TABLE } from '../server/routes.ts';

export type UiKind = 'api' | 'ssr' | 'csr' | 'ws' | 'sse' | 'static' | 'matrix';

export interface ResolvedUiRoute {
  kind: UiKind;
  pattern: string;
  params: Record<string, string>;
  /** Preserves the Elysia App contract for downstream Eden calls (no `any`). */
  api?: App;
}

interface CompiledPattern {
  kind: UiKind;
  pattern: string;
  regex: RegExp;
  keys: string[];
}

function compile(pattern: string, kind: UiKind): CompiledPattern {
  const keys: string[] = [];
  const escaped = pattern
    .split('/')
    .map((segment) => {
      const m = segment.match(/^:([A-Za-z0-9_]+)$/);
      if (m) { keys.push(m[1]!); return '([^/]+)'; }
      if (segment === '*') { keys.push('*'); return '(.*)'; }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { kind, pattern, regex: new RegExp(`^${escaped}/?$`), keys };
}

// Static assembly at module load; static paths precede dynamic patterns.
const COMPILED: readonly CompiledPattern[] = Object.freeze(
  [...ROUTE_TABLE]
    .sort((a, b) => Number(a.path.includes(':')) - Number(b.path.includes(':')))
    .map((r) => compile(r.path, r.kind)),
);

export function resolveUiRoute(pathname: string): ResolvedUiRoute | null {
  for (const entry of COMPILED) {
    const m = pathname.match(entry.regex);
    if (!m) continue;
    const params: Record<string, string> = {};
    for (let i = 0; i < entry.keys.length; i++) {
      params[entry.keys[i]!] = m[i + 1] ?? '';
    }
    return { kind: entry.kind, pattern: entry.pattern, params };
  }
  return null;
}
