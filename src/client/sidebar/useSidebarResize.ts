import {
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import { MAX_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH, clampSidebarWidth } from '../sidebar-layout';

interface SidebarResizeOptions {
  onSidebarWidthChange: (width: number) => void;
  onSidebarWidthCommit: () => void;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
}

export function useSidebarResize({
  onSidebarWidthChange,
  onSidebarWidthCommit,
  sidebarCollapsed,
  sidebarWidth,
}: SidebarResizeOptions) {
  const sidebarResizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const maxSidebarWidth = clampSidebarWidth(
    MAX_SIDEBAR_WIDTH,
    typeof window === 'undefined' ? MAX_SIDEBAR_WIDTH + 560 : window.innerWidth,
  );

  const resizeSidebar = (width: number) => {
    onSidebarWidthChange(clampSidebarWidth(width, window.innerWidth));
  };
  const handleResizeStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (sidebarCollapsed || event.button !== 0) return;
    sidebarResizeRef.current = {
      startX: event.clientX,
      startWidth: sidebarWidth,
    };
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handleResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = sidebarResizeRef.current;
    if (!start) return;
    resizeSidebar(start.startWidth + event.clientX - start.startX);
  };
  const finishSidebarResize = () => {
    if (!sidebarResizeRef.current) return;
    sidebarResizeRef.current = null;
    onSidebarWidthCommit();
  };
  const handleResizeEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!sidebarResizeRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    finishSidebarResize();
  };
  const handleResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 16;
    if (event.key === 'ArrowLeft') resizeSidebar(sidebarWidth - step);
    else if (event.key === 'ArrowRight') resizeSidebar(sidebarWidth + step);
    else if (event.key === 'Home') resizeSidebar(MIN_SIDEBAR_WIDTH);
    else if (event.key === 'End') {
      resizeSidebar(clampSidebarWidth(MAX_SIDEBAR_WIDTH, window.innerWidth));
    } else {
      return;
    }
    event.preventDefault();
    onSidebarWidthCommit();
  };

  return {
    finishSidebarResize,
    handleResizeEnd,
    handleResizeKeyDown,
    handleResizeMove,
    handleResizeStart,
    maxSidebarWidth,
    resizeSidebar,
  };
}
