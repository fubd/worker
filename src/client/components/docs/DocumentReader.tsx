import { useLayoutEffect, useMemo, useRef } from 'react';
import { Folder } from 'lucide-react';

import type { DocumentRecord } from '@/shared/types';
import type { CollaborationSession } from '../../collaboration/session';
import { sanitizeDocumentHtml } from '../../document-html';
import { markPerformance } from '../../performance';
import { documentWordCount, formatUpdatedAt } from '../../workspace-utils';
import { OverflowText } from '../OverflowText';
import { CollaborationPresence } from './CollaborationPresence';
import { DocumentTitleInput } from './DocsEditor';
import { DocumentOutline, type DocumentOutlineHeading } from './DocumentOutline';

function nodeText(node: Record<string, unknown>): string {
  if (typeof node.text === 'string') return node.text;
  if (!Array.isArray(node.content)) return '';
  return node.content
    .map((child) =>
      child && typeof child === 'object' ? nodeText(child as Record<string, unknown>) : '',
    )
    .join('');
}

function extractDocumentOutline(content: Record<string, unknown>): DocumentOutlineHeading[] {
  const headings: DocumentOutlineHeading[] = [];
  const visit = (node: Record<string, unknown>) => {
    if (node.type === 'heading' && node.attrs && typeof node.attrs === 'object') {
      const level = Number((node.attrs as Record<string, unknown>).level);
      const text = nodeText(node).trim();
      if (level >= 1 && level <= 3 && text) headings.push({ level, text });
    }
    if (!Array.isArray(node.content)) return;
    for (const child of node.content) {
      if (child && typeof child === 'object') visit(child as Record<string, unknown>);
    }
  };
  visit(content);
  return headings;
}

export function DocumentReader({
  activeDocument,
  activeFolderName,
  collaboration,
  editorTitle,
}: {
  activeDocument: DocumentRecord;
  activeFolderName: string;
  collaboration: CollaborationSession;
  editorTitle: string;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const sanitizedHtml = useMemo(
    () => sanitizeDocumentHtml(activeDocument.contentHtml),
    [activeDocument.contentHtml],
  );
  const headings = useMemo(
    () => extractDocumentOutline(activeDocument.content),
    [activeDocument.content],
  );
  const characterCount = useMemo(
    () => documentWordCount(activeDocument.contentText),
    [activeDocument.contentText],
  );

  useLayoutEffect(() => {
    markPerformance('document.reader-ready', activeDocument.id);
  }, [activeDocument.id]);

  const jumpToHeading = (index: number) => {
    const heading = contentRef.current?.querySelectorAll('h1, h2, h3')[index];
    if (!(heading instanceof HTMLElement)) return;
    heading.scrollIntoView({ behavior: 'auto', block: 'center' });
  };

  return (
    <div className="swan-editor-stage">
      <aside className="swan-editor-margin">
        <span>DOCUMENT</span>
        <span>{formatUpdatedAt(activeDocument.updatedAt)}</span>
        <span>第 {activeDocument.version} 版</span>
        <span>{characterCount} 字</span>
      </aside>

      <article className="swan-editor-page is-read-mode">
        <span className="swan-editor-kicker">私人笔记 · 写作</span>
        <DocumentTitleInput value={editorTitle} mode="read" autoFocus={false} onChange={() => {}} />
        <div className="swan-editor-submeta">
          <span>最近更新</span>
          <span>{formatUpdatedAt(activeDocument.updatedAt)}</span>
          <span className="swan-doc-folder">
            <Folder aria-hidden="true" size={13} strokeWidth={1.8} />
            <span className="swan-doc-folder-value">
              <OverflowText text={activeFolderName} className="swan-doc-folder-label" />
            </span>
          </span>
          <CollaborationPresence collaboration={collaboration} />
        </div>

        <div className="swan-reader-body">
          {sanitizedHtml ? (
            <div
              ref={contentRef}
              className="swan-prosemirror swan-reader-prosemirror"
              role="document"
              aria-label="文档正文"
              data-swan-reader-content="true"
              dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
            />
          ) : (
            <p className="swan-reader-empty">这是一篇空白文档。进入编辑后开始写作。</p>
          )}
        </div>
        <div className="swan-editor-meta">
          <span>{characterCount} 字</span>
          <span>第 {activeDocument.version} 版</span>
        </div>
      </article>

      <DocumentOutline headings={headings} onJump={jumpToHeading} />
    </div>
  );
}
