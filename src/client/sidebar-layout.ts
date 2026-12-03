export const SIDEBAR_LAYOUT_STORAGE_KEY = 'swan:sidebar-layout';
export const DEFAULT_SIDEBAR_WIDTH = 300;
export const MIN_SIDEBAR_WIDTH = 248;
export const MAX_SIDEBAR_WIDTH = 420;
export const DESKTOP_SIDEBAR_MIN_VIEWPORT = 861;
export const COLLAPSED_SIDEBAR_WIDTH = 68;
export const WORKSPACE_MIN_CONTENT_WIDTH = 560;

export interface SidebarLayout {
  collapsed: boolean;
  width: number;
}

export function clampSidebarWidth(width: number, viewportWidth: number): number {
  const availableMax = Math.max(
    MIN_SIDEBAR_WIDTH,
    viewportWidth - COLLAPSED_SIDEBAR_WIDTH - WORKSPACE_MIN_CONTENT_WIDTH,
  );
  const maxWidth = Math.min(MAX_SIDEBAR_WIDTH, availableMax);
  return Math.round(Math.min(maxWidth, Math.max(MIN_SIDEBAR_WIDTH, width)));
}

export function readSidebarLayout(): SidebarLayout {
  const fallback = { collapsed: false, width: DEFAULT_SIDEBAR_WIDTH };
  if (typeof window === 'undefined') return fallback;

  try {
    const value = JSON.parse(
      window.localStorage.getItem(SIDEBAR_LAYOUT_STORAGE_KEY) ?? 'null',
    ) as Partial<SidebarLayout> | null;
    const layoutViewport =
      window.innerWidth >= DESKTOP_SIDEBAR_MIN_VIEWPORT
        ? window.innerWidth
        : MAX_SIDEBAR_WIDTH + COLLAPSED_SIDEBAR_WIDTH + WORKSPACE_MIN_CONTENT_WIDTH;
    return {
      collapsed: value?.collapsed === true,
      width: clampSidebarWidth(Number(value?.width) || DEFAULT_SIDEBAR_WIDTH, layoutViewport),
    };
  } catch {
    return fallback;
  }
}

export function writeSidebarLayout(layout: SidebarLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIDEBAR_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // 浏览器禁用本地存储时仍保留当前会话内的布局。
  }
}
