import { Router } from 'express';
import { asyncHandler, validate } from '../../core/http';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { P } from '../../core/permissions';
import * as controller from './controller';
import { closeBranchSchema, createBranchSchema, createLocationSchema, idParamsSchema, locationQuerySchema, pageQuerySchema, updateBranchSchema } from './schema';

export const branchRoutes = Router();
branchRoutes.use(requireAuth);
branchRoutes.get('/', requirePermission(P.branchView), validate({ query: pageQuerySchema }), asyncHandler(controller.listBranches));
branchRoutes.post('/', requirePermission(P.branchManage), validate({ body: createBranchSchema }), asyncHandler(controller.createBranch));
branchRoutes.get('/:id', requirePermission(P.branchView), validate({ params: idParamsSchema }), asyncHandler(controller.getBranch));
branchRoutes.patch(
  '/:id',
  requirePermission(P.branchManage),
  validate({ params: idParamsSchema, body: updateBranchSchema }),
  asyncHandler(controller.updateBranch),
);
branchRoutes.delete('/:id', requirePermission(P.branchManage), validate({ params: idParamsSchema }), asyncHandler(controller.deleteBranch));
branchRoutes.post(
  '/:id/close',
  requirePermission(P.branchManage),
  validate({ params: idParamsSchema, body: closeBranchSchema }),
  asyncHandler(controller.closeBranch),
);

export const locationRoutes = Router();
locationRoutes.use(requireAuth);
locationRoutes.get('/', requirePermission(P.locationView), validate({ query: locationQuerySchema }), asyncHandler(controller.listLocations));
locationRoutes.post('/', requirePermission(P.locationManage), validate({ body: createLocationSchema }), asyncHandler(controller.createLocation));
locationRoutes.get('/:id', requirePermission(P.locationView), validate({ params: idParamsSchema }), asyncHandler(controller.getLocation));
