/**
 * Static route table metadata resolved at startup (Constitution Principle V).
 * Elysia remains the HTTP router; this table is documentation + structured 404
 * metadata, never a custom router or per-request reflection.
 */

export interface RouteEntry {
  path: string;
  methods: readonly string[];
  kind: 'api' | 'ssr' | 'csr' | 'ws' | 'sse' | 'static' | 'matrix';
  description: string;
}

export const ROUTE_TABLE: readonly RouteEntry[] = Object.freeze([
  { path: '/api/health', methods: ['GET'], kind: 'api', description: 'Health probe JSON' },
  { path: '/api/items', methods: ['GET'], kind: 'api', description: 'Deterministic API Item fixture' },
  { path: '/api/items/:id', methods: ['GET'], kind: 'api', description: 'Single item lookup' },
  { path: '/ssr', methods: ['GET'], kind: 'ssr', description: 'React 19 server-rendered HTML route' },
  { path: '/csr', methods: ['GET'], kind: 'csr', description: 'React 19 client-rendered HTML shell' },
  { path: '/ws', methods: ['GET'], kind: 'ws', description: 'WebSocket echo/broadcast (local-only)' },
  { path: '/sse', methods: ['GET'], kind: 'sse', description: 'Server-Sent Events ordered stream' },
  { path: '/assets/:file', methods: ['GET'], kind: 'static', description: 'Built client assets' },
  // Routing-matrix paths (ADR-03 PoC precedence; no custom HTTP router).
  { path: '/matrix/static', methods: ['GET'], kind: 'matrix', description: 'Static precedence path' },
  { path: '/matrix/users/:id', methods: ['GET'], kind: 'matrix', description: 'Dynamic param path' },
  { path: '/matrix/users/:id/posts/:postId', methods: ['GET'], kind: 'matrix', description: 'Nested dynamic path' },
  { path: '/matrix/ssr', methods: ['GET'], kind: 'matrix', description: 'SSR-enabled route marker' },
  { path: '/matrix/csr', methods: ['GET'], kind: 'matrix', description: 'CSR-only route marker' },
]);

export interface StructuredNotFound {
  error: {
    code: string;
    message: string;
    path: string;
  };
}

/** Structured JSON 404 helper (never leaks stack traces or env values). */
export function structuredNotFound(message: string, code = 'NOT_FOUND', path = ''): StructuredNotFound {
  return { error: { code, message, path } };
}
