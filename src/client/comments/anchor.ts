import type { PublicId } from '@/shared/ids';
import type { DocumentCommentAnchor } from '@/shared/types';

const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DIV',
  'DL',
  'DT',
  'DD',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL',
]);
const CONTEXT_LENGTH = 48;
const MAX_QUOTE_LENGTH = 500;
const IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT']);

interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

export interface TextMap {
  text: string;
  segments: TextSegment[];
}

export interface ResolvedAnchorRange {
  start: number;
  end: number;
}

interface HighlightRegistryLike {
  set(name: string, highlight: unknown): void;
  delete(name: string): void;
}

interface HighlightConstructor {
  new (...ranges: Range[]): unknown;
}

function highlightApi() {
  const registry = (globalThis.CSS as unknown as { highlights?: HighlightRegistryLike } | undefined)
    ?.highlights;
  const HighlightClass = (globalThis as unknown as { Highlight?: HighlightConstructor }).Highlight;
  return registry && HighlightClass ? { registry, HighlightClass } : null;
}

/** 把正文 DOM 映射成带块级换行的规范文本，供选区创建和锚点定位共用。 */
export function buildDomTextMap(root: HTMLElement): TextMap {
  const segments: TextSegment[] = [];
  let text = '';
  const appendBreak = () => {
    if (text.length > 0 && !text.endsWith('\n')) text += '\n';
  };
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      const value = node.nodeValue ?? '';
      if (!value) return;
      const segment = {
        node: node as Text,
        start: text.length,
        end: text.length + value.length,
      };
      segments.push(segment);
      text += value;
      return;
    }
    if (node.nodeType !== 1) return;
    const element = node as HTMLElement;
    if (IGNORED_TAGS.has(element.tagName)) return;
    if (element.classList.contains('swan-comment-popover')) return;
    if (element.tagName === 'BR') {
      if ([...element.classList].some((name) => name.endsWith('trailingBreak'))) return;
      text += '\n';
      return;
    }
    const block = BLOCK_TAGS.has(element.tagName);
    if (block) appendBreak();
    for (const child of element.childNodes) walk(child);
  };
  walk(root);
  return { text, segments };
}

function pointOffset(
  map: TextMap,
  root: HTMLElement,
  node: Node,
  offset: number,
  edge: 'start' | 'end',
): number {
  if (node.nodeType === 3) {
    const segment = map.segments.find((item) => item.node === node);
    if (!segment) return edge === 'start' ? map.text.length : 0;
    return segment.start + Math.max(0, Math.min(offset, segment.end - segment.start));
  }
  const doc = root.ownerDocument;
  const boundary = doc.createRange();
  boundary.setStart(node, offset);
  boundary.collapse(true);
  if (edge === 'start') {
    for (const segment of map.segments) {
      const segmentRange = doc.createRange();
      segmentRange.selectNodeContents(segment.node);
      if (segmentRange.comparePoint(boundary.startContainer, boundary.startOffset) <= 0) {
        return segment.start;
      }
    }
    return map.text.length;
  }
  for (let index = map.segments.length - 1; index >= 0; index -= 1) {
    const segment = map.segments[index];
    const segmentRange = doc.createRange();
    segmentRange.selectNodeContents(segment.node);
    if (segmentRange.comparePoint(boundary.startContainer, boundary.startOffset) >= 0) {
      return segment.end;
    }
  }
  return 0;
}

function trimmedRange(text: string, start: number, end: number) {
  let nextStart = Math.max(0, start);
  let nextEnd = Math.min(text.length, end);
  while (nextStart < nextEnd && /\s/.test(text[nextStart])) nextStart += 1;
  while (nextEnd > nextStart && /\s/.test(text[nextEnd - 1])) nextEnd -= 1;
  if (nextEnd - nextStart > MAX_QUOTE_LENGTH) nextEnd = nextStart + MAX_QUOTE_LENGTH;
  return nextEnd > nextStart ? { start: nextStart, end: nextEnd } : null;
}

export function anchorFromDomRange(root: HTMLElement, range: Range): DocumentCommentAnchor | null {
  if (range.collapsed || !root.contains(range.commonAncestorContainer)) return null;
  const map = buildDomTextMap(root);
  const rawStart = pointOffset(map, root, range.startContainer, range.startOffset, 'start');
  const rawEnd = pointOffset(map, root, range.endContainer, range.endOffset, 'end');
  const bounds = trimmedRange(map.text, rawStart, rawEnd);
  if (!bounds) return null;
  const { start, end } = bounds;
  return {
    quote: map.text.slice(start, end),
    prefix: map.text.slice(Math.max(0, start - CONTEXT_LENGTH), start),
    suffix: map.text.slice(end, end + CONTEXT_LENGTH),
    start,
    end,
  };
}

