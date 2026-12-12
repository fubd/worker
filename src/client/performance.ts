export type PerformanceStage =
  | 'workspace.document-prefetch.start'
  | 'workspace.document-prefetch.end'
  | 'workspace.document-select.start'
  | 'workspace.document-api.end'
  | 'collaboration.prepare.start'
  | 'collaboration.ticket.end'
  | 'collaboration.connected'
  | 'collaboration.synced'
  | 'document.reader-ready'
  | 'editor.collaborative-ready';

export function markPerformance(stage: PerformanceStage, documentId?: string): void {
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') return;
  try {
    performance.mark(`swan:${stage}`, {
      detail: documentId ? { documentId } : undefined,
    });
  } catch {
    // Performance marks are diagnostic only and must never affect the editor.
  }
}
