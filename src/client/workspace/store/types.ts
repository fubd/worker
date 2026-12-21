import type { App } from 'antd';
import type { Editor, JSONContent } from '@tiptap/react';
import type { NavigateFunction } from 'react-router';

import type { DocsRouteData } from '../../docs-loader';
import type { DocumentView, FolderScope, SaveState } from '../../workspace-utils';
import type { PublicId } from '@/shared/ids';
import type {
  AuthUser,
  DocumentImportInput,
  DocumentRecord,
  DocumentSummary,
  FolderSummary,
} from '@/shared/types';

export type PendingContent = { docId: PublicId; content: JSONContent };
type FolderDialogState = { folder: FolderSummary } | null;
export type Feedback = ReturnType<typeof App.useApp>;
type ActiveDocumentLoader = {
  documentId: PublicId;
  listIdentity: string;
  requestId: number;
  controller: AbortController;
  promise: Promise<DocumentRecord | null>;
};
type PrefetchedDocument = {
  id: PublicId;
  listIdentity: string;
  controller: AbortController;
  promise: Promise<DocumentRecord>;
  expiresAt: number;
};

interface WorkspaceRoute {
  view: DocumentView;
  folderScope: FolderScope;
  searchQuery: string;
  searchParams: URLSearchParams;
  navigate: NavigateFunction;
}

export interface WorkspaceRuntime {
  route: WorkspaceRoute;
  currentUser: AuthUser | null;
  feedback: Feedback | null;
  markUnauthenticated: () => void;
  editorRuntimeId: symbol | null;
  loader: ActiveDocumentLoader | null;
  prefetchedDocument: PrefetchedDocument | null;
  prefetchTimer: ReturnType<typeof setTimeout> | null;
  saveTimer: ReturnType<typeof setTimeout> | null;
  savePromise: Promise<boolean> | null;
  saveDocumentId: PublicId | null;
  searchTimer: ReturnType<typeof setTimeout> | null;
  childrenActivity: Map<PublicId, number>;
  workspaceRefreshRequestId: number;
  workspaceRefreshGeneration: number;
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
  collaborationStatus: 'connecting' | 'active' | 'fallback' | 'disabled' | null;
  collaborationStatusDocumentId: PublicId | null;
  collaborationOnlineCount: number;
  /** 仅用于触发 useCollaboration 重新查询 presence（如新增协作者后） */
  collaborationPresenceVersion: number;

  documents: DocumentSummary[];
  documentChildren: Record<PublicId, DocumentSummary[]>;
  folders: FolderSummary[];
  nextCursor: string | null;
  listLoading: boolean;
  loadingMore: boolean;
  loadError: string | null;

  expandedDocumentIds: Set<PublicId>;
  sidebarOpen: boolean;
  searchDraft: string;
  documentInfoOpen: boolean;
  historyOpen: boolean;
  commandPaletteOpen: boolean;
  importOpen: boolean;
  attachmentsOpen: boolean;
  commentsOpen: boolean;
  commentsFocusId: PublicId | null;
  membersOpen: boolean;
  folderMembersOpen: FolderSummary | null;
  presentationOpen: boolean;
  presentationPaged: boolean;
  presentationFontScale: number;
  presentationPageIndex: number;
  folderDialog: FolderDialogState;
  folderName: string;
  creatingFolder: boolean;
  creatingFolderParentId: PublicId | null;

  creating: boolean;
  moving: boolean;
  deletingDocumentId: PublicId | null;
  folderSaving: boolean;
  folderDeleting: boolean;
}

export interface WorkspaceState extends WorkspaceData {
  patch: (partial: Partial<WorkspaceData>) => void;
  bumpCollaborationPresenceVersion: () => void;
  setEditor: (editor: Editor | null, runtimeId: symbol) => void;
  applyLoaderData: (data: DocsRouteData) => void;
  leaveActiveDocument: (clearModes: boolean) => void;
  applyDocument: (document: DocumentRecord, requestId?: number) => void;
  loadActiveDocument: (id: PublicId) => Promise<DocumentRecord | null>;
  prefetchDocument: (id: PublicId) => void;
  cancelDocumentPrefetch: (id: PublicId) => void;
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
  loadMoreDocuments: () => Promise<void>;
  loadDocumentChildren: (documentId: PublicId) => Promise<DocumentSummary[]>;
  toggleDocumentExpanded: (documentId: PublicId) => Promise<void>;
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
  reorderDocument: (
    document: Pick<DocumentSummary, 'id'>,
    target: Pick<DocumentSummary, 'id' | 'folderId' | 'parentId' | 'favorite' | 'pinned'>,
    placement: import('@/shared/types').DocumentPlacement,
  ) => Promise<void>;
  toggleFavorite: (document: Pick<DocumentSummary, 'id' | 'favorite'>) => Promise<void>;
  togglePinned: (document: Pick<DocumentSummary, 'id' | 'pinned'>) => Promise<void>;
  changeTitle: (value: string) => void;
  enterEditMode: () => void;
  syncEditorContent: () => void;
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
  revealDocumentBranch: (
    documentId: PublicId,
    options?: { requireActive?: boolean; expandDocument?: boolean },
  ) => Promise<void>;
  savePendingForCommandPalette: () => Promise<boolean>;
  updateActiveDocument: (updated: DocumentRecord) => void;
}

export interface StoreContext {
  set: StoreSet;
  get: StoreGet;
  runtime: WorkspaceRuntime;
  helpers: StoreHelpers;
}
