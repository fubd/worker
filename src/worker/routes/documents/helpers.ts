export const MAX_SEARCH_LENGTH = 100;

export function parseVersion(value: string): number | null {
  const version = Number(value);
  return Number.isInteger(version) && version > 0 ? version : null;
}
