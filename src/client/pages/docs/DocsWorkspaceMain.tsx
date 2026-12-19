import type { ComponentProps } from 'react';

import type { AuthUser } from '@/shared/types';
import DocsDocumentView from '../../components/docs/DocsDocumentView';
import { DocumentLoading } from '../../components/LoadingSkeletons';
import { WorkspaceTopbar } from '../../components/WorkspaceTopbar';
import { selectDocumentMode } from '../../workspace/store';
import type { WorkspaceState } from '../../workspace/store/types';
import type { DocumentView } from '../../workspace-utils';
import { DocsWorkspaceEmpty } from './DocsWorkspaceEmpty';
import { DocsWorkspaceNotices } from './DocsWorkspaceNotices';

type WorkspaceTopbarProps = ComponentProps<typeof WorkspaceTopbar>;

interface DocsWorkspaceMainProps {
  documentWaiting: boolean;
  onRunDocumentAction: (key: string) => void;
  topbar: Omit<WorkspaceTopbarProps, 'onEnterPresentation' | 'onExitPresentation' | 'onRunAction'>;
  user: AuthUser;
  view: DocumentView;
  workspace: WorkspaceState;
}

export function DocsWorkspaceMain({
  documentWaiting,
  onRunDocumentAction,
  topbar,
  user,
  view,
  workspace,
}: DocsWorkspaceMainProps) {
  const activeDocument = workspace.activeDocument;
  const documentMode = selectDocumentMode(workspace);

  return (
    <main className="swan-workspace-main">
      <WorkspaceTopbar
        {...topbar}
        onRunAction={onRunDocumentAction}
        onEnterPresentation={() => {
          workspace.syncEditorContent();
          workspace.patch({
            presentationOpen: true,
            presentationPaged: false,
            presentationFontScale: 1,
            presentationPageIndex: 0,
          });
        }}
        onExitPresentation={() => workspace.patch({ presentationOpen: false })}
      />

      <DocsWorkspaceNotices
        loadError={workspace.loadError}
        saveState={workspace.saveState}
        onClearLoadError={() => workspace.patch({ loadError: null })}
        onReloadDocument={() => void workspace.reloadActiveDocument()}
      />

      {documentWaiting ? (
        <DocumentLoading />
      ) : !activeDocument ? (
        <DocsWorkspaceEmpty
          loadError={workspace.loadError}
          view={view}
          onCreateDocument={() => void workspace.createDocument()}
          onImportDocument={() => workspace.patch({ importOpen: true })}
          onUseTemplate={(input) => void workspace.importDocument(input)}
          onClearSearch={() => workspace.changeSearch('')}
          searchQuery={topbar.searchQuery}
        />
      ) : (
        <DocsDocumentView
          key={activeDocument.id}
          activeDocument={activeDocument}
          autoFocusTitle={workspace.createdDocumentId === activeDocument.id}
          content={workspace.pendingContent?.content ?? null}
          currentUser={user}
          documentMode={workspace.presentationOpen ? 'read' : documentMode}
          documentPending={topbar.documentPending}
          editorTitle={workspace.editorTitle}
          reloadingActiveDocument={topbar.reloadingActiveDocument}
          onEditorReady={workspace.setEditor}
          onOpenAttachments={() => workspace.patch({ attachmentsOpen: true })}
          onTitleChange={workspace.changeTitle}
          onUpdate={workspace.markDirty}
        />
      )}
    </main>
  );
}
