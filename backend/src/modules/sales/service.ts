import type { Actor } from '../../core/types';
import { Invoice, type InvoiceDoc } from './model';

function scope(actor: Actor): Record<string, unknown> {
  if (actor.branchIds === 'all') return { companyId: actor.companyId };
  return { companyId: actor.companyId, branchId: { $in: actor.branchIds } };
}

export async function invoicesBetween(actor: Actor, start: Date, end: Date): Promise<InvoiceDoc[]> {
  return Invoice.find({
    ...scope(actor),
    status: { $ne: 'cancelled' },
    createdAt: { $gte: start, $lt: end },
  }).sort({ createdAt: -1 });
}

export async function openReceivables(actor: Actor): Promise<InvoiceDoc[]> {
  return Invoice.find({ ...scope(actor), balancePaise: { $gt: 0 }, status: { $ne: 'cancelled' } });
}
