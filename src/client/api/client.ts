import { apiPath } from '@/shared/api-config';
import { D1_BOOKMARK_HEADER, newerD1Bookmark } from '@/shared/d1-bookmark';
import type { PublicId } from '@/shared/ids';
import type {
  AccountAvatarUpdateResponse,
  AccountProfileUpdateInput,
  AccountProfileUpdateResponse,
  AccountSummaryResponse,
  AddMemberInput,
  AuthPasswordLoginInput,
  AuthRecoverInput,
  AuthRegisterInput,
  AuthSessionResponse,
  AuthSetPasswordInput,
  CollaborationDiagnostics,
  CollaborationTicketResponse,
  DeleteFolderResponse,
  DeleteMemberResponse,
  DocumentAttachment,
  DocumentAttachmentListResponse,
  DocumentCheckpointResponse,
  DocumentChildrenResponse,
  DocumentComment,
  DocumentCommentInput,
  DocumentCommentListResponse,
  DocumentCreateInput,
  DocumentImportInput,
  DocumentListResponse,
  DocumentListSort,
  DocumentMember,
  DocumentMemberListResponse,
  DocumentMentionCandidateListResponse,
  DocumentMoveInput,
  DocumentPlacement,
  DocumentRecord,
  DocumentReorderInput,
  DocumentSummary,
  DocumentUpdateInput,
  DocumentVersionListResponse,
  DocumentVersionRecord,
  DocumentVersionRestoreInput,
  FolderCreateInput,
  FolderListResponse,
  FolderMember,
  FolderMemberListResponse,
  FolderMoveInput,
  FolderRenameInput,
  FolderSummary,
  IdMutationResponse,
  NotificationListResponse,
  NotificationMarkAllReadResponse,
  NotificationPreferences,
  NotificationTypeFilter,
  NotificationUnreadCountResponse,
  OkResponse,
  PermanentDeleteDocumentResponse,
  RecoveryCodesResponse,
  RecoveryCodeStatusResponse,
  RestoreDocumentResponse,
  SharedDocument,
  SharedDocumentListResponse,
  SharedFolderListResponse,
  UpdateMemberRoleInput,
  UserLookupResponse,
  WorkspaceBootstrapResponse,
  CollaborationPresenceResponse,
} from '@/shared/types';
import { takePageBootstrap } from '../page-bootstrap';
import { maybeReportApiRum } from '../preferred-ip-config';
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

const D1_BOOKMARK_STORAGE_KEY = 'deephos:d1-bookmark:v1';
let d1Bookmark = '';
let d1BookmarkLoaded = false;

function loadD1Bookmark(): void {
  if (d1BookmarkLoaded) return;
  d1BookmarkLoaded = true;
  if (typeof window === 'undefined') return;
  try {
    d1Bookmark = window.sessionStorage.getItem(D1_BOOKMARK_STORAGE_KEY) ?? '';
  } catch {
    d1Bookmark = '';
  }
}

function bookmarkHeaders(): Record<string, string> {
  loadD1Bookmark();
  return d1Bookmark ? { [D1_BOOKMARK_HEADER]: d1Bookmark } : {};
}

function rememberBookmark(response: { headers: Pick<Headers, 'get'> }): void {
  loadD1Bookmark();
  const next = newerD1Bookmark(d1Bookmark, response.headers.get(D1_BOOKMARK_HEADER));
  if (next === d1Bookmark) return;
  d1Bookmark = next;
  if (typeof window === 'undefined') return;
  try {
    if (d1Bookmark) window.sessionStorage.setItem(D1_BOOKMARK_STORAGE_KEY, d1Bookmark);
    else window.sessionStorage.removeItem(D1_BOOKMARK_STORAGE_KEY);
  } catch {
    // 无痕或存储不可用时只保留内存书签。
  }
}

function clearD1Bookmark(): void {
  d1BookmarkLoaded = true;
  d1Bookmark = '';
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(D1_BOOKMARK_STORAGE_KEY);
  } catch {
    // 忽略存储异常。
  }
}

