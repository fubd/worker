/**
 * D1 单条查询最多支持 100 个绑定参数。IN 查询和批量写入统一按保守上限分块，
 * 给查询里的其他条件参数留出余量。
 */
export const D1_QUERY_CHUNK_SIZE = 90;

export function chunkForD1<T>(items: readonly T[], size = D1_QUERY_CHUNK_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) {
    chunks.push(items.slice(offset, offset + size));
  }
  return chunks;
}
