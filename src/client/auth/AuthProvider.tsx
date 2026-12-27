import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { api, ApiError } from '../api/client';
import { invalidateDocsRouteCache } from '../docs-loader';
import { syncHomeSession } from '../public-shell';
import type { AuthRecoverInput, AuthSessionResponse, AuthUser } from '@/shared/types';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';
type LoginProvider = 'google' | 'github';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  signIn: (provider: LoginProvider) => void;
  bindProvider: (provider: LoginProvider) => void;
  register: (input: { username: string; password: string }) => Promise<void>;
  signInWithPassword: (identifier: string, password: string) => Promise<void>;
  setPassword: (input: { currentPassword?: string; password: string }) => Promise<void>;
  recoverWithCode: (input: AuthRecoverInput) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  hydrateUser: (user: AuthUser) => void;
  markUnauthenticated: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function sameAuthUser(left: AuthUser | null, right: AuthUser): boolean {
  return (
    left !== null &&
    left.id === right.id &&
    left.username === right.username &&
    left.email === right.email &&
    left.name === right.name &&
    left.avatarUrl === right.avatarUrl &&
    left.avatarSource === right.avatarSource &&
    left.hasPassword === right.hasPassword &&
    left.linkedProviders.length === right.linkedProviders.length &&
    left.linkedProviders.every((provider, index) => provider === right.linkedProviders[index])
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const session = useRef<Promise<AuthSessionResponse> | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const routeOwnsSessionBootstrap =
    typeof window !== 'undefined' &&
    /^\/(?:docs|trash|account)(?:\/|$)/.test(window.location.pathname);

  const refresh = useCallback(async () => {
    setStatus((current) => (current === 'authenticated' ? current : 'loading'));
    const pending = (session.current ??= api.getSession());
    try {
      await syncHomeSession(() => pending);
      const result = await pending;
      window.__swanActiveUserId = result.user.id;
      setUser((current) => (sameAuthUser(current, result.user) ? current : result.user));
      setStatus('authenticated');
    } catch (error) {
      session.current = null;
      setUser(null);
      setStatus('unauthenticated');
      if (!(error instanceof ApiError) || error.status !== 401) {
        console.error('[auth] session request failed', error);
      }
    }
  }, []);

  useEffect(() => {
    if (!routeOwnsSessionBootstrap) void refresh();
  }, [refresh, routeOwnsSessionBootstrap]);

  const signIn = useCallback((provider: LoginProvider) => {
    window.location.assign(`/api/auth/${provider}`);
  }, []);

  const bindProvider = useCallback((provider: LoginProvider) => {
    window.location.assign(`/api/auth/${provider}?bind=1`);
  }, []);

  const register = useCallback(async (input: { username: string; password: string }) => {
    const session = await api.register(input);
    window.__swanActiveUserId = session.user.id;
    invalidateDocsRouteCache();
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const signInWithPassword = useCallback(async (identifier: string, password: string) => {
    const session = await api.loginWithPassword(identifier, password);
    window.__swanActiveUserId = session.user.id;
    invalidateDocsRouteCache();
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const setPassword = useCallback(async (input: { currentPassword?: string; password: string }) => {
    const session = await api.setPassword(input);
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const recoverWithCode = useCallback(async (input: AuthRecoverInput) => {
    const session = await api.recoverWithRecoveryCode(input);
    window.__swanActiveUserId = session.user.id;
    invalidateDocsRouteCache();
    setUser(session.user);
    setStatus('authenticated');
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      window.__swanActiveUserId = null;
      invalidateDocsRouteCache();
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  const markUnauthenticated = useCallback(() => {
    session.current = null;
    window.__swanActiveUserId = null;
    invalidateDocsRouteCache();
    setUser(null);
    setStatus('unauthenticated');
  }, []);

  const hydrateUser = useCallback((nextUser: AuthUser) => {
    if (window.__swanActiveUserId != null && window.__swanActiveUserId !== nextUser.id) return;
    window.__swanActiveUserId = nextUser.id;
    session.current = null;
    setUser((current) => (sameAuthUser(current, nextUser) ? current : nextUser));
    setStatus('authenticated');
  }, []);

  const value = useMemo(
    () => ({
      status,
      user,
      signIn,
      bindProvider,
      register,
      signInWithPassword,
      setPassword,
      recoverWithCode,
      signOut,
      refresh,
      hydrateUser,
      markUnauthenticated,
    }),
    [
      bindProvider,
      hydrateUser,
      markUnauthenticated,
      refresh,
      recoverWithCode,
      register,
      setPassword,
      signIn,
      signInWithPassword,
      signOut,
      status,
      user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return context;
}
