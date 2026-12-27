export const DOCUMENT_TITLE_MAX_LENGTH = 30;
export const DISPLAY_NAME_MAX_LENGTH = 30;
export const USER_DOCUMENT_LIMIT = 1_000;
export const DOCUMENT_ATTACHMENT_LIMIT = 20;
export const USER_ATTACHMENT_BYTES_LIMIT = 200 * 1024 * 1024;
export const ATTACHMENT_FILE_BYTES_LIMIT = 10 * 1024 * 1024;
export const AVATAR_INPUT_BYTES_LIMIT = 8 * 1024 * 1024;
export const IMPORT_FILE_BYTES_LIMIT = 1_000_000;

export const API_WRITES_PER_MINUTE = 120;
export const PUBLIC_READS_PER_MINUTE = 120;
export const DOCUMENT_CREATES_PER_MINUTE = 60;
export const ATTACHMENT_UPLOADS_PER_MINUTE = 20;
export const MAX_SEARCH_LENGTH = 100;

export function parseVersion(value: string): number | null {
  const version = Number(value);
  return Number.isInteger(version) && version > 0 ? version : null;
}
