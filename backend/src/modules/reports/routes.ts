import { Router } from 'express';
import type { Request, Response } from 'express';
import { asyncHandler, requireActor } from '../../core/http';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { assertBranch } from '../../core/scope';
import { overview } from './service';
import type { Actor } from '../../core/types';

export const reportRoutes = Router();
reportRoutes.use(requireAuth);
reportRoutes.get(
  '/overview',
  requirePermission(P.reportView),
  asyncHandler(async (req: Request, res: Response) => {
    const actor = requireActor(req);
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : '';
    const scoped: Actor = branchId
      ? (assertBranch(actor, branchId), { ...actor, scopeType: 'branches', branchIds: [branchId], locationIds: 'all' })
      : actor;
    res.json(await overview(scoped));
  }),
);
