import { YServer } from 'y-partyserver';
import * as Y from 'yjs';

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
    if (snapshot) Y.applyUpdate(this.document, new Uint8Array(snapshot));
  }

  async onSave(): Promise<void> {
    await this.ctx.storage.put(SNAPSHOT_KEY, Y.encodeStateAsUpdate(this.document));
  }
}
