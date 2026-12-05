import type { Editor } from '@tiptap/react';
import { isPublicId, type PublicId } from '@/shared/ids';
import type { DocumentRecord, DocumentSummary } from '@/shared/types';
import { ApiError } from '../api/client';
import type { FolderScope } from '../workspace-utils';

export function parsePublicId(value: string | null | undefined): PublicId | null {
  return isPublicId(value) ? value : null;
}

export function parseFolderScope(value: string | null): FolderScope {
  if (value === 'unfiled') return 'unfiled';
  return isPublicId(value) ? value : 'all';
}

export function toSummary(document: DocumentRecord): DocumentSummary {
  return {
    id: document.id,
    title: document.title,
    excerpt: document.contentText.trim().slice(0, 140),
    folderId: document.folderId,
    parentId: document.parentId,
    childCount: document.childCount,
    favorite: document.favorite,
    pinned: document.pinned,
    lastViewedAt: document.lastViewedAt,
    shareId: document.shareId,
    sharedAt: document.sharedAt,
    version: document.version,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    deletedAt: document.deletedAt,
    accessRole: document.accessRole,
    owner: document.owner,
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

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function formatDocumentDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '未知';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function displayTitle(editorTitle: string, fallback: string): string {
  return editorTitle.trim() || fallback;
}

export function safeExportFilename(title: string, extension: string): string {
  const filename = title
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .slice(0, 80);
  return `${filename || '无标题文档'}.${extension}`;
}

export function downloadFile(content: string, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.style.display = 'none';
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function standaloneHtml(title: string, body: string): string {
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

export async function editorMarkdown(editor: Editor, title: string): Promise<string> {
  const { default: TurndownService } = await import(
    /* webpackChunkName: "document-export" */ 'turndown'
  );
  const converter = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
  });
  const body = converter.turndown(editor.getHTML()).trim();
  const normalizedTitle = title.trim() || '无标题文档';
  return `# ${normalizedTitle}${body ? `\n\n${body}` : ''}\n`;
}

export async function copyMarkdown(editor: Editor, title: string): Promise<void> {
  const markdown = await editorMarkdown(editor, title);
  await navigator.clipboard.writeText(markdown);
}

export async function downloadMarkdown(editor: Editor, title: string): Promise<void> {
  const markdown = await editorMarkdown(editor, title);
  downloadFile(markdown, safeExportFilename(title, 'md'), 'text/markdown;charset=utf-8');
}

export function downloadHtml(editor: Editor, title: string): void {
  downloadFile(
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
  downloadFile(
    `${JSON.stringify(exported, null, 2)}\n`,
    safeExportFilename(title, 'json'),
    'application/json;charset=utf-8',
  );
}
