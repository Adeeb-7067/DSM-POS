import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../core/errors';
import { asyncHandler, requireActor, validate } from '../../core/http';
import { withIdempotency } from '../../core/idempotency';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { ensureBranchCash, ensureChart } from '../accounting/service';
import { DeskRecord } from '../desk/model';
import { getInvoice } from '../operations/service';
import { objectIdSchema } from '../organization/schema';
import { assertBranch } from '../../core/scope';
import { getBranch, getLocation } from '../organization/service';
import { Invoice } from '../sales/model';
import { completeBill, quoteBill } from './billing';
import type { Request, Response } from 'express';

const billSchema = z.object({
  locationId: objectIdSchema,
  lines: z.array(z.object({
    stockItemId: objectIdSchema,
    qty: z.number().int().positive(),
    serialUnitId: objectIdSchema.optional(),
  })).min(1),
  discountPaise: z.number().int().nonnegative().optional(),
  payments: z
    .array(
      z.object({
        method: z.enum(['cash', 'upi', 'card', 'bank']),
        amountPaise: z.number().int().positive(),
        reference: z.string().trim().max(40).optional(),
      }),
    )
    .max(4),
  customerPhone: z.string().regex(/^[6-9]\d{9}$/, 'Phone must be a 10-digit mobile number.').optional(),
  customerName: z.string().trim().max(120).optional(),
  customerGstin: z.string().trim().optional(),
  shippingPaise: z.number().int().nonnegative().optional(),
  extraDiscountPaise: z.number().int().nonnegative().optional(),
  couponCode: z.string().trim().max(40).optional(),
  salesperson: z.string().trim().max(80).optional(),
  note: z.string().trim().max(300).optional(),
  approval: z.object({
    pin: z.string().regex(/^\d{4,6}$/),
    reason: z.string().trim().min(3).max(200),
  }).optional(),
});

async function createBill(req: Request, res: Response): Promise<void> {
  const actor = requireActor(req);
  const openShift = await DeskRecord.findOne({ companyId: actor.companyId, kind: 'shift', createdBy: actor.id, status: 'open' });
  if (!openShift) {
    throw new AppError('REGISTER_CLOSED', 'Open your register with the opening cash before billing.', 409);
  }
  const location = await getLocation(actor, req.body.locationId);
  const branch = await getBranch(actor, location.branchId);
  await ensureChart(actor.companyId);
  await ensureBranchCash(actor.companyId, branch.id, branch.code);
  const result = await withIdempotency(req, (session) =>
    completeBill(actor, req.body, session, { ip: req.ip ?? null }),
  );
  res.status(result.status).json(result.body);
}

async function listInvoices(req: Request, res: Response): Promise<void> {
  const actor = requireActor(req);
  const filter: Record<string, unknown> = { companyId: actor.companyId };
  if (typeof req.query.branchId === 'string') {
    assertBranch(actor, req.query.branchId);
    filter.branchId = req.query.branchId;
  } else if (actor.branchIds !== 'all') {
    filter.branchId = { $in: actor.branchIds };
  }
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    const q = req.query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ number: new RegExp(q, 'i') }, { customerName: new RegExp(q, 'i') }, { customerPhone: q }];
  }
  const rows = await Invoice.find(filter).sort({ createdAt: -1 }).limit(100);
  res.json({
    items: rows.map((row) => ({
      id: String(row._id),
      number: row.number,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      totalPaise: row.totalPaise,
      balancePaise: row.balancePaise,
      status: row.status,
      createdAt: row.createdAt,
      branchId: String(row.branchId),
    })),
  });
}

async function invoiceDetail(req: Request, res: Response): Promise<void> {
  res.json(await getInvoice(requireActor(req), req.params.id ?? ''));
}

async function einvoice(req: Request, res: Response): Promise<void> {
  const invoice = await getInvoice(requireActor(req), req.params.id ?? '');
  const lines = invoice.lines as Array<{ name: string; hsn: string; qty: number; unitPricePaise: number; gstRate: number; lineTotalPaise: number }>;
  res.json({
    Version: '1.1',
    TranDtls: { TaxSch: 'GST' },
    DocDtls: { Typ: 'INV', No: invoice.number },
    SellerDtls: { Gstin: invoice.gstin, LglNm: invoice.branchName },
    BuyerDtls: { Gstin: invoice.customerGstin || 'URP', LglNm: invoice.customerName },
    ItemList: lines.map((line, index) => ({
      SlNo: String(index + 1),
      PrdDesc: line.name,
      HsnCd: line.hsn,
      Qty: line.qty,
      UnitPrice: line.unitPricePaise / 100,
      GstRt: line.gstRate,
      TotAmt: line.lineTotalPaise / 100,
    })),
    ValDtls: {
      AssVal: invoice.taxablePaise / 100,
      CgstVal: invoice.cgstPaise / 100,
      SgstVal: invoice.sgstPaise / 100,
      IgstVal: invoice.igstPaise / 100,
      TotInvVal: invoice.totalPaise / 100,
    },
  });
}

export const posBillRoutes = Router();
posBillRoutes.use(requireAuth);
posBillRoutes.post('/quote', requirePermission(P.posBill), validate({ body: billSchema }), asyncHandler(async (req: Request, res: Response) => {
  res.json(await quoteBill(requireActor(req), req.body));
}));
posBillRoutes.post('/bills', requirePermission(P.posBill), validate({ body: billSchema }), asyncHandler(createBill));
posBillRoutes.get('/invoices', requirePermission(P.posBill), asyncHandler(listInvoices));
posBillRoutes.get('/invoices/:id/einvoice', requirePermission(P.posBill), asyncHandler(einvoice));
posBillRoutes.get('/invoices/:id', requirePermission(P.posBill), asyncHandler(invoiceDetail));

export const salesRoutes = Router();
salesRoutes.use(requireAuth);
salesRoutes.get('/invoices', requirePermission(P.invoiceView), asyncHandler(listInvoices));
salesRoutes.get('/invoices/:id/einvoice', requirePermission(P.invoiceView), asyncHandler(einvoice));
salesRoutes.get('/invoices/:id', requirePermission(P.invoiceView), asyncHandler(invoiceDetail));
