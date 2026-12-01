import type { App } from 'antd';
import type { Editor, JSONContent } from '@tiptap/react';
import type { NavigateFunction } from 'react-router';

import type { DocsRouteData } from '../../docs-loader';
import type { DocumentView, FolderScope, SaveState } from '../../workspace-utils';
import type { PublicId } from '@/shared/ids';
import type {
  DocumentImportInput,
  DocumentRecord,
  DocumentSummary,
  FolderSummary,
} from '@/shared/types';

export type PendingContent = { docId: PublicId; content: JSONContent };
type FolderDialogState = { folder: FolderSummary } | null;
export type Feedback = ReturnType<typeof App.useApp>;
type ActiveDocumentLoader = {
  listIdentity: string;
  requestId: number;
  controller: AbortController;
  promise: Promise<DocumentRecord | null>;
};

export interface WorkspaceRoute {
  view: DocumentView;
  folderScope: FolderScope;
  searchQuery: string;
  searchParams: URLSearchParams;
  loaderData: DocsRouteData | undefined;
  navigate: NavigateFunction;
}

export interface WorkspaceRuntime {
  route: WorkspaceRoute;
  userId: number | null;
  feedback: Feedback | null;
  markUnauthenticated: () => void;
  editorRuntimeId: symbol | null;
  loader: ActiveDocumentLoader | null;
  saveTimer: ReturnType<typeof setTimeout> | null;
  savePromise: Promise<boolean> | null;
  saveDocumentId: PublicId | null;
  searchTimer: ReturnType<typeof setTimeout> | null;
  childrenActivity: Map<PublicId, number>;
}

export interface WorkspaceData {
  // 当前文档会话：以下字段都属于 activeDocument.id 这一篇
  activeId: PublicId | null;
  activeDocument: DocumentRecord | null;
  editorTitle: string;
  revision: number;
  savedRevision: number;
  saveQueued: boolean;
  saveState: SaveState;
  hydratedDocument: { id: PublicId; data: DocumentRecord } | null;
  pendingContent: PendingContent | null;
  documentModes: Partial<Record<PublicId, 'edit'>>;
  createdDocumentId: PublicId | null;
  requestId: number;
  selectingDocument: boolean;
  loadingDocumentId: PublicId | null;
  editor: Editor | null;
  editorLoading: boolean;

  documents: DocumentSummary[];
  documentChildren: Record<PublicId, DocumentSummary[]>;
  folders: FolderSummary[];
  nextCursor: string | null;
  listLoading: boolean;
  loadingMore: boolean;
  listRevision: number;
  loadError: string | null;

  selectionMode: boolean;
  selectedDocumentIds: Set<PublicId>;

  expandedDocumentIds: Set<PublicId>;
  sidebarOpen: boolean;
  searchDraft: string;
  documentInfoOpen: boolean;
  historyOpen: boolean;
  commandPaletteOpen: boolean;
  importOpen: boolean;
  attachmentsOpen: boolean;
  folderDialog: FolderDialogState;
  folderName: string;
  creatingFolder: boolean;
  creatingFolderParentId: PublicId | null;

  creating: boolean;
  batchBusy: boolean;
  moving: boolean;
  deletingDocumentId: PublicId | null;
  purgingId: PublicId | null;
  restoringId: PublicId | null;
  folderSaving: boolean;
  folderDeleting: boolean;
}

