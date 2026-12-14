import { hc } from 'hono/client';

import type { AppType } from '../../worker/index';
import { apiPath } from '@/shared/api-config';
import { D1_BOOKMARK_HEADER, newerD1Bookmark } from '@/shared/d1-bookmark';
import type { PublicId } from '@/shared/ids';
import type {
  AccountAvatarUpdateResponse,
  AccountProfileUpdateInput,
  AccountProfileUpdateResponse,
  AccountSummaryResponse,
  AuthSessionResponse,
  CollaborationDiagnostics,
  CollaborationTicketResponse,
  DocumentAttachment,
  DocumentAttachmentListResponse,
  DocumentChildrenResponse,
  DocumentComment,
  DocumentCommentListResponse,
  DocumentImportInput,
  DocumentListSort,
  DocumentPlacement,
  DocumentListResponse,
  DocumentMember,
  DocumentMemberListResponse,
  DocumentMentionCandidateListResponse,
  DocumentRecord,
  DocumentVersionListResponse,
  DocumentVersionRecord,
  FolderMember,
  FolderMemberListResponse,
  FolderListResponse,
  FolderSummary,
  NotificationListResponse,
  NotificationPreferences,
  NotificationTypeFilter,
  NotificationUnreadCountResponse,
  SharedFolderListResponse,
  SharedDocument,
  UserLookupResponse,
  WorkspaceBootstrapResponse,
} from '@/shared/types';
import { takePageBootstrap } from '../page-bootstrap';
import { workspaceRequestPath } from '../workspace-request';

export class ApiError extends Error {
  status: number;
  currentVersion?: number;

  constructor(message: string, status: number, currentVersion?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.currentVersion = currentVersion;
  }
}

const baseUrl = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
let d1Bookmark = '';

function bookmarkHeaders(): Record<string, string> {
  return d1Bookmark ? { [D1_BOOKMARK_HEADER]: d1Bookmark } : {};
}

function rememberBookmark(response: { headers: Pick<Headers, 'get'> }): void {
  d1Bookmark = newerD1Bookmark(d1Bookmark, response.headers.get(D1_BOOKMARK_HEADER));
}

const rpc = hc<AppType>(baseUrl, {
  init: { credentials: 'same-origin' },
  headers: bookmarkHeaders,
});

interface ApiResponseLike {
  ok: boolean;
  status: number;
  headers: Pick<Headers, 'get'>;
  text(): Promise<string>;
}

interface ApiFetchInit extends Omit<RequestInit, 'headers'> {
  headers?: Record<string, string>;
}

function apiFetch(path: string, init: ApiFetchInit = {}): Promise<Response> {
  const { headers, ...requestInit } = init;
  return fetch(path, {
    credentials: 'same-origin',
    ...requestInit,
    headers: {
      Accept: 'application/json',
      ...bookmarkHeaders(),
      ...headers,
    },
  });
}

const TECHNICAL_ERROR_PATTERN =
  /(?:Internal Server Error|Not Found|Network Error|WebSocket|Tiptap|HTTP \d|JSON|id 非法|folder 非法|cursor 非法|activeId 非法|请求体必须|必须是布尔值|必须是非空数组)/i;

function fallbackHttpMessage(status: number): string {
  if (status === 401) return '登录已失效，请重新登录';
  if (status === 403) return '没有权限执行此操作';
  if (status === 404) return '内容不存在或已被删除';
  if (status === 409) return '内容已经更新，请刷新后重试';
  if (status === 413) return '上传的内容过大';
  if (status === 429) return '操作过于频繁，请稍后再试';
  if (status >= 500) return '雨燕暂时不可用，请稍后重试';
  return '请求没有完成，请刷新后重试';
}

function serverErrorMessage(data: unknown, status: number): string {
  const message = (data as { error?: unknown } | null)?.error;
  if (typeof message === 'string' && message.trim() && !TECHNICAL_ERROR_PATTERN.test(message)) {
    return message;
  }
  return fallbackHttpMessage(status);
}

async function unwrap<T>(
  responseOrPromise: ApiResponseLike | Promise<ApiResponseLike>,
): Promise<T> {
  let response: ApiResponseLike;
  try {
    response = await responseOrPromise;
  } catch {
    throw new ApiError('网络连接失败，请检查网络后重试', 0);
  }

  rememberBookmark(response);

  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new ApiError('网络连接中断，请稍后重试', 0);
  }

  // 服务端异常时可能返回 HTML（例如边缘层直接吐错误页），不能无脑 JSON.parse
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    throw new ApiError(
      serverErrorMessage(data, response.status),
      response.status,
      (data as { currentVersion?: unknown } | null)?.currentVersion as number | undefined,
    );
  }

  return data as T;
}

