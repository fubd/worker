import { isPublicId, type PublicId } from '../../../shared/ids';

export const MAX_SEARCH_LENGTH = 100;
export const INVALID_PUBLIC_ID = Symbol('invalid-public-id');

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
