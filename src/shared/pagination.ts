import { fromBase64Url, toBase64Url } from './base64url';

export interface DocumentListCursor {
  pinned: boolean;
  favorite: boolean;
  activityAt: string;
  id: number;
  sortOrder?: number;
}

export type DocumentListCursorField = 'activityAt' | 'updatedAt' | 'sortOrder';

function encodeCursor(value: string): string {
  return toBase64Url(new TextEncoder().encode(value));
}

function decodeCursor(value: string): string {
  return new TextDecoder().decode(fromBase64Url(value));
}

export function encodeDocumentListCursor(
  cursor: DocumentListCursor,
  field: DocumentListCursorField = 'activityAt',
): string {
  if (field === 'sortOrder') {
    return encodeCursor(
      JSON.stringify([
        cursor.pinned ? 1 : 0,
        cursor.favorite ? 1 : 0,
        'sortOrder',
        cursor.sortOrder,
        cursor.activityAt,
        cursor.id,
      ]),
    );
  }
  return encodeCursor(
    JSON.stringify([
      cursor.pinned ? 1 : 0,
      cursor.favorite ? 1 : 0,
      field === 'updatedAt' ? 'updatedAt' : 'activityAt',
      cursor.activityAt,
      cursor.id,
    ]),
  );
}

export function decodeDocumentListCursor(value: string): DocumentListCursor | null {
  try {
    const parsed = JSON.parse(decodeCursor(value)) as unknown;
    if (
      !Array.isArray(parsed) ||
      (parsed.length !== 4 && parsed.length !== 5 && parsed.length !== 6) ||
      (parsed[0] !== 0 && parsed[0] !== 1) ||
      (parsed[1] !== 0 && parsed[1] !== 1) ||
      (parsed.length === 5 && parsed[2] !== 'activityAt' && parsed[2] !== 'updatedAt') ||
      (parsed.length === 6 && parsed[2] !== 'sortOrder')
    ) {
      return null;
    }

    if (parsed.length === 6) {
      const sortOrder = parsed[3];
      const time = parsed[4];
      const id = parsed[5];
      if (typeof sortOrder !== 'number' || !Number.isFinite(sortOrder)) return null;
      if (typeof time !== 'string' || time.length === 0 || time.length > 64) return null;
      if (!Number.isSafeInteger(id) || (id as number) <= 0) return null;
      return {
        pinned: parsed[0] === 1,
        favorite: parsed[1] === 1,
        activityAt: time,
        id: id as number,
        sortOrder,
      };
    }

    const offset = parsed.length === 5 ? 1 : 0;
    const time = parsed[2 + offset];
    const id = parsed[3 + offset];
    if (typeof time !== 'string' || time.length === 0 || time.length > 64) return null;
    if (!Number.isSafeInteger(id) || (id as number) <= 0) return null;

    return {
      pinned: parsed[0] === 1,
      favorite: parsed[1] === 1,
      activityAt: time,
      id: id as number,
    };
  } catch {
    return null;
  }
}
