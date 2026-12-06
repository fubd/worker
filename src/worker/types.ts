/** 绑定类型由 `wrangler types --include-runtime=false` 生成，避免与 wrangler.jsonc 漂移。 */
export type Env = Cloudflare.Env & {
  COLLABORATION_MODE?: string;
  COLLABORATION_ALLOWLIST?: string;
  GOOGLE_ID?: string;
  GOOGLE_SECRET?: string;
  GITHUB_ID?: string;
  GITHUB_SECRET?: string;
  OWNER_EMAIL?: string;
};

/** D1 数据库与会话共同支持的最小查询接口。 */
export type D1Queryable = Pick<D1Database, 'prepare' | 'batch'>;

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user: import('../shared/types').AuthUser;
    db: D1DatabaseSession;
  };
};

export interface DocumentRow {
  id: number;
  public_id: import('../shared/ids').PublicId;
  owner_id: number | null;
  title: string;
  content_json: string;
  content_html: string;
  content_text: string;
  folder_id: number | null;
  folder_public_id: import('../shared/ids').PublicId | null;
  parent_document_id: number | null;
  parent_document_public_id: import('../shared/ids').PublicId | null;
  child_count: number;
  is_favorite: number;
  is_pinned: number;
  sort_order: number;
  last_viewed_at: string | null;
  share_id: import('../shared/ids').PublicId | null;
  shared_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface FolderRow {
  id: number;
  public_id: import('../shared/ids').PublicId;
  owner_id: number;
  parent_id: number | null;
  parent_public_id: import('../shared/ids').PublicId | null;
  name: string;
  document_count: number;
  created_at: string;
  updated_at: string;
}

export interface AttachmentRow {
  id: number;
  public_id: import('../shared/ids').PublicId;
  owner_id: number;
  document_id: number;
  object_key: string;
  file_name: string;
  content_type: string;
  size: number;
  created_at: string;
}

export type {
  AuthSessionResponse,
  AuthUser,
  CollaborationTicketResponse,
  DocumentAttachment,
  DocumentAttachmentListResponse,
  DocumentComment,
  DocumentCommentAuthor,
  DocumentCommentListResponse,
  DocumentChildrenResponse,
  DocumentMember,
  DocumentMemberListResponse,
  DocumentMentionCandidateListResponse,
  DocumentImportInput,
  DocumentListSort,
  DocumentListResponse,
  DocumentRecord,
  DocumentSummary,
  DocumentVersionListResponse,
  DocumentVersionRecord,
  DocumentVersionSummary,
  FolderListResponse,
  FolderMember,
  FolderMemberListResponse,
  FolderSummary,
  NotificationItem,
  NotificationListResponse,
  NotificationType,
  NotificationUnreadCountResponse,
  SharedFolderListResponse,
  SharedDocument,
  UserLookupResponse,
} from '../shared/types';
