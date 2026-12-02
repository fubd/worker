export const loadHomeRoute = () => import('./pages/HomePage');
export const loadLoginRoute = () => import('./pages/LoginPage');
export const loadDocsRoute = () => import(/* webpackChunkName: "docs-page" */ './pages/DocsPage');
export const loadTrashRoute = () =>
  import(/* webpackChunkName: "trash-page" */ './pages/TrashPage');
export const loadShareRoute = () =>
  import(/* webpackChunkName: "share-page" */ './pages/SharePage');
export const loadAccountRoute = () =>
  import(/* webpackChunkName: "account-page" */ './pages/AccountPage');
