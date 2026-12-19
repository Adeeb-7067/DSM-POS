import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { asyncHandler, requireActor, validate } from '../../core/http';
import { withIdempotency } from '../../core/idempotency';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { readReportQuery } from '../../core/reportScope';
import { idParamsSchema, objectIdSchema } from '../organization/schema';
import * as fulfillment from './fulfillment';
import * as ops from './service';

const lineQty = z.object({ stockItemId: objectIdSchema, qty: z.number().int().positive() });

export const operationRoutes = Router();
operationRoutes.use(requireAuth);

operationRoutes.get('/suppliers', requirePermission(P.poView), asyncHandler(async (_req: Request, res: Response) => {
  res.json(await ops.listSuppliers(requireActor(_req)));
}));
operationRoutes.post(
  '/suppliers',
  requirePermission(P.poCreate),
  validate({ body: z.object({ name: z.string().trim().min(2).max(120), phone: z.string().trim().max(15).optional(), gstin: z.string().trim().max(15).optional(), city: z.string().trim().max(80).optional() }) }),
  asyncHandler(async (req: Request, res: Response) => {
    res.status(201).json(await ops.createSupplier(requireActor(req), req.body));
  }),
);
operationRoutes.get('/receipts', requirePermission(P.poView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await ops.listReceipts(requireActor(req)));
}));
operationRoutes.post(
  '/receipts',
  requirePermission(P.grnCreate),
  validate({
    body: z.object({
      locationId: objectIdSchema,
      supplierId: objectIdSchema,
      supplierBill: z.string().trim().max(40).optional(),
      lines: z.array(z.object({ stockItemId: objectIdSchema, qty: z.number().int().positive(), unitCostPaise: z.number().int().nonnegative() })).min(1),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await withIdempotency(req, async (session) => ({ status: 201, body: await ops.receiveGoods(requireActor(req), req.body, session) }));
    res.status(result.status).json(result.body);
  }),
);

operationRoutes.post(
  '/adjustments',
  requirePermission(P.adjustmentCreate),
  validate({
    body: z.object({
      locationId: objectIdSchema,
      stockItemId: objectIdSchema,
      qtyChange: z.number().int(),
      reason: z.string().trim().min(3).max(200),
      damaged: z.boolean().optional(),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    res.json(await ops.adjustStock(requireActor(req), req.body));
  }),
);

operationRoutes.get('/transfers', requirePermission(P.transferView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await ops.listTransfers(requireActor(req)));
}));
operationRoutes.post(
  '/transfers',
  requirePermission(P.transferCreate),
  validate({ body: z.object({ fromLocationId: objectIdSchema, toLocationId: objectIdSchema, lines: z.array(lineQty).min(1) }) }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await withIdempotency(req, async (session) => ({ status: 201, body: await ops.dispatchTransfer(requireActor(req), req.body, session) }));
    res.status(result.status).json(result.body);
  }),
);
operationRoutes.post(
  '/transfers/:id/receive',
  requirePermission(P.transferCreate),
  validate({ params: idParamsSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    res.json(await ops.receiveTransfer(requireActor(req), req.params.id ?? ''));
  }),
);

operationRoutes.post(
  '/returns',
  requirePermission(P.posReturn),
  validate({
    body: z.object({
      invoiceId: objectIdSchema,
      reason: z.string().trim().min(3).max(200),
      lines: z.array(lineQty).min(1),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await withIdempotency(req, async (session) => ({ status: 201, body: await ops.returnSale(requireActor(req), req.body, session) }));
    res.status(result.status).json(result.body);
  }),
);
operationRoutes.post(
  '/exchanges',
  requirePermission(P.posReturn),
  validate({
    body: z.object({
      invoiceId: objectIdSchema,
      locationId: objectIdSchema,
      reason: z.string().trim().min(3).max(200),
      lines: z.array(lineQty).min(1),
      newLines: z.array(z.object({ stockItemId: objectIdSchema, qty: z.number().int().positive() })).min(1),
      method: z.enum(['cash', 'upi', 'card', 'bank']),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await withIdempotency(req, async (session) => ({
      status: 201,
      body: await ops.exchangeSale(requireActor(req), req.body, session),
    }));
    res.status(result.status).json(result.body);
  }),
);
operationRoutes.post(
  '/invoices/:id/collect',
  requirePermission(P.posBill),
  validate({
    params: idParamsSchema,
    body: z.object({
      method: z.enum(['cash', 'upi', 'card', 'wallet']),
      amountPaise: z.number().int().positive(),
      reference: z.string().trim().max(40).optional(),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await withIdempotency(req, async (session) => ({ status: 200, body: await ops.collectDue(requireActor(req), req.params.id ?? '', req.body, session) }));
    res.status(result.status).json(result.body);
  }),
);

operationRoutes.get('/holds', requirePermission(P.posBill), asyncHandler(async (req: Request, res: Response) => {
  res.json(await ops.listHolds(requireActor(req)));
}));
operationRoutes.post(
  '/holds',
  requirePermission(P.posBill),
  validate({ body: z.object({ label: z.string().trim().max(80).optional(), payload: z.unknown() }) }),
  asyncHandler(async (req: Request, res: Response) => {
    res.status(201).json(await ops.saveHold(requireActor(req), req.body.label ?? 'Held bill', req.body.payload));
  }),
);
operationRoutes.post(
  '/holds/:id/recall',
  requirePermission(P.posBill),
  validate({ params: idParamsSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    res.json(await ops.takeHold(requireActor(req), req.params.id ?? ''));
  }),
);

operationRoutes.get('/reports/sales', requirePermission(P.reportView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await ops.salesReport(requireActor(req), readReportQuery(req.query)));
}));
operationRoutes.get('/reports/stock', requirePermission(P.reportView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await ops.stockReport(requireActor(req), readReportQuery(req.query).branchId));
}));
operationRoutes.get('/journals', requirePermission(P.journalView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await ops.listJournals(requireActor(req)));
}));
operationRoutes.get('/audit', requirePermission(P.auditView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await ops.listAudit(requireActor(req)));
}));
operationRoutes.get('/search', asyncHandler(async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  res.json(await ops.searchAll(requireActor(req), q));
}));
operationRoutes.get(
  '/customers/:id/history',
  requirePermission(P.customerView),
  validate({ params: idParamsSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    res.json(await ops.customerHistory(requireActor(req), req.params.id ?? ''));
  }),
);