export interface WorkspaceState extends WorkspaceData {
  patch: (partial: Partial<WorkspaceData>) => void;
  setEditor: (editor: Editor | null, runtimeId: symbol) => void;
  applyLoaderData: (data: DocsRouteData) => void;
  leaveActiveDocument: (clearModes: boolean) => void;
  applyDocument: (document: DocumentRecord, requestId?: number) => void;
  loadActiveDocument: (id: PublicId) => Promise<DocumentRecord | null>;
  selectDocument: (id: PublicId) => Promise<void>;
  markDirty: () => void;
  saveDocument: () => Promise<boolean>;
  savePendingChanges: () => Promise<boolean>;
  reloadActiveDocument: () => Promise<void>;
  createDocument: (
    parent?: Pick<DocumentSummary, 'id' | 'folderId'> | null,
    targetFolderId?: PublicId | null,
  ) => Promise<void>;
  importDocument: (input: DocumentImportInput) => Promise<void>;
  duplicateDocument: () => Promise<void>;
  deleteDocument: (document: Pick<DocumentSummary, 'id'>) => Promise<void>;
  restoreDocument: (document: DocumentSummary) => Promise<void>;
  permanentlyDeleteDocument: (document: DocumentSummary) => Promise<void>;
  loadMoreDocuments: () => Promise<void>;
  loadDocumentChildren: (documentId: PublicId) => Promise<DocumentSummary[]>;
  toggleDocumentExpanded: (documentId: PublicId) => Promise<void>;
  toggleDocumentSelection: (id: PublicId) => void;
  toggleSelectAllDocuments: (selected: boolean) => void;
  toggleSelectionMode: () => void;
  clearDocumentSelection: () => void;
  batchMoveDocuments: (ids: PublicId[], folderId: PublicId | null) => Promise<void>;
  batchFavoriteDocuments: (ids: PublicId[], favorite: boolean) => Promise<void>;
  batchExportDocuments: (ids: PublicId[]) => Promise<void>;
  restoreBatchDocuments: (ids: PublicId[]) => Promise<void>;
  batchDeleteDocuments: (ids: PublicId[]) => Promise<number | null>;
  createCheckpoint: () => Promise<void>;
  restoreVersion: (version: number) => Promise<void>;
  createShareLink: () => Promise<void>;
  copyShareLink: (shareId: PublicId) => Promise<void>;
  revokeShareLink: () => void;
  selectFolder: (scope: FolderScope) => Promise<void>;
  navigateFromCommandPalette: (path: string) => Promise<void>;
  createFromCommandPalette: () => Promise<void>;
  openCreateFolder: (parentId?: PublicId | null) => void;
  cancelCreateFolder: () => void;
  openEditFolder: (folder: FolderSummary) => void;
  requestDeleteFolder: (folder: FolderSummary) => void;
  createFolder: () => Promise<void>;
  renameFolder: () => Promise<void>;
  deleteFolder: (folder: FolderSummary) => Promise<void>;
  moveFolder: (folder: FolderSummary, parentId: PublicId | null) => Promise<void>;
  moveDocument: (
    document: Pick<DocumentSummary, 'id' | 'folderId'>,
    folderId: PublicId | null,
    parentId?: PublicId | null,
  ) => Promise<void>;
  toggleFavorite: (document: Pick<DocumentSummary, 'id' | 'favorite'>) => Promise<void>;
  togglePinned: (document: Pick<DocumentSummary, 'id' | 'pinned'>) => Promise<void>;
  changeTitle: (value: string) => void;
  enterEditMode: () => void;
  finishEditing: () => Promise<void>;
  changeSearch: (value: string) => void;
  refreshWorkspace: () => Promise<void>;
}

export type StoreSet = (
  partial: Partial<WorkspaceState> | ((state: WorkspaceState) => Partial<WorkspaceState>),
) => void;
export type StoreGet = () => WorkspaceState;

export interface StoreHelpers {
  feedback: () => Feedback;
  listIdentity: () => string;
  hasUnsavedChanges: (state: WorkspaceData) => boolean;
  clearSaveTimer: () => void;
  omitMode: (modes: WorkspaceData['documentModes'], id: PublicId) => WorkspaceData['documentModes'];
  searchParamsWithoutList: () => URLSearchParams;
  scheduleSave: () => void;
  patchDocumentSummaries: (updated: DocumentRecord) => void;
  refreshWorkspace: () => Promise<void>;
  presentCreatedDocument: (
    document: DocumentRecord,
    autoFocusTitle: boolean,
    search?: URLSearchParams,
  ) => void;
  loadDocumentChildren: (documentId: PublicId) => Promise<DocumentSummary[]>;
  prepareBatchOperation: (ids: PublicId[]) => Promise<boolean>;
  applyBatchDocumentResult: (items: DocumentSummary[], removedIds?: ReadonlySet<PublicId>) => void;
  savePendingForCommandPalette: () => Promise<boolean>;
  updateActiveDocument: (updated: DocumentRecord) => void;
}

export interface StoreContext {
  set: StoreSet;
  get: StoreGet;
  runtime: WorkspaceRuntime;
  helpers: StoreHelpers;
}
