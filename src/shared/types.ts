/** 前后端共享的类型定义 */

import type { PublicId } from './ids';

export interface DocumentSummary {
  id: PublicId;
  title: string;
  excerpt: string;
  folderId: PublicId | null;
  parentId: PublicId | null;
  childCount: number;
  favorite: boolean;
  pinned: boolean;
  /** 手动排序位置（越小越靠前），与 is_pinned / is_favorite 共同决定 manual 顺序 */
  sortOrder?: number;
  lastViewedAt: string | null;
  shareId: PublicId | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  accessRole?: DocumentRole;
  owner?: PublicUserProfile;
  /** 仅扁平列表按需返回：从根父文档到直接父文档的标题链，用于区分同名或深层文档 */
  ancestorTitles?: string[];
}

export type DocumentListSort = 'manual' | 'activity' | 'edited';
export type DocumentPlacement = 'before' | 'after';

export interface DocumentRecord extends DocumentSummary {
  content: Record<string, unknown>;
  contentHtml: string;
  contentText: string;
}

export interface DocumentImportInput {
  title: string;
  content: Record<string, unknown>;
  contentHtml: string;
  contentText: string;
  folderId: PublicId | null;
}

export interface DocumentCreateInput {
  title?: string;
  folderId?: PublicId | null;
  parentId?: PublicId | null;
}

export interface DocumentUpdateInput {
  version: number;
  title?: string;
  content?: Record<string, unknown>;
  contentHtml?: string;
  contentText?: string;
  collaboration?: boolean;
}

export interface DocumentMoveInput {
  folderId: PublicId | null;
  parentId?: PublicId | null;
}

