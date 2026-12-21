import type { DocumentDropPlacement } from './sidebar-drag';

export function documentDropPlacement(
  clientY: number,
  top: number,
  height: number,
  canReorder: boolean,
  canNest: boolean,
): DocumentDropPlacement | null {
  if (!canReorder) return canNest ? 'inside' : null;
  if (height <= 0) return null;
  const ratio = (clientY - top) / height;
  if (ratio < 0.3) return 'before';
  if (ratio > 0.7) return 'after';
  return canNest ? 'inside' : clientY <= top + height / 2 ? 'before' : 'after';
}
