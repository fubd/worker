type BootstrapKey = 'workspace' | 'session' | 'account' | 'share';

interface PrefetchedResponse {
  path: string;
  response: Promise<Response>;
}

declare global {
  interface Window {
    __swanPageBootstrap?: Partial<Record<BootstrapKey, PrefetchedResponse>>;
    __swanActiveUserId?: number | null;
  }
}

export function takePageBootstrap(key: BootstrapKey, path: string): Promise<Response> | null {
  if (typeof window === 'undefined') return null;
  const store = window.__swanPageBootstrap;
  const prefetched = store?.[key];
  if (!prefetched || prefetched.path !== path) return null;
  delete store[key];
  return prefetched.response;
}