function takeBootstrapResponse(key: 'workspace' | 'session' | 'account' | 'share', path: string) {
  const bootstrap = takePageBootstrap(key, path);
  return bootstrap
    ? bootstrap.then((response) => {
        rememberBookmark(response);
        return response;
      })
    : null;
}

interface ApiResponseLike {
  ok: boolean;
  status: number;
  headers: Pick<Headers, 'get'>;
  text(): Promise<string>;
}

interface ApiFetchInit extends Omit<RequestInit, 'headers' | 'body'> {
  headers?: Record<string, string>;
  body?: BodyInit | null;
}

interface JsonRequestInit extends Omit<ApiFetchInit, 'body'> {
  json?: unknown;
}

const apiRumPending = new WeakMap<
  Response,
  { path: string; method: string; status: number; bytes: number | null; startedAt: number }
>();

function apiFetch(path: string, init: ApiFetchInit = {}): Promise<Response> {
  const { headers, ...requestInit } = init;
  const method = (requestInit.method ?? 'GET').toUpperCase();
  const startedAt = performance.now();
  return fetch(path, {
    credentials: 'same-origin',
    ...requestInit,
    headers: {
      Accept: 'application/json',
      ...bookmarkHeaders(),
      ...headers,
    },
  }).then((response) => {
    const size = Number(response.headers.get('content-length') ?? 0) || null;
    // 不 clone/读取响应体：只用 ResourceTiming 的 responseStart/duration 估算网络，避免复制正文拖慢保存。
    // ResourceTiming 条目要到响应体消费完才出现，延迟到正文读完后由 unwrap 触发采样。
    apiRumPending.set(response, { path, method, status: response.status, bytes: size, startedAt });
    return response;
  });
}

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
  if (status >= 500) return fallbackHttpMessage(status);
  const message = (data as { error?: unknown } | null)?.error;
  if (typeof message === 'string' && message.trim()) return message;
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
  const rumPending = apiRumPending.get(response as Response);
  if (rumPending) {
    apiRumPending.delete(response as Response);
    maybeReportApiRum(rumPending.path, rumPending.method, {
      ttfbMs: null,
      durationMs: Math.round((performance.now() - rumPending.startedAt) * 10) / 10,
      status: rumPending.status,
      bytes: rumPending.bytes,
    });
  }

  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const currentVersion = (data as { currentVersion?: unknown } | null)?.currentVersion;
    throw new ApiError(
      serverErrorMessage(data, response.status),
      response.status,
      typeof currentVersion === 'number' ? currentVersion : undefined,
    );
  }

  return data as T;
}

function requestJson<T>(path: string, init: JsonRequestInit = {}): Promise<T> {
  const { json, headers, ...requestInit } = init;
  return unwrap<T>(
    apiFetch(apiPath(path), {
      ...requestInit,
      body: json === undefined ? undefined : JSON.stringify(json),
      headers: {
        ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
    }),
  );
}

async function requestMultipart<T>(path: string, body: FormData): Promise<T> {
  return unwrap<T>(
    apiFetch(apiPath(path), {
      method: 'POST',
      body,
    }),
  );
}

type QueryValue = string | number | boolean | null | undefined;

function queryPath(path: string, params: Record<string, QueryValue>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    query.set(key, String(value));
  }
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}

function documentPath(id: PublicId, suffix = ''): string {
  return `/documents/${encodeURIComponent(id)}${suffix}`;
}

function folderPath(id: PublicId, suffix = ''): string {
  return `/folders/${encodeURIComponent(id)}${suffix}`;
}

