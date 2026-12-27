import { getServerByName } from 'partyserver';

import type { PublicId } from '../../shared/ids';
import type { Env } from '../types';

async function notifyCollaborationRooms(
  env: Env,
  documentIds: PublicId[],
  path: '/revalidate' | '/reset-from-database',
): Promise<void> {
  const uniqueIds = [...new Set(documentIds)];
  await Promise.all(
    uniqueIds.map(async (documentId) => {
      try {
        const stub = await getServerByName(env.COLLABORATION_ROOMS, documentId, {
          locationHint: 'apac',
        });
        await stub.fetch(`https://collaboration.internal${path}`, { method: 'POST' });
      } catch (error) {
        console.error(`[collaboration] failed to ${path.slice(1)} room ${documentId}:`, error);
      }
    }),
  );
}

export async function notifyCollaborationAccessChanged(
  env: Env,
  documentIds: PublicId[],
): Promise<void> {
  await notifyCollaborationRooms(env, documentIds, '/revalidate');
}

export async function notifyCollaborationDocumentReset(
  env: Env,
  documentIds: PublicId[],
): Promise<void> {
  await notifyCollaborationRooms(env, documentIds, '/reset-from-database');
}
