import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, validate } from '../../core/http';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { objectIdSchema } from '../organization/schema';
import * as controller from './controller';

const resolveSchema = z.object({
  code: z.string().trim().min(1),
  locationId: objectIdSchema,
});

export const identifierRoutes = Router();
identifierRoutes.use(requireAuth);
identifierRoutes.post('/resolve', requirePermission(P.productView), validate({ body: resolveSchema }), asyncHandler(controller.resolve));
identifierRoutes.post(
  '/stock-items/:stockItemId/replace',
  requirePermission(P.identifierReplace),
  validate({ params: z.object({ stockItemId: objectIdSchema }) }),
  asyncHandler(controller.replace),
);
