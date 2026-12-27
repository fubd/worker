import { Hono } from 'hono';

import { requireAuth } from '../../auth/session';
import { apiWriteRateLimit } from '../../rate-limit';
import type { AppEnv } from '../../types';
import { attachmentRoutes } from '../attachments';
import { collaborationRoutes } from './collaboration';
import { collaborationPresenceRoutes } from '../collaboration-presence';
import { commentRoutes } from './comments';
import { createRoutes } from './create';
import { listRoutes } from './list';
import { memberRoutes } from './members';
import { removeRoutes } from './remove';
import { shareRoutes } from './share';
import { updateRoutes } from './update';
import { versionsRoutes } from './versions';

export const documentRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .use('*', apiWriteRateLimit)
  .route('/', attachmentRoutes)
  .route('/', listRoutes)
  .route('/', collaborationRoutes)
  .route('/', collaborationPresenceRoutes)
  .route('/', commentRoutes)
  .route('/', memberRoutes)
  .route('/', createRoutes)
  .route('/', versionsRoutes)
  .route('/', shareRoutes)
  .route('/', updateRoutes)
  .route('/', removeRoutes);
