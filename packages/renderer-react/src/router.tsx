import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  MAX_REDIRECT_HOPS,
  RouterController,
  SOFT_NAV_HEADER,
  compileRouteMatcher,
  normalizePathname,
  safeDecodeSegment,
  sanitizeRedirectUrl,
  shouldInterceptLinkClick,
  type LinkClickLike,
  type RouteMatch,
  type RouterControllerOptions,
  type RouterEnvironment,
  type RouterState,
} from './router-core';

export {
  MAX_REDIRECT_HOPS,
  RouterController,
  SOFT_NAV_HEADER,
  compileRouteMatcher,
  normalizePathname,
  safeDecodeSegment,
  sanitizeRedirectUrl,
  shouldInterceptLinkClick,
};
export type { LinkClickLike, RouteMatch, RouterControllerOptions, RouterEnvironment, RouterState };

export interface RouterContextValue extends RouterState {
  navigate(url: string, opts?: { readonly replace?: boolean; readonly scroll?: boolean }): Promise<void>;
  replace(url: string, opts?: { readonly scroll?: boolean }): Promise<void>;
  back(): void;
  forward(): void;
  readonly controller: RouterController;
}

const RouterContext = createContext<RouterContextValue | null>(null);

export interface RouterProviderProps {
  readonly controller: RouterController;
  readonly children: ReactNode;
}

export function RouterProvider({ controller, children }: RouterProviderProps) {
  const [state, setState] = useState<RouterState>(() => controller.getState());

  useEffect(() => {
    const unsubscribe = controller.subscribe(setState);
    const onPopState = () => {
      if (typeof window === 'undefined') return;
      void controller.handlePopState(`${window.location.pathname}${window.location.search}${window.location.hash}`);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('popstate', onPopState);
    }
    return () => {
      unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('popstate', onPopState);
      }
    };
  }, [controller]);

  const navigate = useCallback(
    (url: string, opts?: { readonly replace?: boolean; readonly scroll?: boolean }) => controller.navigate(url, opts),
    [controller],
  );
  const replace = useCallback(
    (url: string, opts?: { readonly scroll?: boolean }) => controller.navigate(url, { ...opts, replace: true }),
    [controller],
  );
  const back = useCallback(() => {
    if (typeof window !== 'undefined') window.history.back();
  }, []);
  const forward = useCallback(() => {
    if (typeof window !== 'undefined') window.history.forward();
  }, []);

  const value = useMemo<RouterContextValue>(
    () => ({ ...state, navigate, replace, back, forward, controller }),
    [state, navigate, replace, back, forward, controller],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterContextValue {
  const ctx = useContext(RouterContext);
  if (!ctx) {
    throw new Error('useRouter() must be used inside a <RouterProvider>.');
  }
  return ctx;
}

export function useParams<T extends Readonly<Record<string, string>> = Readonly<Record<string, string>>>(): T {
  return useRouter().params as T;
}

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  readonly href: string;
  readonly replace?: boolean;
  readonly scroll?: boolean;
}

export function Link({
  href,
  replace,
  scroll,
  target,
  download,
  onClick,
  ...rest
}: LinkProps) {
  const router = useRouter();
  const isActive = normalizePathname(href.split('#', 1)[0]?.split('?', 1)[0] ?? '/') === normalizePathname(router.pathname);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (onClick) onClick(event);
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const shouldIntercept = shouldInterceptLinkClick(event, href, {
      currentOrigin: origin,
      currentPathname: router.pathname,
      currentSearch: router.search,
      target,
      download,
      matcher: router.controller.matcher,
    });
    if (!shouldIntercept) return;
    event.preventDefault();
    void router.navigate(href, { replace, scroll });
  };

  return (
    <a
      href={href}
      target={target}
      download={download}
      aria-current={isActive ? 'page' : rest['aria-current']}
      onClick={handleClick}
      {...rest}
    />
  );
}
