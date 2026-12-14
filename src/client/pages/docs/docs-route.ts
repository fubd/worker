import type { LoaderFunction } from 'react-router';

import { emptyDocsRouteData, readCachedDocsRouteData } from '../../docs-loader';

type HydratingLoader = LoaderFunction & { hydrate?: boolean };

export const loader: HydratingLoader = async ({ request }) => {
  if (typeof window === 'undefined') return emptyDocsRouteData(request);
  return readCachedDocsRouteData(request) ?? emptyDocsRouteData(request);
};
loader.hydrate = true;

export function shouldRevalidate({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
  formMethod,
}: {
  currentUrl: URL;
  nextUrl: URL;
  defaultShouldRevalidate: boolean;
  formMethod?: string;
}) {
  if (formMethod) return defaultShouldRevalidate;
  const currentPath = currentUrl.pathname.replace(/^\/docs\/[^/]+\/?$/, '/docs');
  const nextPath = nextUrl.pathname.replace(/^\/docs\/[^/]+\/?$/, '/docs');
  if (currentPath === nextPath && currentUrl.search === nextUrl.search) return false;
  return defaultShouldRevalidate;
}
