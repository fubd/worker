import { Hono } from 'hono';

import { requireAuth } from '../../auth/session';

import { apiWriteRateLimit } from '../../rate-limit';
import { DOCUMENT_TITLE_MAX_LENGTH } from '../../../shared/limits';
import { isPublicId, type PublicId } from '../../../shared/ids';

import type { AppEnv } from '../../types';

export const documentRoutes = new Hono<AppEnv>();

export const MAX_CONTENT_LENGTH = 1_000_000;
export const MAX_SEARCH_LENGTH = 100;
export const MAX_BATCH_DOCUMENTS = 200;
export const INVALID_PUBLIC_ID = Symbol('invalid-public-id');

documentRoutes.use('*', requireAuth);
documentRoutes.use('*', apiWriteRateLimit);

export function normalizeTitle(value: unknown, fallback = ''): string | null {
  if (value === undefined && fallback) return fallback;
  if (typeof value !== 'string') return null;
  const title = value.trim();
  if (!title || title.length > DOCUMENT_TITLE_MAX_LENGTH) return null;
  return title;
}

export function parsePublicId(value: string): PublicId | null {
  return isPublicId(value) ? value : null;
}

export function parseVersion(value: string): number | null {
  const version = Number(value);
  return Number.isInteger(version) && version > 0 ? version : null;
}

export function parseFolderFilter(
  value: string | undefined,
): PublicId | null | undefined | typeof INVALID_PUBLIC_ID {
  if (value === undefined || value === '') return undefined;
  if (value === 'unfiled') return null;
  return isPublicId(value) ? value : INVALID_PUBLIC_ID;
}

export function parseOptionalFolderId(value: unknown): PublicId | null | typeof INVALID_PUBLIC_ID {
  if (value === null || value === undefined) return null;
  return isPublicId(value) ? value : INVALID_PUBLIC_ID;
}

export function normalizeContent(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function normalizeText(value: unknown, field: string): string | null {
  if (typeof value !== 'string' || value.length > MAX_CONTENT_LENGTH) return null;
  return value;
}
