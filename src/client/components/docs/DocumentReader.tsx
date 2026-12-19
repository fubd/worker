import { type CSSProperties, useLayoutEffect, useMemo, useRef } from 'react';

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

interface PresentationSlide {
  title: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPlainNode(node: Record<string, unknown>, headingLevel = 0): string {
  if (typeof node.text === 'string') return escapeHtml(node.text);
  if (!Array.isArray(node.content)) return '';
  const inner = node.content
    .map((child) =>
      child && typeof child === 'object'
        ? renderPlainNode(child as Record<string, unknown>, headingLevel)
        : '',
    )
    .join('');
  if (!inner) return '';
  if (node.type === 'heading') {
    const level = Math.min(Math.max(headingLevel || 1, 1), 3);
    return `<h${level}>${inner}</h${level}>`;
  }
  if (node.type === 'bulletList') return `<ul>${inner}</ul>`;
  if (node.type === 'orderedList') return `<ol>${inner}</ol>`;
  if (node.type === 'listItem') return `<li>${inner}</li>`;
  if (node.type === 'blockquote') return `<blockquote>${inner}</blockquote>`;
  if (node.type === 'codeBlock') return `<pre><code>${inner}</code></pre>`;
  if (node.type === 'horizontalRule') return '<hr />';
  return `<p>${inner}</p>`;
}

function buildPresentationSlides(content: Record<string, unknown>): PresentationSlide[] {
  const nodes = Array.isArray(content.content) ? content.content : [];
  const slides: Array<{ title: string; nodes: string[]; length: number }> = [];
  let current: { title: string; nodes: string[]; length: number } | null = null;
  const ensureCurrent = () => {
    if (!current) {
      current = { title: '正文', nodes: [], length: 0 };
      slides.push(current);
    }
    return current;
  };
  for (const raw of nodes) {
    if (!raw || typeof raw !== 'object') continue;
    const node = raw as Record<string, unknown>;
    const text = nodeText(node).trim();
    if (!text && node.type !== 'horizontalRule') continue;
    if (node.type === 'heading') {
      const level = Number((node.attrs as Record<string, unknown> | undefined)?.level) || 2;
      current = {
        title: text,
        nodes: [
          `<h${Math.min(Math.max(level, 1), 3)}>${escapeHtml(text)}</h${Math.min(Math.max(level, 1), 3)}>`,
        ],
        length: text.length,
      };
      slides.push(current);
      continue;
    }
    const slide = ensureCurrent();
    const html = renderPlainNode(node);
    if (slide.nodes.length > 1 && slide.length + text.length > 520) {
      current = { title: slide.title, nodes: [html], length: text.length };
      slides.push(current);
      continue;
    }
    slide.nodes.push(html);
    slide.length += text.length;
  }
  if (slides.length === 0) return [{ title: '正文', html: '<p>这是一篇空白文档。</p>' }];
  return slides.map((slide) => ({ title: slide.title, html: slide.nodes.join('') }));
}

export function DocumentReader({
  activeDocument,
  editorTitle,
  presentationPaged = false,
  presentationFontScale = 1,
  presentationPageIndex = 0,
}: {
  activeDocument: DocumentRecord;
  editorTitle: string;
  presentationPaged?: boolean;
  presentationFontScale?: number;
  presentationPageIndex?: number;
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
  // 分页演示：把正文节点按标题或每约 520 字切成“页”，用真实阅读内容渲染当前页；
  // 字号缩放则通过 CSS 变量作用到正文、标题和阅读器。
  const presentationSlides = useMemo(
    () => buildPresentationSlides(activeDocument.content),
    [activeDocument.content],
  );
  const safePageIndex = Math.min(
    Math.max(presentationPageIndex, 0),
    Math.max(presentationSlides.length - 1, 0),
  );
  const currentSlide = presentationSlides[safePageIndex];
  const pageHtml = useMemo(
    () => (presentationPaged && currentSlide ? currentSlide.html : ''),
    [currentSlide, presentationPaged],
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
      <article
        className="swan-editor-page is-read-mode"
        style={{ '--swan-presentation-scale': presentationFontScale } as CSSProperties}
      >
        <DocumentTitleInput value={editorTitle} mode="read" autoFocus={false} onChange={() => {}} />
        <div className="swan-editor-submeta">
          <span>最近更新 {formatUpdatedAt(activeDocument.updatedAt)}</span>
          <i aria-hidden="true">·</i>
          <span>第 {activeDocument.version} 版</span>
          <i aria-hidden="true">·</i>
          <span>{characterCount} 字</span>
        </div>

        <div className="swan-reader-body">
          {presentationPaged ? (
            <div
              className="swan-prosemirror swan-reader-prosemirror"
              role="document"
              aria-label="文档正文"
              data-swan-reader-content="true"
              dangerouslySetInnerHTML={{ __html: pageHtml }}
            />
          ) : sanitizedHtml ? (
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
