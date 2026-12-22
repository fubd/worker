import { Database } from 'bun:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';

const MIGRATION_0042 = '0042_simplify_document_comments.sql';
const MIGRATION_0043 = '0043_document_comment_anchors_replies.sql';

function applyMigration(database: Database, name: string) {
  const migrations = new URL('../../migrations/', import.meta.url);
  database.exec(readFileSync(new URL(name, migrations), 'utf8'));
}

describe('评论精简迁移', () => {
  test('清空旧评论与评论通知，重建为只含普通评论字段的干净表', () => {
    const database = new Database(':memory:');
    const migrations = new URL('../../migrations/', import.meta.url);
    for (const name of readdirSync(migrations)
      .filter((file) => file.endsWith('.sql') && file < MIGRATION_0042)
      .sort()) {
      applyMigration(database, name);
    }

    database
      .query(
        `INSERT INTO document_comments
           (public_id, document_id, author_id, body_json, body_text, status, kind, quote_text, anchor_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('legacy-comment', 1, 1, '{}', '旧建议', 'resolved', 'suggestion', '原句片段', '{}');
    database
      .query(
        `INSERT INTO notifications
           (public_id, recipient_user_id, actor_user_id, type, document_id, folder_id, comment_id,
            payload_json, dedupe_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('comment-notification', 1, 2, 'comment', 1, null, 1, '{}', 'comment:1');
    database
      .query(
        `INSERT INTO notifications
           (public_id, recipient_user_id, actor_user_id, type, document_id, folder_id, comment_id,
            payload_json, dedupe_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('invite-notification', 1, 2, 'invite', 1, null, null, '{}', 'invite:1');

    applyMigration(database, MIGRATION_0042);
    applyMigration(database, MIGRATION_0043);

    expect(database.query('SELECT COUNT(*) AS count FROM document_comments').get()).toEqual({
      count: 0,
    });
    expect(database.query('SELECT type FROM notifications ORDER BY type').all()).toEqual([
      { type: 'invite' },
    ]);
    expect(
      database
        .query('PRAGMA table_info(document_comments)')
        .all()
        .map((column) => (column as { name: string }).name),
    ).toEqual([
      'id',
      'public_id',
      'document_id',
      'author_id',
      'body_json',
      'body_text',
      'created_at',
      'updated_at',
      'deleted_at',
      'anchor_json',
      'parent_comment_id',
    ]);

    const inserted = database
      .query(
        `INSERT INTO document_comments (public_id, document_id, author_id, body_json, body_text)
         VALUES (?, ?, ?, ?, ?)
         RETURNING public_id, body_text, created_at, updated_at, deleted_at`,
      )
      .get('plain-comment', 1, 1, '{}', '新的普通评论');
    expect(inserted).toMatchObject({
      public_id: 'plain-comment',
      body_text: '新的普通评论',
      deleted_at: null,
    });
    expect((inserted as { created_at: string }).created_at).toBeTruthy();
    expect((inserted as { updated_at: string }).updated_at).toBeTruthy();
  });
});
