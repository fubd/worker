/**
 * 文档记录、UI 摘要、路由地址和导出之间的轻量转换。
 * 数据请求和持久化分别属于 api/client 与 workspace/store。
 */
import type { Editor } from '@tiptap/react';
import type { PublicId } from '@/shared/ids';
import type { DocumentRecord, DocumentSummary } from '@/shared/types';
import { downloadBlob } from '../download';

export function toSummary(document: DocumentRecord): DocumentSummary {
  return {
    id: document.id,
    title: document.title,
    excerpt: document.contentText.trim().slice(0, 140),
    parentId: document.parentId,
    childCount: document.childCount,
    favorite: document.favorite,
    pinned: document.pinned,
    sortOrder: document.sortOrder,
    lastViewedAt: document.lastViewedAt,
    shareId: document.shareId,
    version: document.version,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    deletedAt: document.deletedAt,
    accessRole: document.accessRole,
    owner: document.owner,
    ...(document.ancestorTitles?.length ? { ancestorTitles: document.ancestorTitles } : {}),
  };
}

export function docsRoute(id: PublicId | null, search: URLSearchParams) {
  const query = search.toString();
  return {
    pathname: id ? `/docs/${id}` : '/docs',
    search: query ? `?${query}` : '',
  };
}

export function documentWebUrl(id: PublicId): string {
  return new URL(`/docs/${id}`, window.location.origin).toString();
}

export function isDocumentInSubtree(
  documents: readonly DocumentSummary[] | ReadonlyMap<PublicId, DocumentSummary>,
  rootId: PublicId,
  candidateId: PublicId,
): boolean {
  const byId: ReadonlyMap<PublicId, DocumentSummary> =
    documents instanceof Map
      ? documents
      : new Map(
          (documents as readonly DocumentSummary[]).map((document) => [document.id, document]),
        );
  const visited = new Set<PublicId>();
  let current = byId.get(candidateId);

  while (current?.parentId && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.parentId === rootId) return true;
    current = byId.get(current.parentId);
  }
  return false;
}

export function displayTitle(editorTitle: string, fallback: string): string {
  return editorTitle.trim() || fallback;
}

function safeExportFilename(title: string, extension: string): string {
  const filename = title
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .slice(0, 80);
  return `${filename || '无标题文档'}.${extension}`;
}

function standaloneHtml(title: string, body: string): string {
  const escapedTitle = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapedTitle}</title>
  <style>
    body { max-width: 760px; margin: 56px auto; padding: 0 24px; color: #172332; font: 16px/1.8 ui-sans-serif, system-ui, sans-serif; }
    h1, h2, h3 { line-height: 1.3; }
    pre { overflow: auto; padding: 16px; border-radius: 10px; background: #f4f6f8; }
    blockquote { margin-left: 0; padding-left: 18px; border-left: 3px solid #d9e1ea; color: #5f6b78; }
    img { max-width: 100%; }
  </style>
</head>
<body>
  <h1>${escapedTitle}</h1>
  ${body}
</body>
</html>
`;
}

async function markdownFromHtml(html: string, title: string): Promise<string> {
  const { default: TurndownService } = await import(
    /* webpackChunkName: "document-export" */ 'turndown'
  );
  const converter = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
  });
  const body = converter.turndown(html).trim();
  const normalizedTitle = title.trim() || '无标题文档';
  return `# ${normalizedTitle}${body ? `\n\n${body}` : ''}\n`;
}

async function editorMarkdown(editor: Editor, title: string): Promise<string> {
  return markdownFromHtml(editor.getHTML(), title);
}

export async function copyMarkdown(editor: Editor, title: string): Promise<void> {
  const markdown = await editorMarkdown(editor, title);
  try {
    await navigator.clipboard.writeText(markdown);
  } catch {
    throw new Error('clipboard_unavailable');
  }
}

export async function downloadMarkdown(editor: Editor, title: string): Promise<void> {
  const markdown = await editorMarkdown(editor, title);
  downloadBlob(markdown, safeExportFilename(title, 'md'), 'text/markdown;charset=utf-8');
}

export function downloadHtml(editor: Editor, title: string): void {
  downloadBlob(
    standaloneHtml(title, editor.getHTML()),
    safeExportFilename(title, 'html'),
    'text/html;charset=utf-8',
  );
}

export function downloadJson(editor: Editor, title: string): void {
  const exported = {
    format: 'yuyan-document',
    version: 1,
    document: {
      title,
      content: editor.getJSON(),
      contentHtml: editor.getHTML(),
      contentText: editor.getText(),
    },
  };
  downloadBlob(
    `${JSON.stringify(exported, null, 2)}\n`,
    safeExportFilename(title, 'json'),
    'application/json;charset=utf-8',
  );
}

/** 侧栏对任意文档导出时使用服务端记录，不依赖该文档是否正在编辑器中打开。 */
export async function downloadDocumentMarkdown(document: DocumentRecord): Promise<void> {
  const title = displayTitle(document.title, '无标题文档');
  downloadBlob(
    await markdownFromHtml(document.contentHtml, title),
    safeExportFilename(title, 'md'),
    'text/markdown;charset=utf-8',
  );
}

export function downloadDocumentHtml(document: DocumentRecord): void {
  const title = displayTitle(document.title, '无标题文档');
  downloadBlob(
    standaloneHtml(title, document.contentHtml),
    safeExportFilename(title, 'html'),
    'text/html;charset=utf-8',
  );
}

export function downloadDocumentJson(document: DocumentRecord): void {
  const title = displayTitle(document.title, '无标题文档');
  const exported = {
    format: 'yuyan-document',
    version: 1,
    document: {
      title,
      content: document.content,
      contentHtml: document.contentHtml,
      contentText: document.contentText,
    },
  };
  downloadBlob(
    `${JSON.stringify(exported, null, 2)}\n`,
    safeExportFilename(title, 'json'),
    'application/json;charset=utf-8',
  );
}

/**
 * 手动排序比较器，与 Worker 的 manual 排序完全一致：
 * pinned DESC, favorite DESC, sort_order ASC, updatedAt DESC, id DESC。
 * 列表、子节点与收藏视图的本地乐观更新都应使用它，避免先显示在错误位置、刷新后才跳走。
 */
export function compareManualDocuments(left: DocumentSummary, right: DocumentSummary): number {
  if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
  if (left.favorite !== right.favorite) return left.favorite ? -1 : 1;
  const leftOrder = left.sortOrder ?? Number.POSITIVE_INFINITY;
  const rightOrder = right.sortOrder ?? Number.POSITIVE_INFINITY;
  if (leftOrder !== rightOrder) return leftOrder - rightOrder;
  if (left.updatedAt !== right.updatedAt) return left.updatedAt < right.updatedAt ? 1 : -1;
  return left.id === right.id ? 0 : left.id < right.id ? 1 : -1;
}

/** 插入一篇新文档到 manual 顺序中的正确位置（不会越过置顶/收藏分组）。 */
export function insertDocumentInManualOrder(
  items: DocumentSummary[],
  summary: DocumentSummary,
): DocumentSummary[] {
  return [...items.filter((item) => item.id !== summary.id), summary].sort(compareManualDocuments);
}
