import type { ClientRouteEntry, SeoMetadata, SoftNavPayload } from '@doct-velora/core';

export const SOFT_NAV_HEADER = 'x-velora-data';
export const MAX_REDIRECT_HOPS = 5;
const MAX_SCROLL_POSITIONS = 200;

export interface RouteMatch {
  readonly route: ClientRouteEntry;
  readonly params: Readonly<Record<string, string>>;
}

export interface CompiledRoute {
  readonly route: ClientRouteEntry;
  readonly segments: readonly string[];
  readonly score: number;
  readonly hasWildcard: boolean;
}

export interface RouterLocation {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}

export interface RouterState {
  readonly routeKey: string | null;
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly params: Readonly<Record<string, string>>;
  readonly data: unknown;
  readonly seo: Readonly<SeoMetadata> | null;
  readonly isPending: boolean;
  readonly error: { readonly status: number; readonly code: string; readonly message: string } | null;
}

export interface LinkClickLike {
  readonly button: number;
  readonly defaultPrevented: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

export interface InterceptOptions {
  readonly currentOrigin: string;
  readonly currentPathname: string;
  readonly currentSearch: string;
  readonly target?: string;
  readonly download?: string | boolean;
  readonly matcher: (pathname: string) => RouteMatch | null;
}

/** Collapse duplicate slashes and strip trailing slash (except root `/`). */
export function normalizePathname(rawPath: string): string {
  if (!rawPath || rawPath === '/') return '/';
  const collapsed = rawPath.replace(/\/{2,}/g, '/');
  const withLeading = collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
  return withLeading.length > 1 && withLeading.endsWith('/') ? withLeading.slice(0, -1) : withLeading;
}

/** Decode a single URL path segment safely without throwing on malformed `%` sequences. */
export function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Score routes so static segments always outrank dynamic params, which outrank wildcards. */
function computeRouteScore(segments: readonly string[], hasWildcard: boolean): number {
  let score = 0;
  for (const seg of segments) {
    if (seg === '*') {
      score += 1;
    } else if (seg.startsWith(':')) {
      score += 10;
    } else {
      score += 100;
    }
  }
  if (hasWildcard) score -= 50;
  return score;
}

/** Compile client-safe routes derived from `RouteRegistry` into an O(1) static + specificity-sorted matcher. */
export function compileRouteMatcher(
  routes: readonly ClientRouteEntry[],
): (rawPathname: string) => RouteMatch | null {
  const staticRoutes = new Map<string, RouteMatch>();
  const dynamicRoutes: CompiledRoute[] = [];

  for (const route of routes) {
    if (route.method !== 'GET') continue;
    const normalized = normalizePathname(route.path);
    const segments = normalized === '/' ? [] : normalized.slice(1).split('/');
    const hasWildcard = segments[segments.length - 1] === '*';
    const isDynamic = hasWildcard || segments.some((seg) => seg.startsWith(':'));
    if (!isDynamic) {
      if (!staticRoutes.has(normalized)) {
        staticRoutes.set(normalized, { route, params: {} });
      }
      continue;
    }
    dynamicRoutes.push({
      route,
      segments,
      score: computeRouteScore(segments, hasWildcard),
      hasWildcard,
    });
  }

  dynamicRoutes.sort((a, b) => b.score - a.score || a.route.path.localeCompare(b.route.path));

  return (rawPathname: string): RouteMatch | null => {
    const cleanPath = rawPathname.split('#', 1)[0]?.split('?', 1)[0] ?? '/';
    const normalized = normalizePathname(cleanPath);
    const staticHit = staticRoutes.get(normalized);
    if (staticHit !== undefined) return staticHit;
    if (dynamicRoutes.length === 0) return null;

    const inputSegments = normalized === '/' ? [] : normalized.slice(1).split('/');

    for (const entry of dynamicRoutes) {
      const params: Record<string, string> = {};
      if (entry.hasWildcard) {
        const prefixLen = entry.segments.length - 1;
        if (inputSegments.length < prefixLen) continue;
        let matched = true;
        for (let i = 0; i < prefixLen; i += 1) {
          const pat = entry.segments[i]!;
          const seg = inputSegments[i]!;
          if (pat.startsWith(':')) {
            params[pat.slice(1)] = safeDecodeSegment(seg);
          } else if (pat !== seg) {
            matched = false;
            break;
          }
        }
        if (!matched) continue;
        params['*'] = inputSegments.slice(prefixLen).map(safeDecodeSegment).join('/');
        return { route: entry.route, params };
      }

      if (inputSegments.length !== entry.segments.length) continue;
      let matched = true;
      for (let i = 0; i < entry.segments.length; i += 1) {
        const pat = entry.segments[i]!;
        const seg = inputSegments[i]!;
        if (pat.startsWith(':')) {
          params[pat.slice(1)] = safeDecodeSegment(seg);
        } else if (pat !== seg) {
          matched = false;
          break;
        }
      }
      if (matched) return { route: entry.route, params };
    }

    return null;
  };
}

/** Reject dangerous schemes (`javascript:`, `data:`, `vbscript:`), protocol-relative URLs, and cross-origin redirects. */
export function sanitizeRedirectUrl(target: string, currentOrigin: string): string | null {
  if (!target || /[\u0000-\u001f\u007f]/.test(target)) return null;
  const trimmed = target.trim();
  if (trimmed.startsWith('//')) return null;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, currentOrigin);
    if (resolved.origin !== currentOrigin) return null;
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return `${normalizePathname(resolved.pathname)}${resolved.search}${resolved.hash}`;
  } catch {
    return null;
  }
}

