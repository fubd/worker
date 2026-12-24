import type { DocumentDropPlacement } from './sidebar-drag';

export function documentDropPlacement(
  clientY: number,
  top: number,
  height: number,
  canReorder: boolean,
  canNest: boolean,
  previous: DocumentDropPlacement | null = null,
): DocumentDropPlacement | null {
  if (!canReorder) return canNest ? 'inside' : null;
  if (height <= 0) return null;
  const ratio = (clientY - top) / height;
  if (!canNest) {
    if (previous === 'before') return ratio > 0.56 ? 'after' : 'before';
    if (previous === 'after') return ratio < 0.44 ? 'before' : 'after';
    return clientY <= top + height / 2 ? 'before' : 'after';
  }
  // 已进入某个落点区域后扩大保持范围，避免鼠标在 30%/70% 分界线附近轻微抖动时指示器反复切换。
  if (previous === 'before') {
    if (ratio < 0.36) return 'before';
    return ratio > 0.7 ? 'after' : 'inside';
  }
  if (previous === 'inside') {
    if (ratio < 0.24) return 'before';
    return ratio > 0.76 ? 'after' : 'inside';
  }
  if (previous === 'after') {
    if (ratio > 0.64) return 'after';
    return ratio < 0.3 ? 'before' : 'inside';
  }
  if (ratio < 0.3) return 'before';
  if (ratio > 0.7) return 'after';
  return 'inside';
}
