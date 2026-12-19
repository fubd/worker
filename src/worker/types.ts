/** 绑定类型由 `wrangler types --include-runtime=false` 生成，避免与 wrangler.jsonc 漂移。 */
export type Env = Cloudflare.Env & {
  COLLABORATION_MODE?: string;
  COLLABORATION_ALLOWLIST?: string;
  GOOGLE_ID?: string;
  GOOGLE_SECRET?: string;
  GITHUB_ID?: string;
  GITHUB_SECRET?: string;
  OWNER_EMAIL?: string;
  PREFERRED_IP_PROBE_TOKEN?: string;
  CF_DNS_API_TOKEN?: string;
  PREFERRED_IP_SITE_HOST?: string;
  PREFERRED_IP_APEX_HOST?: string;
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
  title: string;
  content_json: string;
  content_html: string;
  content_text: string;
  folder_public_id: import('../shared/ids').PublicId | null;
  parent_document_public_id: import('../shared/ids').PublicId | null;
  child_count: number;
  is_favorite: number;
  is_pinned: number;
  sort_order: number;
  last_viewed_at: string | null;
  share_id: import('../shared/ids').PublicId | null;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface FolderRow {
  public_id: import('../shared/ids').PublicId;
  parent_public_id: import('../shared/ids').PublicId | null;
  name: string;
  document_count: number;
}

export interface AttachmentRow {
  public_id: import('../shared/ids').PublicId;
  object_key: string;
  file_name: string;
  content_type: string;
  size: number;
  created_at: string;
}
