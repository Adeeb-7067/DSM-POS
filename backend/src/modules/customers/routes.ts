import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { asyncHandler, requireActor, validate } from '../../core/http';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { createCustomer, listCustomers } from './service';

export const customerRoutes = Router();
customerRoutes.use(requireAuth);
customerRoutes.get(
  '/',
  requirePermission(P.customerView),
  asyncHandler(async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json(await listCustomers(requireActor(req), q));
  }),
);
customerRoutes.post(
  '/',
  requirePermission(P.customerManage),
  validate({
    body: z.object({
      name: z.string().trim().min(1),
      phone: z.preprocess(
        (value) => (typeof value === 'string' ? value.replace(/[\s-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, '') : value),
        z.string().regex(/^[6-9]\d{9}$/, 'Phone must be a 10-digit mobile number.'),
      ).optional(),
      email: z.string().email().optional(),
      gstin: z.string().optional(),
      type: z.enum(['individual', 'business']).optional(),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    res.status(201).json(await createCustomer(requireActor(req), req.body));
  }),
);
