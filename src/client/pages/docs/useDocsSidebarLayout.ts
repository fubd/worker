import { useEffect, useRef, useState, type CSSProperties } from 'react';

import {
  clampSidebarWidth,
  DESKTOP_SIDEBAR_MIN_VIEWPORT,
  readSidebarLayout,
  writeSidebarLayout,
  type SidebarLayout,
} from '../../sidebar-layout';

export function useDocsSidebarLayout() {
  const [sidebarLayout, setSidebarLayout] = useState<SidebarLayout>(() => readSidebarLayout());
  const sidebarLayoutRef = useRef(sidebarLayout);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < DESKTOP_SIDEBAR_MIN_VIEWPORT) return;
      const current = sidebarLayoutRef.current;
      const width = clampSidebarWidth(current.width, window.innerWidth);
      if (width === current.width) return;

      const next = { ...current, width };
      sidebarLayoutRef.current = next;
      setSidebarLayout(next);
      writeSidebarLayout(next);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const updateSidebarLayout = (next: SidebarLayout) => {
    sidebarLayoutRef.current = next;
    setSidebarLayout(next);
  };
  const toggleSidebarLayout = () => {
    const current = sidebarLayoutRef.current;
    const next = { ...current, collapsed: !current.collapsed };
    updateSidebarLayout(next);
    writeSidebarLayout(next);
  };
  const changeSidebarWidth = (width: number) => {
    const current = sidebarLayoutRef.current;
    updateSidebarLayout({
      ...current,
      width: clampSidebarWidth(width, window.innerWidth),
    });
  };
  const commitSidebarWidth = () => writeSidebarLayout(sidebarLayoutRef.current);
  const workspaceStyle = {
    '--swan-sidebar-width': `${sidebarLayout.width}px`,
  } as CSSProperties;

  return {
    changeSidebarWidth,
    commitSidebarWidth,
    sidebarLayout,
    toggleSidebarLayout,
    workspaceStyle,
  };
}
