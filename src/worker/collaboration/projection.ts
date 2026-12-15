import type { JSONContent } from '@tiptap/core';
import { yDocToProsemirrorJSON } from 'y-prosemirror';
import type * as Y from 'yjs';

export interface ProjectedCollaborationContent {
  content: Record<string, unknown>;
  contentJson: string;
  contentHtml: string;
  contentText: string;
  contentHash: string;
}

const MARK_TAGS: Record<string, string> = {
  bold: 'strong',
  italic: 'em',
  strike: 's',
  code: 'code',
  underline: 'u',
};

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderText(node: JSONContent): string {
  let html = escapeHtml(typeof node.text === 'string' ? node.text : '');
  for (const mark of node.marks ?? []) {
    if (mark.type === 'link') {
      const href = typeof mark.attrs?.href === 'string' ? safeLinkHref(mark.attrs.href) : null;
      if (href) {
        html = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">${html}</a>`;
      }
      continue;
    }
    const tag = MARK_TAGS[mark.type];
    if (tag) html = `<${tag}>${html}</${tag}>`;
  }
  return html;
}

function safeLinkHref(value: string): string | null {
  const href = value.trim();
  if (!href) return null;
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  try {
    const protocol = new URL(href).protocol;
    return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:' ? href : null;
  } catch {
    return null;
  }
}

function renderChildren(node: JSONContent): string {
  return (node.content ?? []).map(renderNode).join('');
}

function renderNode(node: JSONContent): string {
  if (node.type === 'text') return renderText(node);
  if (node.type === 'hardBreak') return '<br>';
  if (node.type === 'horizontalRule') return '<hr>';

  const children = renderChildren(node);
  switch (node.type) {
    case 'doc':
      return children;
    case 'paragraph':
      return `<p>${children || '<br>'}</p>`;
    case 'heading': {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 1, 1), 6);
      return `<h${level}>${children}</h${level}>`;
    }
    case 'blockquote':
      return `<blockquote>${children}</blockquote>`;
    case 'bulletList':
      return `<ul>${children}</ul>`;
    case 'orderedList': {
      const start = Number(node.attrs?.start);
      const startAttribute = Number.isSafeInteger(start) && start !== 1 ? ` start="${start}"` : '';
      return `<ol${startAttribute}>${children}</ol>`;
    }
    case 'listItem':
      return `<li>${children}</li>`;
    case 'codeBlock': {
      const language = typeof node.attrs?.language === 'string' ? node.attrs.language.trim() : '';
      const className = language ? ` class="language-${escapeHtml(language)}"` : '';
      return `<pre><code${className}>${children}</code></pre>`;
    }
    default:
      return children;
  }
}

function collectText(node: JSONContent, output: string[]): void {
  if (node.type === 'text' && typeof node.text === 'string') {
    output.push(node.text);
  }
  if (node.type === 'hardBreak' || node.type === 'paragraph' || node.type === 'heading') {
    output.push('\n');
  }
  for (const child of node.content ?? []) collectText(child, output);
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock') {
    output.push('\n');
  }
}

function normalizeText(value: string): string {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function projectCollaborationDocument(
  document: Y.Doc,
): Promise<ProjectedCollaborationContent> {
  const content = yDocToProsemirrorJSON(document, 'default') as JSONContent;
  const contentJson = JSON.stringify(content);
  const textParts: string[] = [];
  collectText(content, textParts);
  return {
    content: content as Record<string, unknown>,
    contentJson,
    contentHtml: renderNode(content),
    contentText: normalizeText(textParts.join('')),
    contentHash: await sha256(contentJson),
  };
}
