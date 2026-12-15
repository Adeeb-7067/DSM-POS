import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, validate } from '../../core/http';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { objectIdSchema } from '../organization/schema';
import { listBalances, recentMovements } from './service';
import { requireActor } from '../../core/http';
import type { Request, Response } from 'express';

export const inventoryRoutes = Router();
inventoryRoutes.use(requireAuth);
inventoryRoutes.get(
  '/movements',
  requirePermission(P.stockView),
  validate({ query: z.object({ branchId: objectIdSchema.optional() }) }),
  asyncHandler(async (req: Request, res: Response) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    res.json({ items: await recentMovements(requireActor(req), 12, branchId) });
  }),
);
inventoryRoutes.get(
  '/balances',
  requirePermission(P.stockView),
  validate({ query: z.object({ branchId: objectIdSchema.optional() }) }),
  asyncHandler(async (req: Request, res: Response) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    res.json(await listBalances(requireActor(req), branchId));
  }),
);
