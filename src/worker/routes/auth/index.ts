import { Hono } from 'hono';

import { oauthRoutes } from './oauth';
import { passwordRoutes } from './password';
import { sessionRoutes } from './session';
import type { AppEnv } from '../../types';

export const authRoutes = new Hono<AppEnv>();

authRoutes.route('/', oauthRoutes);
authRoutes.route('/', sessionRoutes);
authRoutes.route('/', passwordRoutes);
