import { Hono } from 'hono';

import type { AppEnv } from '../../types';
import { createRoutes } from './create';
import { listRoutes } from './list';
import { removeRoutes } from './remove';
import { shareRoutes } from './share';
import { updateRoutes } from './update';
import { versionsRoutes } from './versions';

export const documentRoutes = new Hono<AppEnv>()
  .route('/', listRoutes)
  .route('/', createRoutes)
  .route('/', versionsRoutes)
  .route('/', shareRoutes)
  .route('/', updateRoutes)
  .route('/', removeRoutes);
