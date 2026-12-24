import { lazy, Suspense } from 'react';

import type { PublicId } from '@/shared/ids';
import type { DocumentRecord } from '@/shared/types';
import { canEditDocument, canManageDocumentMembers } from '../../workspace-utils';
import type { WorkspaceState } from '../../workspace/store/types';

const DocumentInfoModal = lazy(() =>
  import(/* webpackChunkName: "document-info" */ '../../components/DocumentInfoModal').then(
    (module) => ({ default: module.DocumentInfoModal }),
  ),
);
const ImportDocumentModal = lazy(
  () => import(/* webpackChunkName: "document-import" */ '../../components/ImportDocumentModal'),
);
const DocumentAttachmentsModal = lazy(
  () =>
    import(
      /* webpackChunkName: "document-attachments" */ '../../components/DocumentAttachmentsModal'
    ),
);
const DocumentHistoryModal = lazy(() =>
  import(/* webpackChunkName: "document-history" */ '../../components/DocumentHistoryModal').then(
    (module) => ({
      default: module.DocumentHistoryModal,
    }),
  ),
);
const DocumentMembersModal = lazy(
  () => import(/* webpackChunkName: "document-members" */ '../../components/DocumentMembersModal'),
);
const CollaborationDiagnosticsModal = lazy(() =>
  import(
    /* webpackChunkName: "collaboration-diagnostics" */ '../../components/CollaborationDiagnosticsModal'
  ).then((module) => ({
    default: module.CollaborationDiagnosticsModal,
  })),
);
const CommandPalette = lazy(() =>
  import(/* webpackChunkName: "command-palette" */ '../../components/CommandPalette').then(
    (module) => ({
      default: module.CommandPalette,
    }),
  ),
);

interface DocsWorkspaceModalsProps {
  activeDocument: DocumentRecord | null;
  activeId: PublicId | null;
  collaborationDiagnosticsOpen: boolean;
  onCloseCollaborationDiagnostics: () => void;
  workspace: WorkspaceState;
}

export function DocsWorkspaceModals({
  activeDocument,
  activeId,
  collaborationDiagnosticsOpen,
  onCloseCollaborationDiagnostics,
  workspace,
}: DocsWorkspaceModalsProps) {
  return (
    <>
      {activeDocument && workspace.documentInfoOpen && (
        <Suspense fallback={null}>
          <DocumentInfoModal activeDocument={activeDocument} editor={workspace.editor} />
        </Suspense>
      )}

      {activeDocument && workspace.historyOpen && (
        <Suspense fallback={null}>
          <DocumentHistoryModal
            documentId={activeDocument.id}
            currentVersion={activeDocument.version}
            canCreateCheckpoint={canEditDocument(activeDocument.accessRole)}
            canRestore={canManageDocumentMembers(activeDocument.accessRole)}
            open={workspace.historyOpen}
            onClose={() => workspace.patch({ historyOpen: false })}
            onCreateCheckpoint={workspace.createCheckpoint}
            onRestore={workspace.restoreVersion}
          />
        </Suspense>
      )}

      {activeDocument && workspace.membersOpen && (
        <Suspense fallback={null}>
          <DocumentMembersModal
            target={{
              kind: 'document',
              id: activeDocument.id,
              name: activeDocument.title,
            }}
            open={workspace.membersOpen}
            onClose={() => workspace.patch({ membersOpen: false })}
            shareDocument={{
              id: activeDocument.id,
              shareId: activeDocument.shareId,
            }}
            onDocumentMembersChanged={() => workspace.bumpCollaborationPresenceVersion()}
            onShareChanged={(updated) => {
              if (activeDocument.id === updated.id) {
                workspace.patch({
                  activeDocument: { ...activeDocument, shareId: updated.shareId },
                });
              }
            }}
          />
        </Suspense>
      )}

      {activeDocument && collaborationDiagnosticsOpen && (
        <Suspense fallback={null}>
          <CollaborationDiagnosticsModal
            documentId={activeDocument.id}
            open={collaborationDiagnosticsOpen}
            onClose={onCloseCollaborationDiagnostics}
          />
        </Suspense>
      )}

      {workspace.commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={workspace.commandPaletteOpen}
            onClose={() => workspace.patch({ commandPaletteOpen: false })}
            onCreateDocument={() => void workspace.createFromCommandPalette()}
            onNavigate={(path) => void workspace.navigateFromCommandPalette(path)}
            onOpenDocument={(id) => {
              workspace.patch({ commandPaletteOpen: false });
              void workspace.selectDocument(id);
            }}
          />
        </Suspense>
      )}

      {workspace.importOpen && (
        <Suspense fallback={null}>
          <ImportDocumentModal
            open={workspace.importOpen}
            onClose={() => workspace.patch({ importOpen: false, importParentId: null })}
            onImport={workspace.importDocument}
          />
        </Suspense>
      )}

      {workspace.attachmentsOpen && (
        <Suspense fallback={null}>
          <DocumentAttachmentsModal
            documentId={activeId!}
            canManage={canEditDocument(activeDocument?.accessRole)}
            onClose={() => workspace.patch({ attachmentsOpen: false })}
          />
        </Suspense>
      )}
    </>
  );
}
