import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from 'react';
import { Search, X } from 'lucide-react';

import { MIN_SIDEBAR_WIDTH } from '../../sidebar-layout';
import { SidebarDocumentSection, type SidebarSectionContext } from './SidebarDocumentSection';

interface WorkspaceSidebarPanelProps {
  maxSidebarWidth: number;
  onResizeEnd: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizeKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onResizeMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizeStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizeToDefault: () => void;
  onSearchChange: (value: string) => void;
  onSidebarWidthCommit: () => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchValue: string;
  sectionContext: SidebarSectionContext;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
}

export function WorkspaceSidebarPanel({
  maxSidebarWidth,
  onResizeEnd,
  onResizeKeyDown,
  onResizeMove,
  onResizeStart,
  onResizeToDefault,
  onSearchChange,
  onSidebarWidthCommit,
  searchInputRef,
  searchValue,
  sectionContext,
  sidebarCollapsed,
  sidebarWidth,
}: WorkspaceSidebarPanelProps) {
  const hasSearch = searchValue.trim().length > 0;

  return (
    <>
      <div
        id="swan-documents-panel"
        className="swan-documents-panel"
        aria-hidden={sidebarCollapsed}
      >
        <div className="swan-sidebar-search">
          <Search aria-hidden="true" size={15} strokeWidth={1.8} />
          <input
            ref={searchInputRef}
            type="search"
            value={searchValue}
            aria-label="搜索文档"
            placeholder="搜索标题和正文"
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                onSearchChange('');
                event.currentTarget.blur();
              }
            }}
          />
          {hasSearch ? (
            <button type="button" aria-label="清除搜索" onClick={() => onSearchChange('')}>
              <X className="swan-icon-tone-slate" aria-hidden="true" size={13} strokeWidth={1.8} />
            </button>
          ) : (
            <kbd>⌘K</kbd>
          )}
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
