import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react';
import { Search } from 'lucide-react';

import { MIN_SIDEBAR_WIDTH } from '../../sidebar-layout';
import { SidebarDocumentSection, type SidebarSectionContext } from './SidebarDocumentSection';

interface WorkspaceSidebarPanelProps {
  maxSidebarWidth: number;
  onResizeEnd: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizeKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onResizeMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizeStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizeToDefault: () => void;
  onOpenSearch: () => void;
  onSidebarWidthCommit: () => void;
  sectionContext: SidebarSectionContext;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  toolbarAction: ReactNode;
}

export function WorkspaceSidebarPanel({
  maxSidebarWidth,
  onResizeEnd,
  onResizeKeyDown,
  onResizeMove,
  onResizeStart,
  onResizeToDefault,
  onOpenSearch,
  onSidebarWidthCommit,
  sectionContext,
  sidebarCollapsed,
  sidebarWidth,
  toolbarAction,
}: WorkspaceSidebarPanelProps) {
  return (
    <>
      <div
        id="swan-documents-panel"
        className="swan-documents-panel"
        aria-hidden={sidebarCollapsed}
      >
        <div className="swan-sidebar-toolbar">
          <button
            type="button"
            className="swan-sidebar-quick-open"
            aria-label="搜索或跳转"
            aria-keyshortcuts="Meta+K Control+K"
            onClick={onOpenSearch}
          >
            <Search aria-hidden="true" size={15} strokeWidth={1.8} />
            <span>搜索</span>
            <kbd>⌘K</kbd>
          </button>
          {toolbarAction}
        </div>

        <SidebarDocumentSection ctx={sectionContext} />
      </div>
      <div
        className="swan-sidebar-resizer"
        role="separator"
        aria-label="调整侧栏宽度"
        aria-orientation="vertical"
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={maxSidebarWidth}
        aria-valuenow={sidebarWidth}
        tabIndex={sidebarCollapsed ? -1 : 0}
        onDoubleClick={onResizeToDefault}
        onKeyDown={onResizeKeyDown}
        onPointerDown={onResizeStart}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeEnd}
        onPointerCancel={onResizeEnd}
        onLostPointerCapture={onSidebarWidthCommit}
      />
    </>
  );
}