async function requestMultipart<T>(path: string, body: FormData): Promise<T> {
  return unwrap<T>(
    apiFetch(apiPath(path), {
      method: 'POST',
      body,
    }),
  );
}

export const api = {
  health: () =>
    unwrap<{ ok: boolean; runtime: string; environment: string; time: string }>(
      rpc.api.health.$get(),
    ),

  getSession: () =>
    unwrap<AuthSessionResponse>(
      takePageBootstrap('session', apiPath('/auth/me')) ??
        rpc.api.auth.me.$get({}, { init: { cache: 'no-store' } }),
    ),

  register: (input: { username: string; password: string }) =>
    unwrap<AuthSessionResponse>(rpc.api.auth.register.$post({ json: input } as never)),

  loginWithPassword: (identifier: string, password: string) =>
    unwrap<AuthSessionResponse>(
      rpc.api.auth.password.login.$post({ json: { identifier, password } } as never),
    ),

  setPassword: (input: { currentPassword?: string; password: string }) =>
    unwrap<AuthSessionResponse>(rpc.api.auth.password.$put({ json: input } as never)),

  logout: () => unwrap<{ ok: boolean }>(rpc.api.auth.logout.$post()),

  getAccountSummary: () =>
    unwrap<AccountSummaryResponse>(
      takePageBootstrap('account', apiPath('/account')) ??
        rpc.api.account.$get({}, { init: { cache: 'no-store' } }),
    ),

  updateAccountProfile: (input: AccountProfileUpdateInput) =>
    unwrap<AccountProfileUpdateResponse>(rpc.api.account.$patch({ json: input })),

  uploadAccountAvatar: (variants: readonly { size: number; file: File }[]) => {
    const body = new FormData();
    for (const variant of variants) {
      body.set(`avatar-${variant.size}`, variant.file);
    }
    return requestMultipart<AccountAvatarUpdateResponse>('/account/avatar', body);
  },

  resetAccountAvatar: () => unwrap<AccountAvatarUpdateResponse>(rpc.api.account.avatar.$delete()),

  listDocuments: (
    options: {
      signal?: AbortSignal;
      folderId?: PublicId | null;
      query?: string;
      favoriteOnly?: boolean;
      recentOnly?: boolean;
      sort?: DocumentListSort;
      cursor?: string;
    } = {},
  ) => {
    const query: Record<string, string> = {};
    if (options.folderId === null) query.folder = 'unfiled';
    if (options.folderId) query.folder = options.folderId;
    if (options.query?.trim()) query.q = options.query.trim();
    if (options.favoriteOnly) query.favorite = '1';
    if (options.recentOnly) query.recent = '1';
    if (options.sort === 'edited') query.sort = 'edited';
    if (options.cursor) query.cursor = options.cursor;
    return unwrap<DocumentListResponse>(
      rpc.api.documents.$get({ query, init: { cache: 'no-store', signal: options.signal } }),
    );
  },

  listTrashDocuments: (options: { signal?: AbortSignal; cursor?: string } = {}) => {
    const query: Record<string, string> = {};
    if (options.cursor) query.cursor = options.cursor;
    return unwrap<DocumentListResponse>(
      rpc.api.documents.trash.$get({ query } as never, {
        init: { cache: 'no-store', signal: options.signal },
      }),
    );
  },

  listSharedDocuments: (
    options: { signal?: AbortSignal; cursor?: string; query?: string } = {},
  ) => {
    const query: Record<string, string> = {};
    if (options.cursor) query.cursor = options.cursor;
    if (options.query?.trim()) query.q = options.query.trim();
    return unwrap<DocumentListResponse>(
      rpc.api.documents['shared-with-me'].$get({
        query,
        init: { cache: 'no-store', signal: options.signal },
      } as never),
    );
  },

  getDocument: (id: PublicId, options: { signal?: AbortSignal } = {}) =>
    unwrap<DocumentRecord>(
      rpc.api.documents[':id'].$get(
        { param: { id } },
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  getCollaborationTicket: (id: PublicId) =>
    unwrap<CollaborationTicketResponse>(
      rpc.api.documents[':id']['collaboration-ticket'].$post({
        param: { id },
      }),
    ),

  getCollaborationDiagnostics: (id: PublicId) =>
    unwrap<CollaborationDiagnostics>(
      rpc.api.documents[':id']['collaboration-diagnostics'].$get(
        { param: { id } },
        { init: { cache: 'no-store' } },
      ),
    ),

  listDocumentChildren: (id: PublicId, options: { signal?: AbortSignal } = {}) =>
    unwrap<DocumentChildrenResponse>(
      rpc.api.documents[':id'].children.$get(
        { param: { id } },
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  listDocumentTree: (id: PublicId, options: { signal?: AbortSignal } = {}) =>
    unwrap<DocumentChildrenResponse>(
      rpc.api.documents[':id'].tree.$get(
        { param: { id } },
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  createDocument: (
    title = '无标题文档',
    folderId: PublicId | null = null,
    parentId: PublicId | null = null,
  ) =>
    unwrap<DocumentRecord>(
      rpc.api.documents.$post({ json: { title, folderId, parentId } } as never),
    ),

  importDocument: (input: DocumentImportInput) =>
    unwrap<DocumentRecord>(rpc.api.documents.import.$post({ json: input } as never)),

  listAttachments: (documentId: PublicId, options: { signal?: AbortSignal } = {}) =>
    unwrap<DocumentAttachmentListResponse>(
      rpc.api.documents[':id'].attachments.$get(
        { param: { id: documentId } },
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  listDocumentComments: (
    documentId: PublicId,
    options: { limit?: number; offset?: number; signal?: AbortSignal } = {},
  ) => {
    const query: Record<string, string> = {};
    if (options.limit) query.limit = String(options.limit);
    if (options.offset) query.offset = String(options.offset);
    return unwrap<DocumentCommentListResponse>(
      rpc.api.documents[':id'].comments.$get({ param: { id: documentId }, query } as never, {
        init: { cache: 'no-store', signal: options.signal },
      }),
    );
  },

  createDocumentComment: (
    documentId: PublicId,
    bodyText: string,
    mentionUsernames: string[] = [],
  ) =>
    unwrap<DocumentComment>(
      rpc.api.documents[':id'].comments.$post({
        param: { id: documentId },
        json: { bodyText, mentionUsernames },
      } as never),
    ),

  updateDocumentComment: (
    documentId: PublicId,
    commentId: PublicId,
    bodyText: string,
    mentionUsernames: string[] = [],
  ) =>
    unwrap<DocumentComment>(
      rpc.api.documents[':id'].comments[':commentId'].$patch({
        param: { id: documentId, commentId },
        json: { bodyText, mentionUsernames },
      } as never),
    ),

  setDocumentCommentStatus: (
    documentId: PublicId,
    commentId: PublicId,
    status: DocumentComment['status'],
  ) =>
    unwrap<DocumentComment>(
      rpc.api.documents[':id'].comments[':commentId'].status.$patch({
        param: { id: documentId, commentId },
        json: { status },
      } as never),
    ),

  deleteDocumentComment: (documentId: PublicId, commentId: PublicId) =>
    unwrap<{ ok: boolean; id: PublicId }>(
      rpc.api.documents[':id'].comments[':commentId'].$delete({
        param: { id: documentId, commentId },
      }),
    ),

  lookupUser: (username: string) =>
    unwrap<UserLookupResponse>(
      rpc.api.users.lookup.$get({ query: { username } }, { init: { cache: 'no-store' } }),
    ),

  listDocumentMembers: (documentId: PublicId, options: { signal?: AbortSignal } = {}) =>
    unwrap<DocumentMemberListResponse>(
      rpc.api.documents[':id'].members.$get(
        { param: { id: documentId } },
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  listDocumentMentionCandidates: (documentId: PublicId, options: { signal?: AbortSignal } = {}) =>
    unwrap<DocumentMentionCandidateListResponse>(
      rpc.api.documents[':id'].mentions.$get(
        { param: { id: documentId } },
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  addDocumentMember: (
    documentId: PublicId,
    input: { username: string; role: 'editor' | 'commenter' | 'viewer' },
  ) =>
    unwrap<DocumentMember>(
      rpc.api.documents[':id'].members.$post({
        param: { id: documentId },
        json: input,
      } as never),
    ),

  updateDocumentMemberRole: (
    documentId: PublicId,
    username: string,
    role: 'editor' | 'commenter' | 'viewer',
  ) =>
    unwrap<DocumentMember>(
      rpc.api.documents[':id'].members[':username'].$patch({
        param: { id: documentId, username },
        json: { role },
      } as never),
    ),

  removeDocumentMember: (documentId: PublicId, username: string) =>
    unwrap<{ ok: boolean; username: string }>(
      rpc.api.documents[':id'].members[':username'].$delete({
        param: { id: documentId, username },
      }),
    ),

  listNotifications: (
    options: {
      cursor?: string;
      limit?: number;
      unreadOnly?: boolean;
      type?: NotificationTypeFilter;
      signal?: AbortSignal;
    } = {},
  ) => {
    const query: Record<string, string> = {};
    if (options.cursor) query.cursor = options.cursor;
    if (options.limit) query.limit = String(options.limit);
    if (options.unreadOnly) query.unread = '1';
    if (options.type && options.type !== 'all') query.type = options.type;
    return unwrap<NotificationListResponse>(
      rpc.api.notifications.$get({
        query,
        init: { cache: 'no-store', signal: options.signal },
      }),
    );
  },

  getUnreadNotificationCount: (options: { signal?: AbortSignal } = {}) =>
    unwrap<NotificationUnreadCountResponse>(
      rpc.api.notifications['unread-count'].$get(
        {},
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  getNotificationPreferences: (options: { signal?: AbortSignal } = {}) =>
    unwrap<NotificationPreferences>(
      rpc.api.notifications.preferences.$get(
        {},
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  updateNotificationPreferences: (preferences: NotificationPreferences) =>
    unwrap<NotificationPreferences>(
      rpc.api.notifications.preferences.$patch({ json: preferences }),
    ),

  markNotificationRead: (id: PublicId) =>
    unwrap<{ ok: boolean; id: PublicId }>(
      rpc.api.notifications[':id'].read.$patch({ param: { id } }),
    ),

  markAllNotificationsRead: () =>
    unwrap<{ ok: boolean; updatedCount: number }>(rpc.api.notifications['read-all'].$post()),

  uploadAttachment: (documentId: PublicId, file: File) => {
    const body = new FormData();
    body.set('file', file);
    return requestMultipart<DocumentAttachment>(`/documents/${documentId}/attachments`, body);
  },

  deleteAttachment: (documentId: PublicId, attachmentId: PublicId) =>
    unwrap<{ ok: boolean; id: PublicId }>(
      rpc.api.documents[':id'].attachments[':attachmentId'].$delete({
        param: { id: documentId, attachmentId },
      }),
    ),

  duplicateDocument: (id: PublicId) =>
    unwrap<DocumentRecord>(rpc.api.documents[':id'].duplicate.$post({ param: { id } })),

  updateDocument: (
    id: PublicId,
    input: {
      title?: string;
      content?: Record<string, unknown>;
      contentHtml?: string;
      contentText?: string;
      version: number;
      collaboration?: boolean;
    },
  ) =>
    unwrap<DocumentRecord>(
      rpc.api.documents[':id'].$patch({ param: { id }, json: input } as never),
    ),

  deleteDocument: (id: PublicId) =>
    unwrap<{ ok: boolean; id: PublicId }>(rpc.api.documents[':id'].$delete({ param: { id } })),

  permanentlyDeleteDocument: (id: PublicId) =>
    unwrap<{ ok: boolean; id: PublicId; deletedAttachmentCount: number }>(
      rpc.api.documents[':id'].permanent.$delete({ param: { id } }),
    ),

  restoreDocument: (id: PublicId) =>
    unwrap<DocumentRecord>(rpc.api.documents[':id'].restore.$post({ param: { id } })),

  moveDocument: (id: PublicId, folderId: PublicId | null, parentId: PublicId | null = null) =>
    unwrap<DocumentRecord>(
      rpc.api.documents[':id'].folder.$patch({
        param: { id },
        json: { folderId, parentId },
      } as never),
    ),

  reorderDocument: (id: PublicId, targetId: PublicId, placement: DocumentPlacement) =>
    unwrap<DocumentRecord>(
      rpc.api.documents[':id'].order.$patch({
        param: { id },
        json: { targetId, placement },
      } as never),
    ),

  setDocumentFavorite: (id: PublicId, favorite: boolean) =>
    unwrap<DocumentRecord>(
      rpc.api.documents[':id'].favorite.$patch({ param: { id }, json: { favorite } } as never),
    ),

  setDocumentSharing: (id: PublicId, shared: boolean) =>
    unwrap<DocumentRecord>(
      rpc.api.documents[':id'].share.$patch({ param: { id }, json: { shared } } as never),
    ),

  setDocumentPinned: (id: PublicId, pinned: boolean) =>
    unwrap<DocumentRecord>(
      rpc.api.documents[':id'].pin.$patch({ param: { id }, json: { pinned } } as never),
    ),

  getSharedDocument: (shareId: PublicId, options: { signal?: AbortSignal } = {}) =>
    unwrap<SharedDocument>(
      takePageBootstrap('share', apiPath(`/shares/${shareId}`)) ??
        rpc.api.shares[':shareId'].$get(
          { param: { shareId } },
          { init: { cache: 'no-store', signal: options.signal } },
        ),
    ),

  listDocumentVersions: (id: PublicId, options: { signal?: AbortSignal } = {}) =>
    unwrap<DocumentVersionListResponse>(
      rpc.api.documents[':id'].versions.$get(
        { param: { id } },
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  getDocumentVersion: (id: PublicId, version: number) =>
    unwrap<DocumentVersionRecord>(
      rpc.api.documents[':id'].versions[':version'].$get(
        { param: { id, version: String(version) } },
        { init: { cache: 'no-store' } },
      ),
    ),

  createDocumentCheckpoint: (id: PublicId) =>
    unwrap<{ version: number }>(rpc.api.documents[':id'].versions.$post({ param: { id } })),

  restoreDocumentVersion: (id: PublicId, version: number, expectedVersion: number) =>
    unwrap<DocumentRecord>(
      rpc.api.documents[':id'].versions[':version'].restore.$post({
        param: { id, version: String(version) },
        json: { expectedVersion },
      } as never),
    ),

  listFolders: (options: { signal?: AbortSignal } = {}) =>
    unwrap<FolderListResponse>(
      rpc.api.folders.$get({}, { init: { cache: 'no-store', signal: options.signal } }),
    ),

  listSharedFolders: (options: { signal?: AbortSignal } = {}) =>
    unwrap<SharedFolderListResponse>(
      rpc.api.folders['shared-with-me'].$get(
        {},
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  listFolderMembers: (folderId: PublicId, options: { signal?: AbortSignal } = {}) =>
    unwrap<FolderMemberListResponse>(
      rpc.api.folders[':id'].members.$get(
        { param: { id: folderId } },
        { init: { cache: 'no-store', signal: options.signal } },
      ),
    ),

  addFolderMember: (
    folderId: PublicId,
    input: { username: string; role: 'editor' | 'commenter' | 'viewer' },
  ) =>
    unwrap<FolderMember>(
      rpc.api.folders[':id'].members.$post({
        param: { id: folderId },
        json: input,
      } as never),
    ),

  updateFolderMemberRole: (
    folderId: PublicId,
    username: string,
    role: 'editor' | 'commenter' | 'viewer',
  ) =>
    unwrap<FolderMember>(
      rpc.api.folders[':id'].members[':username'].$patch({
        param: { id: folderId, username },
        json: { role },
      } as never),
    ),

  removeFolderMember: (folderId: PublicId, username: string) =>
    unwrap<{ ok: boolean; username: string }>(
      rpc.api.folders[':id'].members[':username'].$delete({
        param: { id: folderId, username },
      }),
    ),

  getWorkspace: (options: {
    activeId?: PublicId;
    folderId?: PublicId | null;
    query?: string;
    favoriteOnly?: boolean;
    recentOnly?: boolean;
    sort?: DocumentListSort;
    trash?: boolean;
    signal?: AbortSignal;
  }) => {
    const path = workspaceRequestPath(options);
    return unwrap<WorkspaceBootstrapResponse>(
      takePageBootstrap('workspace', path) ??
        apiFetch(path, {
          cache: 'no-store',
          signal: options.signal,
        }),
    );
  },

  createFolder: (name: string, parentId: PublicId | null = null) =>
    unwrap<FolderSummary>(rpc.api.folders.$post({ json: { name, parentId } } as never)),

  renameFolder: (id: PublicId, name: string) =>
    unwrap<FolderSummary>(
      rpc.api.folders[':id'].$patch({ param: { id }, json: { name } } as never),
    ),

  moveFolder: (id: PublicId, parentId: PublicId | null) =>
    unwrap<FolderSummary>(
      rpc.api.folders[':id'].move.$patch({ param: { id }, json: { parentId } } as never),
    ),

  deleteFolder: (id: PublicId) =>
    unwrap<{
      ok: boolean;
      id: PublicId;
      deletedFolderCount: number;
      movedDocumentCount: number;
    }>(rpc.api.folders[':id'].$delete({ param: { id } })),
};
