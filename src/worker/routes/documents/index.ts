import { Hono } from 'hono';

import { requireAuth } from '../../auth/session';
import type { AppEnv } from '../../types';
import { createRoutes } from './create';
import { listRoutes } from './list';
import { removeRoutes } from './remove';
import { shareRoutes } from './share';
import { updateRoutes } from './update';
import { versionsRoutes } from './versions';

export const documentRoutes = new Hono<AppEnv>()
  .use('*', requireAuth)
  .route('/', listRoutes)
  .route('/', createRoutes)
  .route('/', versionsRoutes)
  .route('/', shareRoutes)
  .route('/', updateRoutes)
  .route('/', removeRoutes);
