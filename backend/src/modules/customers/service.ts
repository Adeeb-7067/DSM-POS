import type { ClientSession } from 'mongoose';
import { AppError } from '../../core/errors';
import { validateGstin, GST_STATES } from '../../core/gstin';
import type { Actor } from '../../core/types';
import { Customer, type CustomerDoc } from './model';

export function presentCustomer(doc: CustomerDoc) {
  return {
    id: String(doc._id),
    type: doc.type,
    name: doc.name,
    phone: doc.phone ?? null,
    email: doc.email,
    gstin: doc.gstin,
    stateCode: doc.stateCode,
    state: GST_STATES[doc.stateCode] ?? '',
    customerGroupId: doc.customerGroupId,
    creditLimitPaise: doc.creditLimitPaise,
  };
}

export async function findByPhone(actor: Actor, phone: string) {
  const doc = await Customer.findOne({ companyId: actor.companyId, phone });
  return doc ? presentCustomer(doc) : null;
}

export async function upsertByPhone(
  actor: Actor,
  input: { phone: string; name?: string; gstin?: string },
  session?: ClientSession,
): Promise<CustomerDoc> {
  const existing = await Customer.findOne({ companyId: actor.companyId, phone: input.phone }).session(session ?? null);
  if (existing) return existing;
  let gstin = '';
  let stateCode = '';
  if (input.gstin) {
    gstin = validateGstin(input.gstin);
    stateCode = gstin.slice(0, 2);
  }
  const [doc] = await Customer.create([
    {
      companyId: actor.companyId,
      type: gstin ? 'business' : 'individual',
      name: input.name?.trim() || 'Unnamed customer',
      phone: input.phone,
      gstin,
      stateCode,
      createdBy: actor.id,
    },
  ], { session });
  if (!doc) throw new AppError('INTERNAL', 'Could not save the customer.', 500);
  return doc;
}

export async function listCustomers(actor: Actor, q?: string) {
  const filter: Record<string, unknown> = { companyId: actor.companyId };
  if (q?.trim()) {
    const text = q.trim();
    filter.$or = [{ name: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }, { phone: text }, { gstin: text.toUpperCase() }];
  }
  const rows = await Customer.find(filter).sort({ name: 1 }).limit(50);
  return { items: rows.map(presentCustomer) };
}

export async function createCustomer(
  actor: Actor,
  input: { name: string; phone?: string; email?: string; gstin?: string; type?: 'individual' | 'business' },
) {
  let gstin = '';
  let stateCode = '';
  if (input.gstin) {
    gstin = validateGstin(input.gstin);
    stateCode = gstin.slice(0, 2);
  }
  const [doc] = await Customer.create([
    {
      companyId: actor.companyId,
      type: input.type ?? (gstin ? 'business' : 'individual'),
      name: input.name,
      phone: input.phone,
      email: input.email ?? '',
      gstin,
      stateCode,
      createdBy: actor.id,
    },
  ]);
  if (!doc) throw new AppError('INTERNAL', 'Could not save the customer.', 500);
  return presentCustomer(doc);
}