/** Determine whether a `<Link>` click should perform soft navigation instead of native browser navigation. */
export function shouldInterceptLinkClick(
  event: LinkClickLike,
  href: string,
  options: InterceptOptions,
): boolean {
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if (options.target && options.target !== '_self') return false;
  if (options.download !== undefined && options.download !== false) return false;

  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('//')) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('data:')
  ) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, options.currentOrigin);
  } catch {
    return false;
  }
  if (parsed.origin !== options.currentOrigin) return false;

  const targetPath = normalizePathname(parsed.pathname);
  const currentPath = normalizePathname(options.currentPathname);
  if (targetPath === currentPath && parsed.search === options.currentSearch && parsed.hash) {
    return false;
  }

  const matched = options.matcher(targetPath);
  if (!matched || matched.route.hydration !== true) return false;

  return true;
}

export interface RouterEnvironment {
  readonly origin: string;
  readonly getScrollY: () => number;
  readonly scrollTo: (y: number) => void;
  readonly scrollToHash: (hash: string) => void;
  readonly pushState: (state: unknown, url: string) => void;
  readonly replaceState: (state: unknown, url: string) => void;
  readonly hardNavigate: (url: string) => void;
  readonly updateSeo: (seo: Readonly<SeoMetadata>) => void;
}

export interface RouterControllerOptions {
  readonly routes: readonly ClientRouteEntry[];
  readonly initialState: RouterState;
  readonly fetchData?: (url: string, signal: AbortSignal) => Promise<Response>;
  readonly loadChunk?: (routeKey: string) => Promise<unknown>;
  readonly env?: RouterEnvironment;
}

function defaultEnv(): RouterEnvironment {
  return {
    origin: typeof window !== 'undefined' ? window.location.origin : 'http://localhost',
    getScrollY: () => (typeof window !== 'undefined' ? window.scrollY : 0),
    scrollTo: (y: number) => {
      if (typeof window !== 'undefined') window.scrollTo(0, y);
    },
    scrollToHash: (hash: string) => {
      if (typeof document === 'undefined' || !hash) return;
      const el = document.getElementById(hash.slice(1));
      if (el) el.scrollIntoView();
    },
    pushState: (state: unknown, url: string) => {
      if (typeof window !== 'undefined') window.history.pushState(state, '', url);
    },
    replaceState: (state: unknown, url: string) => {
      if (typeof window !== 'undefined') window.history.replaceState(state, '', url);
    },
    hardNavigate: (url: string) => {
      if (typeof window !== 'undefined') window.location.assign(url);
    },
    updateSeo: (seo: Readonly<SeoMetadata>) => {
      if (typeof document === 'undefined') return;
      document.title = seo.title;
      const desc = document.querySelector('meta[name="description"]');
      if (desc) desc.setAttribute('content', seo.description);
      const canonical = document.querySelector('link[rel="canonical"]');
      if (canonical) canonical.setAttribute('href', seo.canonical);
    },
  };
}

