import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { asyncHandler, requireActor, validate } from '../../core/http';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { readReportQuery } from '../../core/reportScope';
import { idParamsSchema, objectIdSchema } from '../organization/schema';
import * as desk from './service';

const recordBody = z.object({
  kind: z.string().trim().min(2).max(40),
  title: z.string().trim().min(2).max(160),
  status: z.string().trim().max(40).optional(),
  amountPaise: z.number().int().optional(),
  refId: z.string().trim().max(40).optional(),
  branchId: objectIdSchema.optional(),
  data: z.record(z.unknown()).optional(),
});

export const deskRoutes = Router();
deskRoutes.use(requireAuth);

deskRoutes.get('/records', requirePermission(P.branchView), asyncHandler(async (req: Request, res: Response) => {
  const kind = typeof req.query.kind === 'string' ? req.query.kind : '';
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  res.json(await desk.listRecords(requireActor(req), kind, q));
}));

deskRoutes.post('/records', requirePermission(P.branchView), validate({ body: recordBody }), asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(await desk.createRecord(requireActor(req), req.body));
}));

deskRoutes.patch('/records/:id', requirePermission(P.branchView), validate({ params: idParamsSchema, body: z.object({
  title: z.string().trim().min(2).max(160).optional(),
  status: z.string().trim().max(40).optional(),
  amountPaise: z.number().int().optional(),
  data: z.record(z.unknown()).optional(),
}) }), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.updateRecord(requireActor(req), String(req.params.id), req.body));
}));

deskRoutes.get('/shifts/:id', requirePermission(P.posBill), validate({ params: idParamsSchema }), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.shiftSummary(requireActor(req), String(req.params.id)));
}));

deskRoutes.post('/shifts/:id/cash', requirePermission(P.posBill), validate({
  params: idParamsSchema,
  body: z.object({
    direction: z.enum(['in', 'out']),
    amountPaise: z.number().int().positive(),
    reason: z.string().trim().min(3).max(200),
  }),
}), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.addShiftCash(requireActor(req), String(req.params.id), req.body));
}));

deskRoutes.post('/shifts/:id/close', requirePermission(P.posBill), validate({
  params: idParamsSchema,
  body: z.object({
    countedPaise: z.number().int().nonnegative(),
    note: z.string().trim().max(300).optional(),
    approval: z.object({ pin: z.string().regex(/^\d{4,6}$/, 'Manager PIN is 4 to 6 digits.') }).optional(),
  }),
}), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.closeShift(requireActor(req), String(req.params.id), req.body));
}));

deskRoutes.post('/quotes/:id/convert', requirePermission(P.invoiceCreate), validate({ params: idParamsSchema }), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.convertQuote(requireActor(req), String(req.params.id)));
}));

deskRoutes.post('/orders/:id/receive', requirePermission(P.grnCreate), validate({ params: idParamsSchema }), asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(await desk.receiveOrder(requireActor(req), String(req.params.id)));
}));

deskRoutes.post('/supplier-returns', requirePermission(P.grnCreate), validate({ body: z.object({
  supplierId: objectIdSchema,
  locationId: objectIdSchema,
  stockItemId: objectIdSchema,
  qty: z.number().int().positive(),
  reason: z.string().trim().min(3).max(200),
}) }), asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(await desk.returnToSupplier(requireActor(req), req.body));
}));

deskRoutes.post('/invoices/:id/cancel', requirePermission(P.invoiceCancel), validate({
  params: idParamsSchema,
  body: z.object({ reason: z.string().trim().min(3).max(200) }),
}), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.cancelInvoice(requireActor(req), String(req.params.id), req.body.reason));
}));

deskRoutes.post('/notices', requirePermission(P.customerView), validate({ body: z.object({
  channel: z.enum(['email', 'sms']),
  to: z.string().trim().min(3).max(120),
  subject: z.string().trim().max(160),
  body: z.string().trim().max(2000),
  refId: z.string().trim().max(40).optional(),
}) }), asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(await desk.queueNotice(requireActor(req), req.body));
}));

deskRoutes.post('/import/products', requirePermission(P.productManage), validate({ body: z.object({ csv: z.string().min(5).max(200_000) }) }), asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(await desk.importProducts(requireActor(req), req.body.csv));
}));

deskRoutes.get('/export/:kind', requirePermission(P.reportView), asyncHandler(async (req: Request, res: Response) => {
  res.json({ csv: await desk.exportCsv(requireActor(req), String(req.params.kind)) });
}));

deskRoutes.get('/books', requirePermission(P.journalView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.books(requireActor(req), readReportQuery(req.query)));
}));

deskRoutes.get('/reports', requirePermission(P.reportView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.reports(requireActor(req), readReportQuery(req.query)));
}));

deskRoutes.get('/customers/:id', requirePermission(P.customerView), validate({ params: idParamsSchema }), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.customerProfile(requireActor(req), String(req.params.id)));
}));

deskRoutes.patch('/customers/:id', requirePermission(P.customerManage), validate({
  params: idParamsSchema,
  body: z.object({
    name: z.string().trim().min(1).max(120).optional(),
    email: z.string().trim().max(120).optional(),
    customerGroupId: z.string().trim().max(40).optional(),
    billingCity: z.string().trim().max(80).optional(),
  }),
}), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.updateCustomer(requireActor(req), String(req.params.id), req.body));
}));

deskRoutes.get('/dues', requirePermission(P.customerView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.dueCustomers(requireActor(req)));
}));

deskRoutes.get('/backup', requirePermission(P.reportExport), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.backup(requireActor(req)));
}));

deskRoutes.get('/website', requirePermission(P.branchView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.websiteFeed(requireActor(req)));
}));

deskRoutes.get('/categories', requirePermission(P.branchView), asyncHandler(async (req: Request, res: Response) => {
  res.json(await desk.categoryWorth(requireActor(req)));
}));
