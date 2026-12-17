import { useState } from 'react';
import { ChevronRight } from 'lucide-react';

export interface DocumentOutlineHeading {
  level: number;
  text: string;
}

export function DocumentOutline({
  headings,
  onJump,
}: {
  headings: DocumentOutlineHeading[];
  onJump: (index: number) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  if (headings.length === 0) {
    return <aside className="swan-editor-margin is-right" aria-hidden="true" />;
  }

  return (
    <aside className="swan-editor-margin is-right swan-document-outline" aria-label="文档大纲">
      <div className="swan-document-outline-head">
        {!collapsed && <span>大纲</span>}
        <button
          type="button"
          aria-label={collapsed ? '展开文档大纲' : '收起文档大纲'}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          <ChevronRight
            className={collapsed ? 'swan-icon-tone-slate' : 'is-expanded swan-icon-tone-slate'}
            aria-hidden="true"
            size={14}
            strokeWidth={1.8}
          />
        </button>
      </div>
      {!collapsed && (
        <nav className="swan-document-outline-list">
          {headings.map((heading, index) => (
            <button
              type="button"
              className={`swan-document-outline-item is-h${heading.level}${
                index === activeIndex ? ' is-active' : ''
              }`}
              key={`${index}-${heading.text}`}
              title={heading.text}
              aria-current={index === activeIndex ? 'location' : undefined}
              onClick={() => {
                setActiveIndex(index);
                onJump(index);
              }}
            >
              {heading.text}
            </button>
          ))}
        </nav>
      )}
    </aside>
  );
}
