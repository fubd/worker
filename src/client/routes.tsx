import { useEffect } from 'react';
import { Outlet, useMatches, type RouteObject } from 'react-router';

import RootLayout from './layouts/RootLayout';
import ErrorPage from './pages/ErrorPage';
import NotFoundPage from './pages/NotFoundPage';
import {
  loadAccountRoute,
  loadDocsRoute,
  loadHomeRoute,
  loadLoginRoute,
  loadShareRoute,
  loadTrashRoute,
} from './route-loaders';

type HomeModule = typeof import('./pages/HomePage');
type LoginModule = typeof import('./pages/LoginPage');
type DocsModule = typeof import('./pages/DocsPage');
type ShareModule = typeof import('./pages/SharePage');
type AccountModule = typeof import('./pages/AccountPage');
type TrashModule = typeof import('./pages/TrashPage');

export interface InitialRouteModules {
  home?: HomeModule;
  login?: LoginModule;
  docs?: DocsModule;
  share?: ShareModule;
  account?: AccountModule;
  trash?: TrashModule;
}

function RouteFallback() {
  return null;
}

function RouteShell() {
  const matches = useMatches();
  const title = [...matches]
    .reverse()
    .map((match) => (match.handle as { title?: unknown } | undefined)?.title)
    .find((value): value is string => typeof value === 'string');
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
  return <Outlet />;
}

export function createRoutes(initial: InitialRouteModules = {}): RouteObject[] {
  const homeRoute: RouteObject = {
    id: 'home',
    index: true,
    handle: { title: '雨燕 · 让文字飞起来' },
    ...(initial.home
      ? { Component: initial.home.default }
      : {
          lazy: async () => ({ Component: (await loadHomeRoute()).default }),
        }),
  };

  const loginRoute: RouteObject = {
    id: 'login',
    path: 'login',
    handle: { title: '登录 · 雨燕' },
    ...(initial.login
      ? { Component: initial.login.default }
      : {
          lazy: async () => ({ Component: (await loadLoginRoute()).default }),
        }),
  };

  const docsRoute: RouteObject = {
    id: 'docs',
    path: 'docs/:documentId?',
    handle: { title: '全部文档' },
    ...(initial.docs
      ? {
          Component: initial.docs.default,
          HydrateFallback: initial.docs.HydrateFallback,
          loader: initial.docs.loader,
          shouldRevalidate: initial.docs.shouldRevalidate,
        }
      : {
          lazy: async () => {
            const route = await loadDocsRoute();
            return {
              Component: route.default,
              HydrateFallback: route.HydrateFallback,
              loader: route.loader,
              shouldRevalidate: route.shouldRevalidate,
            };
          },
        }),
  };

  const shareRoute: RouteObject = {
    id: 'share',
    path: 'share/:shareId',
    handle: { title: '只读分享 · 雨燕' },
    ...(initial.share
      ? { Component: initial.share.default }
      : {
          lazy: async () => ({ Component: (await loadShareRoute()).default }),
        }),
  };

  const accountRoute: RouteObject = {
    id: 'account',
    path: 'account',
    handle: { title: '账号设置 · 雨燕' },
    ...(initial.account
      ? { Component: initial.account.default }
      : {
          lazy: async () => ({ Component: (await loadAccountRoute()).default }),
        }),
  };

  const trashRoute: RouteObject = {
    id: 'trash',
    path: 'trash',
    handle: { title: '回收站 · 雨燕' },
    ...(initial.trash
      ? {
          Component: initial.trash.default,
          HydrateFallback: initial.trash.HydrateFallback,
          loader: initial.trash.loader,
        }
      : {
          lazy: async () => {
            const route = await loadTrashRoute();
            return {
              Component: route.default,
              HydrateFallback: route.HydrateFallback,
              loader: route.loader,
            };
          },
        }),
  };

  return [
    {
      id: 'root',
      element: <RouteShell />,
      errorElement: <ErrorPage />,
      HydrateFallback: RouteFallback,
      children: [
        homeRoute,
        loginRoute,
        shareRoute,
        {
          id: 'app',
          element: <RootLayout />,
          children: [docsRoute, accountRoute, trashRoute],
        },
        {
          id: 'not-found',
          path: '*',
          element: <NotFoundPage />,
          handle: { title: '页面不存在' },
        },
      ],
    },
  ];
}

export async function loadInitialRouteModules(pathname: string): Promise<InitialRouteModules> {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { home: await loadHomeRoute() };
  if (path === '/login') return { login: await loadLoginRoute() };
  if (path === '/account') return { account: await loadAccountRoute() };
  if (path === '/trash') return { trash: await loadTrashRoute() };
  if (path.startsWith('/share/')) return { share: await loadShareRoute() };
  if (path === '/docs' || path.startsWith('/docs/')) return { docs: await loadDocsRoute() };
  return {};
}