function defaultFetchData(url: string, signal: AbortSignal): Promise<Response> {
  return fetch(url, {
    method: 'GET',
    headers: {
      [SOFT_NAV_HEADER]: '1',
      accept: 'application/json',
    },
    signal,
    credentials: 'same-origin',
  });
}

/** Validate the soft-nav JSON contract before trusting data, redirect or SEO fields. */
function isValidSoftNavPayload(value: unknown, expectedRouteKey: string): value is SoftNavPayload {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  if (payload.schemaVersion !== 1 || payload.status !== 200) return false;
  if (payload.routeKey !== expectedRouteKey) return false;
  const seo = payload.seo;
  if (typeof seo !== 'object' || seo === null || Array.isArray(seo)) return false;
  const seoFields = seo as Record<string, unknown>;
  if (
    typeof seoFields.title !== 'string' ||
    typeof seoFields.description !== 'string' ||
    typeof seoFields.canonical !== 'string'
  ) {
    return false;
  }
  if (payload.redirect !== undefined && typeof payload.redirect !== 'string') return false;
  return true;
}

export class RouterController {
  readonly matcher: (pathname: string) => RouteMatch | null;
  private state: RouterState;
  private readonly listeners = new Set<(state: RouterState) => void>();
  private readonly scrollPositions = new Map<string, number>();
  private readonly fetchData: (url: string, signal: AbortSignal) => Promise<Response>;
  private readonly loadChunk?: (routeKey: string) => Promise<unknown>;
  private readonly env: RouterEnvironment;
  private activeAbort: AbortController | null = null;
  private latestNavId = 0;

  constructor(options: RouterControllerOptions) {
    this.matcher = compileRouteMatcher(options.routes);
    this.state = options.initialState;
    this.fetchData = options.fetchData ?? defaultFetchData;
    this.loadChunk = options.loadChunk;
    this.env = options.env ?? defaultEnv();
  }

  getState(): RouterState {
    return this.state;
  }