export const api = {
  getSession: () => {
    const path = apiPath('/auth/me');
    const bootstrap = takeBootstrapResponse('session', path);
    return bootstrap
      ? unwrap<AuthSessionResponse>(bootstrap)
      : requestJson<AuthSessionResponse>('/auth/me', { cache: 'no-store' });
  },

  register: (input: AuthRegisterInput) =>
    requestJson<AuthSessionResponse>('/auth/register', { method: 'POST', json: input }),

  loginWithPassword: (identifier: string, password: string) => {
    const input: AuthPasswordLoginInput = { identifier, password };
    return requestJson<AuthSessionResponse>('/auth/password/login', {
      method: 'POST',
      json: input,
    });
  },

  setPassword: (input: AuthSetPasswordInput) =>
    requestJson<AuthSessionResponse>('/auth/password', { method: 'PUT', json: input }),

  recoverWithRecoveryCode: (input: AuthRecoverInput) =>
    requestJson<AuthSessionResponse>('/auth/recover', { method: 'POST', json: input }),

  logout: () =>
    requestJson<OkResponse>('/auth/logout', { method: 'POST' }).finally(clearD1Bookmark),

  getAccountSummary: (options: { cache?: RequestCache; signal?: AbortSignal } = {}) => {
    const path = apiPath('/account');
    const bootstrap = takeBootstrapResponse('account', path);
    return bootstrap
      ? unwrap<AccountSummaryResponse>(bootstrap)
      : requestJson<AccountSummaryResponse>('/account', {
          cache: options.cache ?? 'no-store',
          signal: options.signal,
        });
  },

  updateAccountProfile: (input: AccountProfileUpdateInput) =>
    requestJson<AccountProfileUpdateResponse>('/account', { method: 'PATCH', json: input }),

  uploadAccountAvatar: (variants: readonly { size: number; file: File }[]) => {
    const body = new FormData();
    for (const variant of variants) {
      body.set(`avatar-${variant.size}`, variant.file);
    }
    return requestMultipart<AccountAvatarUpdateResponse>('/account/avatar', body);
  },

  resetAccountAvatar: () =>
    requestJson<AccountAvatarUpdateResponse>('/account/avatar', { method: 'DELETE' }),

  getRecoveryCodeStatus: (options: { signal?: AbortSignal } = {}) =>
    requestJson<RecoveryCodeStatusResponse>('/account/recovery-codes', {
      cache: 'no-store',
      signal: options.signal,
    }),

  generateRecoveryCodes: () =>
    requestJson<RecoveryCodesResponse>('/account/recovery-codes', { method: 'POST' }),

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
  ) =>
    requestJson<DocumentListResponse>(
      queryPath('/documents', {
        folder: options.folderId === null ? 'unfiled' : options.folderId,
        q: options.query?.trim(),
        favorite: options.favoriteOnly ? '1' : undefined,
        recent: options.recentOnly ? '1' : undefined,
        sort: options.sort && options.sort !== 'manual' ? options.sort : undefined,
        cursor: options.cursor,
      }),
      { cache: 'no-store', signal: options.signal },
    ),

  listDocumentMoveTargets: () =>
    requestJson<{ items: DocumentSummary[] }>('/documents/move-targets', {
      cache: 'no-store',
    }),

  listTrashDocuments: (options: { signal?: AbortSignal; cursor?: string } = {}) =>
    requestJson<DocumentListResponse>(queryPath('/documents/trash', { cursor: options.cursor }), {
      cache: 'no-store',
      signal: options.signal,
    }),

  listSharedDocuments: (options: { signal?: AbortSignal; offset?: number; query?: string } = {}) =>
    requestJson<SharedDocumentListResponse>(
      queryPath('/documents/shared-with-me', {
        offset: options.offset,
        q: options.query?.trim(),
      }),
      { cache: 'no-store', signal: options.signal },
    ),

  getDocument: (id: PublicId, options: { signal?: AbortSignal } = {}) =>
    requestJson<DocumentRecord>(documentPath(id), {
      cache: 'no-store',
      signal: options.signal,
    }),

  getCollaborationPresence: (id: PublicId, options: { signal?: AbortSignal } = {}) =>
    requestJson<CollaborationPresenceResponse>(documentPath(id, '/collaboration-presence'), {
      cache: 'no-store',
      signal: options.signal,
    }),

  getCollaborationTicket: (id: PublicId) =>
    requestJson<CollaborationTicketResponse>(documentPath(id, '/collaboration-ticket'), {
      method: 'POST',
    }),

  getCollaborationDiagnostics: (id: PublicId, options: { signal?: AbortSignal } = {}) =>
    requestJson<CollaborationDiagnostics>(documentPath(id, '/collaboration-diagnostics'), {
      cache: 'no-store',
      signal: options.signal,
    }),

  listDocumentTree: (id: PublicId, options: { signal?: AbortSignal } = {}) =>
    requestJson<DocumentChildrenResponse>(documentPath(id, '/tree'), {
      cache: 'no-store',
      signal: options.signal,
    }),

  createDocument: (
    title = '无标题文档',
    folderId: PublicId | null = null,
    parentId: PublicId | null = null,
  ) => {
    const input: DocumentCreateInput = { title, folderId, parentId };
    return requestJson<DocumentRecord>('/documents', { method: 'POST', json: input });
  },

  importDocument: (input: DocumentImportInput) =>
    requestJson<DocumentRecord>('/documents/import', { method: 'POST', json: input }),

  listAttachments: (documentId: PublicId, options: { signal?: AbortSignal } = {}) =>
    requestJson<DocumentAttachmentListResponse>(documentPath(documentId, '/attachments'), {
      cache: 'no-store',
      signal: options.signal,
    }),

  listDocumentComments: (
    documentId: PublicId,
    options: { limit?: number; offset?: number; signal?: AbortSignal } = {},
  ) =>
    requestJson<DocumentCommentListResponse>(
      queryPath(documentPath(documentId, '/comments'), {
        limit: options.limit,
        offset: options.offset,
      }),
      { cache: 'no-store', signal: options.signal },
    ),

  createDocumentComment: (
    documentId: PublicId,
    bodyText: string,
    mentionUsernames: string[] = [],
    options: {
      kind?: import('@/shared/types').DocumentCommentKind;
      quoteText?: string | null;
    } = {},
  ) => {
    const input: DocumentCommentInput = {
      bodyText,
      mentionUsernames,
      kind: options.kind ?? 'comment',
      quoteText: options.quoteText ?? null,
    };
    return requestJson<DocumentComment>(documentPath(documentId, '/comments'), {
      method: 'POST',
      json: input,
    });
  },

  updateDocumentComment: (
    documentId: PublicId,
    commentId: PublicId,
    bodyText: string,
    mentionUsernames: string[] = [],
    options: {
      kind?: import('@/shared/types').DocumentCommentKind;
      quoteText?: string | null;
    } = {},
  ) => {
    const input: DocumentCommentInput = {
      bodyText,
      mentionUsernames,
      kind: options.kind,
      quoteText: options.quoteText,
    };
    return requestJson<DocumentComment>(
      documentPath(documentId, `/comments/${encodeURIComponent(commentId)}`),
      { method: 'PATCH', json: input },
    );
  },

  setDocumentCommentStatus: (
    documentId: PublicId,
    commentId: PublicId,
    status: DocumentComment['status'],
  ) =>
    requestJson<DocumentComment>(
      documentPath(documentId, `/comments/${encodeURIComponent(commentId)}/status`),
      { method: 'PATCH', json: { status } },
    ),

  deleteDocumentComment: (documentId: PublicId, commentId: PublicId) =>
    requestJson<IdMutationResponse>(
      documentPath(documentId, `/comments/${encodeURIComponent(commentId)}`),
      { method: 'DELETE' },
    ),

  lookupUser: (username: string) =>
    requestJson<UserLookupResponse>(queryPath('/users/lookup', { username }), {
      cache: 'no-store',
    }),

  listDocumentMembers: (documentId: PublicId, options: { signal?: AbortSignal } = {}) =>
    requestJson<DocumentMemberListResponse>(documentPath(documentId, '/members'), {
      cache: 'no-store',
      signal: options.signal,
    }),

  listDocumentMentionCandidates: (documentId: PublicId, options: { signal?: AbortSignal } = {}) =>
    requestJson<DocumentMentionCandidateListResponse>(documentPath(documentId, '/mentions'), {
      cache: 'no-store',
      signal: options.signal,
    }),

  addDocumentMember: (documentId: PublicId, input: AddMemberInput) =>
    requestJson<DocumentMember>(documentPath(documentId, '/members'), {
      method: 'POST',
      json: input,
    }),

  updateDocumentMemberRole: (
    documentId: PublicId,
    username: string,
    role: AddMemberInput['role'],
  ) => {
    const input: UpdateMemberRoleInput = { role };
    return requestJson<DocumentMember>(
      documentPath(documentId, `/members/${encodeURIComponent(username)}`),
      { method: 'PATCH', json: input },
    );
  },

  removeDocumentMember: (documentId: PublicId, username: string) =>
    requestJson<DeleteMemberResponse>(
      documentPath(documentId, `/members/${encodeURIComponent(username)}`),
      { method: 'DELETE' },
    ),

  listNotifications: (
    options: {
      offset?: number;
      limit?: number;
      unreadOnly?: boolean;
      type?: NotificationTypeFilter;
      signal?: AbortSignal;
    } = {},
  ) =>
    requestJson<NotificationListResponse>(
      queryPath('/notifications', {
        offset: options.offset,
        limit: options.limit,
        unread: options.unreadOnly ? '1' : undefined,
        type: options.type && options.type !== 'all' ? options.type : undefined,
      }),
      { cache: 'no-store', signal: options.signal },
    ),

  getUnreadNotificationCount: (options: { signal?: AbortSignal } = {}) =>
    requestJson<NotificationUnreadCountResponse>('/notifications/unread-count', {
      cache: 'no-store',
      signal: options.signal,
    }),

  getNotificationPreferences: (options: { signal?: AbortSignal } = {}) =>
    requestJson<NotificationPreferences>('/notifications/preferences', {
      cache: 'no-store',
      signal: options.signal,
    }),

  updateNotificationPreferences: (preferences: NotificationPreferences) =>
    requestJson<NotificationPreferences>('/notifications/preferences', {
      method: 'PATCH',
      json: preferences,
    }),

  markNotificationRead: (id: PublicId) =>
    requestJson<IdMutationResponse>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    }),

  markAllNotificationsRead: () =>
    requestJson<NotificationMarkAllReadResponse>('/notifications/read-all', { method: 'POST' }),

  uploadAttachment: (documentId: PublicId, file: File) => {
    const body = new FormData();
    body.set('file', file);
    return requestMultipart<DocumentAttachment>(documentPath(documentId, '/attachments'), body);
  },

  deleteAttachment: (documentId: PublicId, attachmentId: PublicId) =>
    requestJson<IdMutationResponse>(
      documentPath(documentId, `/attachments/${encodeURIComponent(attachmentId)}`),
      { method: 'DELETE' },
    ),

  duplicateDocument: (id: PublicId) =>
    requestJson<DocumentRecord>(documentPath(id, '/duplicate'), { method: 'POST' }),

  updateDocument: (id: PublicId, input: DocumentUpdateInput) =>
    requestJson<DocumentRecord>(documentPath(id), { method: 'PATCH', json: input }),

  deleteDocument: (id: PublicId) =>
    requestJson<IdMutationResponse>(documentPath(id), { method: 'DELETE' }),

  permanentlyDeleteDocument: (id: PublicId) =>
    requestJson<PermanentDeleteDocumentResponse>(documentPath(id, '/permanent'), {
      method: 'DELETE',
    }),

  restoreDocument: (id: PublicId) =>
    requestJson<RestoreDocumentResponse>(documentPath(id, '/restore'), { method: 'POST' }),

  moveDocument: (id: PublicId, folderId: PublicId | null, parentId: PublicId | null = null) => {
    const input: DocumentMoveInput = { folderId, parentId };
    return requestJson<DocumentRecord>(documentPath(id, '/folder'), {
      method: 'PATCH',
      json: input,
    });
  },

  reorderDocument: (id: PublicId, targetId: PublicId, placement: DocumentPlacement) => {
    const input: DocumentReorderInput = { targetId, placement };
    return requestJson<DocumentRecord>(documentPath(id, '/order'), {
      method: 'PATCH',
      json: input,
    });
  },

  setDocumentFavorite: (id: PublicId, favorite: boolean) =>
    requestJson<DocumentRecord>(documentPath(id, '/favorite'), {
      method: 'PATCH',
      json: { favorite },
    }),

  setDocumentSharing: (id: PublicId, shared: boolean) =>
    requestJson<DocumentRecord>(documentPath(id, '/share'), {
      method: 'PATCH',
      json: { shared },
    }),

  setDocumentPinned: (id: PublicId, pinned: boolean) =>
    requestJson<DocumentRecord>(documentPath(id, '/pin'), {
      method: 'PATCH',
      json: { pinned },
    }),

  getSharedDocument: (shareId: PublicId, options: { signal?: AbortSignal } = {}) => {
    const path = apiPath(`/shares/${encodeURIComponent(shareId)}`);
    const bootstrap = takeBootstrapResponse('share', path);
    return bootstrap
      ? unwrap<SharedDocument>(bootstrap)
      : requestJson<SharedDocument>(`/shares/${encodeURIComponent(shareId)}`, {
          cache: 'no-store',
          signal: options.signal,
        });
  },

  listDocumentVersions: (id: PublicId, options: { signal?: AbortSignal } = {}) =>
    requestJson<DocumentVersionListResponse>(documentPath(id, '/versions'), {
      cache: 'no-store',
      signal: options.signal,
    }),

  getDocumentVersion: (id: PublicId, version: number, options: { signal?: AbortSignal } = {}) =>
    requestJson<DocumentVersionRecord>(
      documentPath(id, `/versions/${encodeURIComponent(String(version))}`),
      { cache: 'no-store', signal: options.signal },
    ),

  createDocumentCheckpoint: (id: PublicId) =>
    requestJson<DocumentCheckpointResponse>(documentPath(id, '/versions'), { method: 'POST' }),

  restoreDocumentVersion: (id: PublicId, version: number, expectedVersion: number) => {
    const input: DocumentVersionRestoreInput = { expectedVersion };
    return requestJson<DocumentRecord>(
      documentPath(id, `/versions/${encodeURIComponent(String(version))}/restore`),
      { method: 'POST', json: input },
    );
  },

  listFolders: (options: { signal?: AbortSignal } = {}) =>
    requestJson<FolderListResponse>('/folders', {
      cache: 'no-store',
      signal: options.signal,
    }),

  listSharedFolders: (options: { signal?: AbortSignal } = {}) =>
    requestJson<SharedFolderListResponse>('/folders/shared-with-me', {
      cache: 'no-store',
      signal: options.signal,
    }),

  listFolderMembers: (folderId: PublicId, options: { signal?: AbortSignal } = {}) =>
    requestJson<FolderMemberListResponse>(folderPath(folderId, '/members'), {
      cache: 'no-store',
      signal: options.signal,
    }),

  addFolderMember: (folderId: PublicId, input: AddMemberInput) =>
    requestJson<FolderMember>(folderPath(folderId, '/members'), {
      method: 'POST',
      json: input,
    }),

  updateFolderMemberRole: (folderId: PublicId, username: string, role: AddMemberInput['role']) => {
    const input: UpdateMemberRoleInput = { role };
    return requestJson<FolderMember>(
      folderPath(folderId, `/members/${encodeURIComponent(username)}`),
      { method: 'PATCH', json: input },
    );
  },

  removeFolderMember: (folderId: PublicId, username: string) =>
    requestJson<DeleteMemberResponse>(
      folderPath(folderId, `/members/${encodeURIComponent(username)}`),
      { method: 'DELETE' },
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
    const bootstrap = takeBootstrapResponse('workspace', path);
    return bootstrap
      ? unwrap<WorkspaceBootstrapResponse>(bootstrap)
      : unwrap<WorkspaceBootstrapResponse>(
          apiFetch(path, {
            cache: 'no-store',
            signal: options.signal,
          }),
        );
  },

  createFolder: (name: string, parentId: PublicId | null = null) => {
    const input: FolderCreateInput = { name, parentId };
    return requestJson<FolderSummary>('/folders', { method: 'POST', json: input });
  },

  renameFolder: (id: PublicId, name: string) => {
    const input: FolderRenameInput = { name };
    return requestJson<FolderSummary>(folderPath(id), { method: 'PATCH', json: input });
  },

  moveFolder: (id: PublicId, parentId: PublicId | null) => {
    const input: FolderMoveInput = { parentId };
    return requestJson<FolderSummary>(folderPath(id, '/move'), {
      method: 'PATCH',
      json: input,
    });
  },

  deleteFolder: (id: PublicId) =>
    requestJson<DeleteFolderResponse>(folderPath(id), { method: 'DELETE' }),
};
