import { YServer } from 'y-partyserver';
import * as Y from 'yjs';

import { collaborationSeedFromContent } from './seed';

const SNAPSHOT_KEY = 'snapshot';

/**
 * 每篇文档对应一个 Yjs Durable Object。
 * 第一阶段先使用 DO 自带持久化；后续再把最终状态幂等投影到 D1。
 */
export class CollaborationRoom extends YServer {
  static options = {
    hibernate: true,
  };

  static callbackOptions = {
    debounceWait: 1_000,
    debounceMaxWait: 5_000,
    timeout: 5_000,
  };

  async onLoad(): Promise<void> {
    const snapshot = await this.ctx.storage.get<ArrayBuffer>(SNAPSHOT_KEY);
    if (snapshot) {
      Y.applyUpdate(this.document, new Uint8Array(snapshot));
      return;
    }

    const row = await this.env.DB.prepare(
      `SELECT content_json
       FROM documents
       WHERE public_id = ? AND deleted_at IS NULL`,
    )
      .bind(this.name)
      .first<{ content_json: string }>();
    if (!row) return;

    try {
      const content = JSON.parse(row.content_json) as unknown;
      if (!content || typeof content !== 'object' || Array.isArray(content)) return;
      Y.applyUpdate(
        this.document,
        collaborationSeedFromContent(content as Record<string, unknown>),
      );
    } catch (error) {
      console.error(`[collaboration] failed to seed room ${this.name}:`, error);
    }
  }

  async onSave(): Promise<void> {
    await this.ctx.storage.put(SNAPSHOT_KEY, Y.encodeStateAsUpdate(this.document));
  }
}