function contextScore(text: string, index: number, anchor: DocumentCommentAnchor): number {
  let score = 0;
  const prefixLength = Math.min(anchor.prefix.length, index);
  for (let offset = 1; offset <= prefixLength; offset += 1) {
    if (text[index - offset] === anchor.prefix[anchor.prefix.length - offset]) score += 1;
    else break;
  }
  const suffixStart = index + anchor.quote.length;
  const suffixLength = Math.min(anchor.suffix.length, text.length - suffixStart);
  for (let offset = 0; offset < suffixLength; offset += 1) {
    if (text[suffixStart + offset] === anchor.suffix[offset]) score += 1;
    else break;
  }
  return score * 1000 - Math.abs(index - anchor.start);
}

/** 先验证保存时的偏移，失败时用 quote + 前后文寻找最匹配的剩余位置。 */
export function resolveAnchorInMap(
  map: TextMap,
  anchor: DocumentCommentAnchor,
): ResolvedAnchorRange | null {
  const { text } = map;
  const { quote } = anchor;
  if (!quote || quote.length > text.length) return null;
  const start = Math.max(0, Math.min(anchor.start, text.length - quote.length));
  if (text.slice(start, start + quote.length) === quote) {
    return { start, end: start + quote.length };
  }
  let best: { index: number; score: number } | null = null;
  let from = 0;
  while (from <= text.length - quote.length) {
    const index = text.indexOf(quote, from);
    if (index === -1) break;
    const score = contextScore(text, index, anchor);
    if (!best || score > best.score) best = { index, score };
    from = index + Math.max(1, quote.length);
  }
  return best ? { start: best.index, end: best.index + quote.length } : null;
}

export function domRangeForAnchor(root: HTMLElement, anchor: DocumentCommentAnchor): Range | null {
  const map = buildDomTextMap(root);
  const resolved = resolveAnchorInMap(map, anchor);
  if (!resolved) return null;
  const segments = map.segments.filter(
    (segment) => segment.end > resolved.start && segment.start < resolved.end,
  );
  const first = segments[0];
  const last = segments[segments.length - 1];
  if (!first || !last) return null;
  const range = root.ownerDocument.createRange();
  range.setStart(first.node, Math.max(0, resolved.start - first.start));
  range.setEnd(last.node, Math.min(last.end - last.start, resolved.end - last.start));
  return range;
}

export function scrollAnchorIntoView(root: HTMLElement, anchor: DocumentCommentAnchor): boolean {
  const range = domRangeForAnchor(root, anchor);
  if (!range) return false;
  const element =
    range.startContainer.nodeType === 1
      ? (range.startContainer as HTMLElement)
      : range.startContainer.parentElement;
  element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return true;
}

export function commentAnchorIdsAtPoint(
  root: HTMLElement,
  x: number,
  y: number,
  anchors: Array<{ id: PublicId; anchor: DocumentCommentAnchor }>,
): PublicId[] {
  if (anchors.length === 0) return [];
  const doc = root.ownerDocument as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  let node: Node | null = null;
  let offset = 0;
  const range = doc.caretRangeFromPoint?.(x, y);
  if (range) {
    node = range.startContainer;
    offset = range.startOffset;
  } else {
    const position = doc.caretPositionFromPoint?.(x, y);
    if (position) {
      node = position.offsetNode;
      offset = position.offset;
    }
  }
  if (!node || !root.contains(node)) return [];
  const map = buildDomTextMap(root);
  const point = pointOffset(map, root, node, offset, 'start');
  const hits: PublicId[] = [];
  for (const item of anchors) {
    const resolved = resolveAnchorInMap(map, item.anchor);
    if (resolved && point >= resolved.start && point < resolved.end) hits.push(item.id);
  }
  return hits;
}

export function setCommentHighlights(
  root: HTMLElement,
  anchors: Array<{ id: PublicId; anchor: DocumentCommentAnchor }>,
  activeId: PublicId | null,
  draftAnchor: DocumentCommentAnchor | null,
): void {
  const api = highlightApi();
  if (!api) return;
  const ranges: Range[] = [];
  const activeRanges: Range[] = [];
  for (const item of anchors) {
    const range = domRangeForAnchor(root, item.anchor);
    if (!range) continue;
    ranges.push(range);
    if (item.id === activeId) activeRanges.push(range);
  }
  if (ranges.length > 0) {
    api.registry.set('swan-comment-anchor', new api.HighlightClass(...ranges));
  } else {
    api.registry.delete('swan-comment-anchor');
  }
  if (activeRanges.length > 0) {
    api.registry.set('swan-comment-anchor-active', new api.HighlightClass(...activeRanges));
  } else {
    api.registry.delete('swan-comment-anchor-active');
  }
  const draftRange = draftAnchor ? domRangeForAnchor(root, draftAnchor) : null;
  if (draftRange) {
    api.registry.set('swan-comment-draft', new api.HighlightClass(draftRange));
  } else {
    api.registry.delete('swan-comment-draft');
  }
}

export function clearCommentHighlights(): void {
  const api = highlightApi();
  if (!api) return;
  api.registry.delete('swan-comment-anchor');
  api.registry.delete('swan-comment-anchor-active');
  api.registry.delete('swan-comment-draft');
}