export interface DocumentReorderInput {
  targetId: PublicId;
  placement: DocumentPlacement;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface OffsetPage<T> {
  items: T[];
  nextOffset: number | null;
}

export type DocumentListResponse = CursorPage<DocumentSummary>;
export type SharedDocumentListResponse = OffsetPage<DocumentSummary>;

export interface DocumentChildrenResponse {
  items: DocumentSummary[];
}

export interface DocumentAttachment {
  id: PublicId;
  fileName: string;
  size: number;
  createdAt: string;
}

export interface DocumentAttachmentListResponse {
  items: DocumentAttachment[];
}

export interface DocumentCommentAuthor {
  username: string | null;
  name: string;
  avatarUrl: string;
}

/** 文中评论锚点：quote 是选中文字，prefix/suffix 与 start/end 用于在文档修改后重新定位。 */
export interface DocumentCommentAnchor {
  quote: string;
  prefix: string;
  suffix: string;
  start: number;
  end: number;
}

export interface DocumentComment {
  id: PublicId;
  bodyText: string;
  mentionUsernames: string[];
  anchor: DocumentCommentAnchor | null;
  /** 回复所属的根评论 ID；根评论为 null。 */
  parentId: PublicId | null;
  replies: DocumentComment[];
  author: DocumentCommentAuthor;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export interface DocumentCommentInput {
  bodyText: string;
  mentionUsernames: string[];
  parentId?: PublicId | null;
  anchor?: DocumentCommentAnchor | null;
}

export interface DocumentCommentListResponse extends OffsetPage<DocumentComment> {
  canComment: boolean;
}

export interface DocumentMentionCandidateListResponse {
  items: PublicUserProfile[];
}

export type DocumentRole = 'owner' | 'editor' | 'commenter' | 'viewer';
export type AssignableDocumentRole = Exclude<DocumentRole, 'owner'>;

export interface AddMemberInput {
  username: string;
  role: AssignableDocumentRole;
}

export interface UpdateMemberRoleInput {
  role: AssignableDocumentRole;
}

export interface CollaborationTicketResponse {
  token: string;
  documentId: PublicId;
  role: 'owner' | 'editor';
  expiresAt?: string;
}

/** 轻量协作状态查询响应（不签发 ticket，不建立 WebSocket）。 */
export interface CollaborationPresenceResponse {
  hasCollaborators: boolean;
  collaboratorCount: number;
  onlineCount: number;
}

export type CollaborationEventType =
  | 'ticket_issued'
  | 'ticket_rejected'
  | 'connection_open'
  | 'connection_close'
  | 'access_revoked'
  | 'access_check_failed'
  | 'projection_failed'
  | 'projection_recovered'
  | 'snapshot_incomplete'
  | 'seed_failed';

export interface CollaborationDiagnosticEvent {
  id: number;
  type: CollaborationEventType;
  actor: 'user' | 'system';
  actorName: string | null;
  actorUsername: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface CollaborationDiagnostics {
  documentId: PublicId;
  summary: {
    ticketIssued: number;
    ticketRejected: number;
    connectionOpens: number;
    connectionCloses: number;
    accessRevoked: number;
    failures: number;
  };
  projection: {
    contentHash: string;
    projectedVersion: number;
    projectedAt: string;
  } | null;
  events: CollaborationDiagnosticEvent[];
}

export interface PublicUserProfile {
  username: string;
  name: string;
  avatarUrl: string;
}

export interface DocumentMember {
  user: PublicUserProfile;
  role: DocumentRole;
}

export interface DocumentMemberListResponse {
  items: DocumentMember[];
}

export interface FolderMember {
  user: PublicUserProfile;
  role: DocumentRole;
}

export interface FolderMemberListResponse {
  items: FolderMember[];
}

export interface SharedFolderListResponse {
  items: FolderSummary[];
}

export interface UserLookupResponse {
  user: PublicUserProfile | null;
}

export type NotificationType = 'invite' | 'role_changed' | 'comment' | 'mention';
export type NotificationTypeFilter = 'all' | 'membership' | 'comments' | 'mentions';

export interface NotificationPreferences {
  comments: boolean;
  mentions: boolean;
  memberChanges: boolean;
}

export interface NotificationItem {
  id: PublicId;
  type: NotificationType;
  actor: PublicUserProfile;
  target:
    | {
        kind: 'document';
        document: {
          id: PublicId;
          title: string;
          accessRole: DocumentRole | null;
        };
        commentId: PublicId | null;
      }
    | {
        kind: 'folder';
        folder: {
          id: PublicId;
          name: string | null;
          accessRole: DocumentRole | null;
        };
      };
  payload: {
    role?: AssignableDocumentRole;
    excerpt?: string;
    removed?: boolean;
    reply?: boolean;
  };
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListResponse extends OffsetPage<NotificationItem> {
  unreadCount: number;
}

export interface NotificationUnreadCountResponse {
  unreadCount: number;
}

export interface DocumentVersionSummary {
  version: number;
  title: string;
  excerpt: string;
  createdAt: string;
}

export interface DocumentVersionListResponse {
  items: DocumentVersionSummary[];
}

export interface DocumentVersionRecord {
  version: number;
  title: string;
  content: Record<string, unknown>;
  contentHtml: string;
  contentText: string;
  createdAt: string;
}

export interface SharedDocument {
  title: string;
  contentHtml: string;
  contentText: string;
  updatedAt: string;
}

export interface FolderSummary {
  id: PublicId;
  parentId: PublicId | null;
  name: string;
  documentCount: number;
  accessRole?: DocumentRole;
}

export interface FolderListResponse {
  items: FolderSummary[];
}

export interface FolderCreateInput {
  name: string;
  parentId?: PublicId | null;
}

export interface FolderRenameInput {
  name: string;
}

export interface FolderMoveInput {
  parentId: PublicId | null;
}

export interface WorkspaceBootstrapResponse {
  user: AuthUser;
  folders: FolderSummary[];
  documents: DocumentListResponse;
  activeDocument: DocumentRecord | null;
  documentChildren: Record<PublicId, DocumentSummary[]>;
  trashCounts?: {
    today: number;
    earlier: number;
  } | null;
}

export interface AuthUser {
  id: number;
  username: string | null;
  email: string | null;
  name: string;
  avatarUrl: string;
  avatarSource: 'none' | 'provider' | 'custom';
  hasPassword: boolean;
  linkedProviders: Array<'google' | 'github'>;
}

export interface AuthSessionResponse {
  user: AuthUser;
}

export interface AuthRegisterInput {
  username: string;
  password: string;
}

export interface AuthPasswordLoginInput {
  identifier: string;
  password: string;
}

export interface AuthSetPasswordInput {
  currentPassword?: string;
  password: string;
}

export interface AuthRecoverInput {
  username: string;
  recoveryCode: string;
  password: string;
}

export interface RecoveryCodeStatusResponse {
  remaining: number;
}

export interface RecoveryCodesResponse extends RecoveryCodeStatusResponse {
  codes: string[];
}

export interface OkResponse {
  ok: boolean;
}

export interface IdMutationResponse {
  ok: boolean;
  id: PublicId;
  /** 移入回收站时实际删除的文档（父文档会级联带上后代） */
  deletedIds?: PublicId[];
}

export interface PermanentDeleteDocumentResponse extends IdMutationResponse {
  deletedAttachmentCount: number;
}

export interface RestoreDocumentResponse extends DocumentRecord {
  /** 本次恢复实际包含的文档（恢复父/子节点时可能同时恢复同一删除批次） */
  restoredIds: PublicId[];
}

export interface DocumentCheckpointResponse {
  version: number;
}

export interface DocumentVersionRestoreInput {
  expectedVersion: number;
}

export interface DeleteMemberResponse {
  ok: boolean;
  username: string;
}

export interface DeleteFolderResponse {
  ok: boolean;
  id: PublicId;
  deletedFolderCount: number;
  movedDocumentCount: number;
}

export interface NotificationMarkAllReadResponse {
  ok: boolean;
  updatedCount: number;
}

export interface AccountUsage {
  documents: {
    active: number;
    trash: number;
    limit: number;
  };
  attachments: {
    count: number;
    bytes: number;
    limitBytes: number;
  };
}

export interface AccountSummaryResponse {
  user: AuthUser;
  usage: AccountUsage;
}

export interface AccountProfileUpdateInput {
  displayName: string;
}

export interface AccountProfileUpdateResponse {
  user: AuthUser;
}

export interface AccountAvatarUpdateResponse {
  user: AuthUser;
}
