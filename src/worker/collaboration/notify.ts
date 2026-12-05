import { getServerByName } from 'partyserver';

import type { PublicId } from '../../shared/ids';
import type { Env } from '../types';

export async function notifyCollaborationAccessChanged(
  env: Env,
  documentIds: PublicId[],
): Promise<void> {
  const uniqueIds = [...new Set(documentIds)];
  await Promise.all(
    uniqueIds.map(async (documentId) => {
      try {
        const stub = await getServerByName(env.COLLABORATION_ROOMS, documentId, {
          locationHint: 'apac',
        });
        await stub.fetch('https://collaboration.internal/revalidate', { method: 'POST' });
      } catch (error) {
        console.error(`[collaboration] failed to revalidate room ${documentId}:`, error);
      }
    }),
  );
}
