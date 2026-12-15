import type { AssignableDocumentRole } from './types';

export function isAssignableDocumentRole(value: string): value is AssignableDocumentRole {
  return value === 'editor' || value === 'commenter' || value === 'viewer';
}
