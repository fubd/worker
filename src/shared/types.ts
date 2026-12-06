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
  lastViewedAt: string | null;
  shareId: PublicId | null;
  sharedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  accessRole?: DocumentRole;
  owner?: PublicUserProfile;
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

export interface DocumentListResponse {
  items: DocumentSummary[];
  nextCursor: string | null;
}

export interface DocumentChildrenResponse {
  items: DocumentSummary[];
}

export interface DocumentAttachment {
  id: PublicId;
  fileName: string;
  contentType: string;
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

export interface DocumentComment {
  id: PublicId;
  bodyText: string;
  mentionUsernames: string[];
  status: 'open' | 'resolved';
  author: DocumentCommentAuthor;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export interface DocumentCommentListResponse {
  items: DocumentComment[];
  nextOffset: number | null;
  canComment: boolean;
  canResolve: boolean;
}

export interface DocumentMentionCandidateListResponse {
  items: PublicUserProfile[];
}

export type DocumentRole = 'owner' | 'editor' | 'commenter' | 'viewer';
export type AssignableDocumentRole = Exclude<DocumentRole, 'owner'>;

export interface CollaborationTicketResponse {
  token: string;
  expiresAt: string;
  documentId: PublicId;
  role: 'owner' | 'editor';
  websocketPath: string;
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
  windowHours: number;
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
  createdAt: string;
  updatedAt: string;
}

export interface DocumentMemberListResponse {
  items: DocumentMember[];
}

export interface FolderMember {
  user: PublicUserProfile;
  role: DocumentRole;
  createdAt: string;
  updatedAt: string;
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
  };
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  nextCursor: string | null;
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
  createdAt: string;
  updatedAt: string;
  accessRole?: DocumentRole;
}

export interface FolderListResponse {
  items: FolderSummary[];
}

export interface WorkspaceBootstrapResponse {
  user: AuthUser;
  folders: FolderSummary[];
  documents: DocumentListResponse;
  activeDocument: DocumentRecord | null;
  documentChildren: Record<PublicId, DocumentSummary[]>;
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