  subscribe(listener: (state: RouterState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(next: RouterState): void {
    this.state = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  private currentUrlKey(): string {
    return `${normalizePathname(this.state.pathname)}${this.state.search}`;
  }

  async navigate(
    rawUrl: string,
    opts: {
      readonly replace?: boolean;
      readonly scroll?: boolean;
      readonly fromPopState?: boolean;
      readonly redirectHop?: number;
    } = {},
  ): Promise<void> {
    const hop = opts.redirectHop ?? 0;
    if (hop > MAX_REDIRECT_HOPS) {
      this.env.hardNavigate(rawUrl);
      return;
    }

    const sanitized = sanitizeRedirectUrl(rawUrl, this.env.origin);
    if (!sanitized) {
      this.setState({
        ...this.state,
        isPending: false,
        error: { status: 400, code: 'VELORA_ROUTE_INVALID', message: 'Invalid or unsafe navigation URL.' },
      });
      return;
    }

    const parsed = new URL(sanitized, this.env.origin);
    const nextPathname = normalizePathname(parsed.pathname);
    const nextSearch = parsed.search;
    const nextHash = parsed.hash;
    const nextFullUrl = `${nextPathname}${nextSearch}${nextHash}`;
    const prevKey = this.currentUrlKey();

    if (!opts.fromPopState && nextPathname === normalizePathname(this.state.pathname) && nextSearch === this.state.search && nextHash === this.state.hash) {
      return;
    }

    const matched = this.matcher(nextPathname);
    if (!matched || matched.route.hydration !== true) {
      this.env.hardNavigate(nextFullUrl);
      return;
    }

    if (!opts.fromPopState) {
      this.scrollPositions.delete(prevKey);
      this.scrollPositions.set(prevKey, this.env.getScrollY());
      if (this.scrollPositions.size > MAX_SCROLL_POSITIONS) {
        const oldest = this.scrollPositions.keys().next().value;
        if (oldest !== undefined) this.scrollPositions.delete(oldest);
      }
    }

    if (this.activeAbort) {
      this.activeAbort.abort();
    }
    const controller = new AbortController();
    this.activeAbort = controller;
    const navId = ++this.latestNavId;

    this.setState({
      ...this.state,
      isPending: true,
      error: null,
    });

    const dataPromise = this.fetchData(`${nextPathname}${nextSearch}`, controller.signal);
    const chunkPromise = this.loadChunk ? this.loadChunk(matched.route.key) : Promise.resolve(null);

    let response: Response;
    try {
      const [res] = await Promise.all([dataPromise, chunkPromise]);
      response = res;
    } catch (err) {
      if (navId !== this.latestNavId || controller.signal.aborted) return;
      const isChunkError = err instanceof Error && /chunk|module|import/i.test(err.message);
      if (isChunkError) {
        this.env.hardNavigate(nextFullUrl);
        return;
      }
      this.setState({
        ...this.state,
        isPending: false,
        error: { status: 0, code: 'VELORA_LOADER_ERROR', message: 'Navigation failed due to a network error.' },
      });
      return;
    }

    if (navId !== this.latestNavId) return;

    if (response.status === 401 || response.status === 403) {
      let message = response.status === 401 ? 'Authentication is required for this route.' : 'Principal lacks the required policy.';
      try {
        const body = (await response.json()) as { message?: string };
        if (typeof body.message === 'string') message = body.message;
      } catch {
        // Keep safe fallback message.
      }
      if (navId !== this.latestNavId) return;
      this.setState({
        ...this.state,
        routeKey: matched.route.key,
        pathname: nextPathname,
        search: nextSearch,
        hash: nextHash,
        params: matched.params,
        data: null,
        isPending: false,
        error: { status: response.status, code: 'VELORA_POLICY_DENIED', message },
      });
      return;
    }

    if (response.status === 404) {
      this.env.hardNavigate(nextFullUrl);
      return;
    }

    if (!response.ok) {
      this.setState({
        ...this.state,
        isPending: false,
        error: { status: response.status, code: 'VELORA_LOADER_ERROR', message: 'Failed to load route data.' },
      });
      return;
    }

    let payload: SoftNavPayload;
    try {
      const rawPayload: unknown = await response.json();
      if (navId !== this.latestNavId) return;
      if (!isValidSoftNavPayload(rawPayload, matched.route.key)) {
        this.env.hardNavigate(nextFullUrl);
        return;
      }
      payload = rawPayload;
    } catch {
      if (navId !== this.latestNavId) return;
      this.env.hardNavigate(nextFullUrl);
      return;
    }

    if (navId !== this.latestNavId) return;

    if (payload.redirect) {
      const safeRedirect = sanitizeRedirectUrl(payload.redirect, this.env.origin);
      if (!safeRedirect) {
        this.setState({
          ...this.state,
          isPending: false,
          error: { status: 400, code: 'VELORA_ROUTE_INVALID', message: 'Unsafe redirect target rejected.' },
        });
        return;
      }
      await this.navigate(safeRedirect, { replace: true, redirectHop: hop + 1 });
      return;
    }

    if (!opts.fromPopState) {
      const histState = { veloraKey: `${nextPathname}${nextSearch}` };
      if (opts.replace) {
        this.env.replaceState(histState, nextFullUrl);
      } else {
        this.env.pushState(histState, nextFullUrl);
      }
    }

    this.env.updateSeo(payload.seo);

    this.setState({
      routeKey: payload.routeKey,
      pathname: nextPathname,
      search: nextSearch,
      hash: nextHash,
      params: matched.params,
      data: payload.data,
      seo: payload.seo,
      isPending: false,
      error: null,
    });

    if (opts.fromPopState) {
      const saved = this.scrollPositions.get(`${nextPathname}${nextSearch}`) ?? 0;
      this.env.scrollTo(saved);
    } else if (opts.scroll !== false) {
      if (nextHash) {
        this.env.scrollToHash(nextHash);
      } else {
        this.env.scrollTo(0);
      }
    }
  }

  handlePopState(rawUrl: string): Promise<void> {
    return this.navigate(rawUrl, { fromPopState: true });
  }

  dispose(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    this.listeners.clear();
  }
}
