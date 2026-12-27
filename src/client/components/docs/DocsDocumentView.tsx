import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { AuthUser, DocumentRecord } from '@/shared/types';
import { useCollaboration } from '../../collaboration/useCollaboration';
import { useWorkspaceStore } from '../../workspace/store';
import { canCommentOnDocument, canEditDocument, type DocumentMode } from '../../workspace-utils';
import { useCollaborationOnlineCount } from './CollaborationPresence';
import { DocumentReader } from './DocumentReader';

const DocumentCommentLayer = lazy(
  () =>
    import(/* webpackChunkName: "document-comment-layer" */ '../../comments/DocumentCommentLayer'),
);
type DocsEditorRuntimeComponent = (typeof import('./DocsEditorRuntime'))['default'];
let docsEditorRuntimePromise: Promise<{ default: DocsEditorRuntimeComponent }> | null = null;
const loadDocsEditorRuntime = () =>
  (docsEditorRuntimePromise ??= import(
    /* webpackChunkName: "document-editor" */ './DocsEditorRuntime'
  ));
const EditorRuntime = lazy(loadDocsEditorRuntime);

type DocsDocumentViewProps = {
  activeDocument: DocumentRecord;
  autoFocusTitle: boolean;
  content: Record<string, unknown> | null;
  currentUser: AuthUser | null;
  documentMode: DocumentMode;
  documentPending: boolean;
  editorTitle: string;
  reloadingActiveDocument: boolean;
  onEditorReady: (editor: import('@tiptap/react').Editor | null, runtimeId: symbol) => void;
  onOpenAttachments: () => void;
  onSaveDocument: () => Promise<boolean>;
  onTitleChange: (value: string) => void;
  onUpdate: () => void;
};

export default function DocsDocumentView({
  activeDocument,
  autoFocusTitle,
  content,
  currentUser,
  documentMode,
  documentPending,
  editorTitle,
  reloadingActiveDocument,
  onEditorReady,
  onOpenAttachments,
  onSaveDocument,
  onTitleChange,
  onUpdate,
}: DocsDocumentViewProps) {
  const collaborationPresenceVersion = useWorkspaceStore(
    (state) => state.collaborationPresenceVersion,
  );
  const collaboration = useCollaboration(
    activeDocument.id,
    canEditDocument(activeDocument.accessRole),
    currentUser,
    collaborationPresenceVersion,
  );
  const onlineCount = useCollaborationOnlineCount(collaboration);
  const patch = useWorkspaceStore((state) => state.patch);
  const presentationPaged = useWorkspaceStore((state) => state.presentationPaged);
  const presentationFontScale = useWorkspaceStore((state) => state.presentationFontScale);
  const presentationPageIndex = useWorkspaceStore((state) => state.presentationPageIndex);
  const canvasRef = useRef<HTMLDivElement>(null);
  const restoreFrameRef = useRef(0);
  const scrollTopRef = useRef(0);
  const restoreTargetRef = useRef(0);
  const restoreScrollRef = useRef(false);
  const [editorReadyRevision, setEditorReadyRevision] = useState(0);
  const effectiveDocumentMode =
    documentMode === 'edit' && collaboration.status !== 'connecting' ? 'edit' : 'read';
  const handleEditorReady = useCallback(
    (editor: import('@tiptap/react').Editor | null, runtimeId: symbol) => {
      onEditorReady(editor, runtimeId);
      if (editor) {
        restoreScrollRef.current = true;
        setEditorReadyRevision((revision) => revision + 1);
      }
    },
    [onEditorReady],
  );
  const scheduleScrollRestore = useCallback(() => {
    if (restoreFrameRef.current) window.cancelAnimationFrame(restoreFrameRef.current);
    restoreFrameRef.current = window.requestAnimationFrame(() => {
      restoreFrameRef.current = window.requestAnimationFrame(() => {
        restoreFrameRef.current = 0;
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.scrollTop = restoreTargetRef.current;
        restoreScrollRef.current = false;
      });
    });
  }, []);

  useEffect(() => {
    patch({
      collaborationStatus: collaboration.status,
      collaborationStatusDocumentId: activeDocument.id,
    });
    return () => {
      const state = useWorkspaceStore.getState();
      if (state.collaborationStatusDocumentId === activeDocument.id) {
        state.patch({ collaborationStatus: null, collaborationStatusDocumentId: null });
      }
    };
  }, [activeDocument.id, collaboration.status, patch]);

  useEffect(() => {
    patch({ collaborationOnlineCount: onlineCount });
  }, [onlineCount, patch]);

  useLayoutEffect(() => {
    restoreTargetRef.current = scrollTopRef.current;
    restoreScrollRef.current = true;
  }, [effectiveDocumentMode]);

  useEffect(() => {
    if (!restoreScrollRef.current) return;
    scheduleScrollRestore();
  }, [editorReadyRevision, effectiveDocumentMode, scheduleScrollRestore]);

  useEffect(
    () => () => {
      if (restoreFrameRef.current) window.cancelAnimationFrame(restoreFrameRef.current);
    },
    [],
  );

  return (
    <>
      <div
        ref={canvasRef}
        className={
          documentPending || reloadingActiveDocument
            ? 'swan-editor-canvas is-document-switching'
            : 'swan-editor-canvas'
        }
        data-collaboration-state={collaboration.status}
        data-document-mode={effectiveDocumentMode}
        aria-busy={documentPending || reloadingActiveDocument || undefined}
        onScroll={(event) => {
          if (restoreScrollRef.current) return;
          scrollTopRef.current = event.currentTarget.scrollTop;
        }}
      >
        {effectiveDocumentMode === 'edit' ? (
          <Suspense
            fallback={
              <DocumentReader
                activeDocument={activeDocument}
                editorTitle={editorTitle}
                presentationPaged={presentationPaged}
                presentationFontScale={presentationFontScale}
                presentationPageIndex={presentationPageIndex}
              />
            }
          >
            <EditorRuntime
              activeDocument={activeDocument}
              autoFocusTitle={autoFocusTitle}
              collaboration={collaboration}
              content={content}
              documentMode="edit"
              editorTitle={editorTitle}
              onEditorReady={handleEditorReady}
              onOpenAttachments={onOpenAttachments}
              onSaveDocument={onSaveDocument}
              onTitleChange={onTitleChange}
              onUpdate={onUpdate}
            />
          </Suspense>
        ) : (
          <DocumentReader
            activeDocument={activeDocument}
            editorTitle={editorTitle}
            presentationPaged={presentationPaged}
            presentationFontScale={presentationFontScale}
            presentationPageIndex={presentationPageIndex}
          />
        )}
      </div>
      <Suspense fallback={null}>
        <DocumentCommentLayer
          documentId={activeDocument.id}
          contentHtml={activeDocument.contentHtml}
          canvasRef={canvasRef}
          effectiveDocumentMode={effectiveDocumentMode}
          editorReadyRevision={editorReadyRevision}
          presentationPaged={presentationPaged}
          canComment={canCommentOnDocument(activeDocument.accessRole)}
          viewerUsername={currentUser?.username ?? null}
        />
      </Suspense>
    </>
  );
}