operationRoutes.get('/warehouse-orders', requirePermission(P.transferView), asyncHandler(async (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  res.json(await fulfillment.listWarehouseOrders(requireActor(req), status));
}));
operationRoutes.post(
  '/warehouse-orders',
  requirePermission(P.transferCreate),
  validate({
    body: z.object({
      locationId: objectIdSchema,
      externalRef: z.string().trim().max(80).optional(),
      customerName: z.string().trim().max(120).optional(),
      customerPhone: z.string().trim().max(15).optional(),
      channel: z.enum(['walk_in', 'website', 'phone', 'bulk']).optional(),
      note: z.string().trim().max(400).optional(),
      lines: z.array(z.object({ stockItemId: objectIdSchema, qty: z.number().int().positive() })).min(1),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    res.status(201).json(await fulfillment.createWarehouseOrder(requireActor(req), req.body));
  }),
);
operationRoutes.post(
  '/warehouse-orders/:id/transition',
  requirePermission(P.transferCreate),
  validate({
    params: idParamsSchema,
    body: z.object({
      status: z.enum(['open', 'picking', 'packed', 'shipped', 'picked_up', 'cancelled']),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    res.json(await fulfillment.transitionWarehouseOrder(requireActor(req), req.params.id ?? '', req.body.status));
  }),
);

operationRoutes.post(
  '/stock-take',
  requirePermission(P.countManage),
  validate({
    body: z.object({
      locationId: objectIdSchema,
      reason: z.string().trim().max(200).optional(),
      lines: z.array(z.object({ stockItemId: objectIdSchema, countedQty: z.number().int().nonnegative() })).min(1),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    res.json(await fulfillment.stockTake(requireActor(req), req.body));
  }),
);

operationRoutes.patch(
  '/stock-items/:id/kit',
  requirePermission(P.productManage),
  validate({
    params: idParamsSchema,
    body: z.object({
      components: z.array(z.object({ stockItemId: objectIdSchema, qty: z.number().int().positive() })),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    res.json(await fulfillment.setKitComponents(requireActor(req), req.params.id ?? '', req.body.components));
  }),
);
