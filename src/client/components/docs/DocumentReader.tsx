import { useLayoutEffect, useMemo, useRef } from 'react';

import type { DocumentRecord } from '@/shared/types';
import { sanitizeDocumentHtml } from '../../document-html';
import { markPerformance } from '../../performance';
import { documentWordCount, formatUpdatedAt } from '../../workspace-utils';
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
  editorTitle,
}: {
  activeDocument: DocumentRecord;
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
      <article className="swan-editor-page is-read-mode">
        <DocumentTitleInput value={editorTitle} mode="read" autoFocus={false} onChange={() => {}} />
        <div className="swan-editor-submeta">
          <span>最近更新 {formatUpdatedAt(activeDocument.updatedAt)}</span>
          <i aria-hidden="true">·</i>
          <span>第 {activeDocument.version} 版</span>
          <i aria-hidden="true">·</i>
          <span>{characterCount} 字</span>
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
      </article>

      <DocumentOutline headings={headings} onJump={jumpToHeading} />
    </div>
  );
}
