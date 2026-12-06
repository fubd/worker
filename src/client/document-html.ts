import DOMPurify from 'dompurify';

const DOCUMENT_HTML_CONFIG = {
  USE_PROFILES: { html: true },
} as const;

export function sanitizeDocumentHtml(html: string): string {
  if (!html || typeof window === 'undefined') return '';
  return DOMPurify.sanitize(html, DOCUMENT_HTML_CONFIG);
}
