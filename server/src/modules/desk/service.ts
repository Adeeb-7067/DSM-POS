import mongoose from 'mongoose';
import { writeAudit } from '../../core/audit';
import { AppError } from '../../core/errors';
import { P, type Permission } from '../../core/permissions';
import { withTxn } from '../../core/txn';
import type { Actor } from '../../core/types';
import { assertBranch } from '../../core/scope';
import { istDate } from '../../core/time';
import { Account, JournalEntry } from '../accounting/model';
import { accountId, ensureBranchCash, ensureChart, postJournal } from '../accounting/service';
import { Branch } from '../organization/model';
import { Customer } from '../customers/model';
import { post } from '../inventory/service';
import { expandedCostLines } from '../operations/fulfillment';
import { releaseSerialUnit } from '../identifiers/service';
import { getBranch, getLocation } from '../organization/service';
import { completeBill } from '../pos/billing';
import { createProduct, listProducts } from '../products/service';
import { Product, StockItem } from '../products/model';
import { Invoice } from '../sales/model';
import { CreditNote, GoodsReceipt, Supplier } from '../operations/model';
import { receiveGoods } from '../operations/service';
import { DeskRecord, type DeskDoc } from './model';

/** Kinds the desk UI or server helpers actually create. */
export const KINDS = [
  'quote', 'subscription', 'purchaseOrder', 'supplierReturn', 'customerGroup', 'ticket', 'project', 'todo',
  'promo', 'shift', 'expense', 'income', 'transfer', 'attendance', 'holiday', 'department', 'salary', 'payroll',
  'note', 'event', 'document', 'message', 'task', 'setting', 'bankAccount', 'printer', 'notice', 'wallet',
  'approval', 'website', 'unit', 'priceList', 'customField',
] as const;

export type DeskKind = (typeof KINDS)[number];

const RECORD_WRITE: Partial<Record<DeskKind, Permission>> = {
  expense: P.journalManage,
  income: P.journalManage,
  bankAccount: P.journalManage,
  transfer: P.journalManage,
  wallet: P.customerManage,
  promo: P.invoiceCreate,
  quote: P.invoiceCreate,
  purchaseOrder: P.poCreate,
  supplierReturn: P.grnCreate,
  customerGroup: P.customerManage,
  ticket: P.customerManage,
  notice: P.customerView,
  website: P.websiteManage,
};

function assertCanWriteRecord(actor: Actor, kind: string): void {
  if (kind === 'shift') {
    if (actor.permissions.has(P.shiftManage) || actor.permissions.has(P.posBill)) return;
    throw new AppError('FORBIDDEN', 'You do not have permission to change this desk record.', 403);
  }
  const needed = RECORD_WRITE[kind as DeskKind] ?? P.branchManage;
  if (!actor.permissions.has(needed)) {
    throw new AppError('FORBIDDEN', 'You do not have permission to change this desk record.', 403);
  }
}

function view(row: DeskDoc) {
  return {
    id: String(row._id),
    kind: row.kind,
    title: row.title,
    status: row.status,
    amountPaise: row.amountPaise,
    refId: row.refId,
    data: row.data ?? {},
    branchId: row.branchId ? String(row.branchId) : null,
    createdAt: row.createdAt,
  };
}

export async function listRecords(actor: Actor, kind: string, q?: string) {
  const filter: Record<string, unknown> = { companyId: actor.companyId, kind };
  if (actor.branchIds !== 'all') filter.$or = [{ branchId: null }, { branchId: { $in: actor.branchIds } }];
  if (q?.trim()) filter.title = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const rows = await DeskRecord.find(filter).sort({ createdAt: -1 }).limit(200);
  return { items: rows.map(view) };
}

export async function createRecord(
  actor: Actor,
  input: { kind: string; title: string; status?: string; amountPaise?: number; refId?: string; branchId?: string; data?: Record<string, unknown> },
) {
  if (!KINDS.includes(input.kind as DeskKind)) throw new AppError('VALIDATION', 'That record type is not supported.', 400);
  assertCanWriteRecord(actor, input.kind);
  if (input.branchId) assertBranch(actor, input.branchId);
  const title = input.kind === 'promo' ? input.title.trim().toUpperCase() : input.title.trim();
  if (title.length < 2) throw new AppError('VALIDATION', 'Give this record a name of at least 2 characters.', 400);
  if (input.kind === 'promo') {
    const exists = await DeskRecord.findOne({ companyId: actor.companyId, kind: 'promo', title });
    if (exists) throw new AppError('DUPLICATE', 'That promo code is already saved.', 409);
  }
  if (input.kind === 'wallet' && (!Number.isInteger(input.amountPaise) || (input.amountPaise ?? 0) < 1 || !input.refId)) {
    throw new AppError('VALIDATION', 'A wallet entry needs a customer and an amount of at least ₹0.01.', 400);
  }
  if (input.kind === 'shift' && input.status !== 'closed') {
    const open = await DeskRecord.findOne({ companyId: actor.companyId, kind: 'shift', createdBy: actor.id, status: 'open' });
    if (open) throw new AppError('CONFLICT', 'Close the open register before opening another.', 409);
  }
  const data = { ...(input.data ?? {}) };
  if (input.kind === 'attendance') {
    const today = istDate();
    const day = `${today.year}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`;
    data.day = day;
    const marked = await DeskRecord.findOne({ companyId: actor.companyId, kind: 'attendance', title, 'data.day': day });
    if (marked) throw new AppError('CONFLICT', 'This person is already marked for today.', 409);
  }
  const [row] = await DeskRecord.create([{
    companyId: actor.companyId,
    branchId: input.branchId ?? null,
    kind: input.kind,
    title,
    status: input.status ?? (input.kind === 'shift' ? 'open' : 'open'),
    amountPaise: input.amountPaise ?? 0,
    refId: input.refId ?? '',
    data,
    createdBy: actor.id,
  }]);
  if (!row) throw new AppError('INTERNAL', 'Could not save that record.', 500);
  if (input.kind === 'wallet' && input.refId) {
    const amount = input.amountPaise ?? 0;
    const updated = await Customer.updateOne(
      { _id: input.refId, companyId: actor.companyId },
      { $inc: { walletPaise: amount } },
    );
    if (updated.matchedCount !== 1) {
      await DeskRecord.deleteOne({ _id: row._id });
      throw new AppError('NOT_FOUND', 'That customer does not exist.', 404);
    }
  }
  if ((input.kind === 'expense' || input.kind === 'income') && (input.amountPaise ?? 0) > 0) {
    try {
      await postDeskMoney(actor, row, input.kind);
    } catch (err) {
      await DeskRecord.deleteOne({ _id: row._id });
      throw err;
    }
  }
  await writeAudit({
    companyId: actor.companyId,
    userId: actor.id,
    actorName: actor.name,
    role: actor.roleNames.join(', '),
    action: 'create',
    entity: input.kind,
    entityId: String(row._id),
    after: { title },
  });
  return view(row);
}

export async function updateRecord(actor: Actor, id: string, input: { title?: string; status?: string; amountPaise?: number; data?: Record<string, unknown> }) {
  const row = await DeskRecord.findOne({ _id: id, companyId: actor.companyId });
  if (!row) throw new AppError('NOT_FOUND', 'That record does not exist.', 404);
  assertCanWriteRecord(actor, row.kind);
  if (input.title) row.title = input.title.trim();
  if (input.status) row.status = input.status;
  if (input.amountPaise != null) row.amountPaise = input.amountPaise;
  if (input.data) row.data = { ...(row.data ?? {}), ...input.data };
  await row.save();
  return view(row);
}

export async function convertQuote(actor: Actor, id: string) {
  const row = await DeskRecord.findOne({ _id: id, companyId: actor.companyId, kind: 'quote' });
  if (!row) throw new AppError('NOT_FOUND', 'That quote does not exist.', 404);
  if (row.status === 'converted') throw new AppError('CONFLICT', 'This quote is already converted.', 409);
  const data = row.data ?? {};
  const locationId = String(data.locationId ?? '');
  const lines = Array.isArray(data.lines) ? data.lines as Array<{ stockItemId: string; qty: number }> : [];
  const phone = String(data.phone ?? '');
  if (!locationId || lines.length === 0) throw new AppError('VALIDATION', 'A quote needs a location and at least one item before it can become a bill.', 400);
  if (!/^[6-9]\d{9}$/.test(phone)) throw new AppError('VALIDATION', 'Add the customer phone before converting this quote.', 400);
  const location = await getLocation(actor, locationId);
  const branch = await getBranch(actor, location.branchId);
  await ensureChart(actor.companyId);
  await ensureBranchCash(actor.companyId, branch.id, branch.code);
  const result = await withTxn(async (session) => {
    const claimed = await DeskRecord.updateOne(
      { _id: row._id, companyId: actor.companyId, kind: 'quote', status: { $ne: 'converted' } },
      { $set: { status: 'converted' } },
      { session },
    );
    if (claimed.modifiedCount !== 1) throw new AppError('CONFLICT', 'This quote is already converted.', 409);
    const bill = await completeBill(actor, {
      locationId,
      lines,
      payments: [],
      customerPhone: phone,
      customerName: String(data.customerName ?? row.title),
    }, session, { ip: null });
    await DeskRecord.updateOne({ _id: row._id }, { $set: { refId: String(bill.body.id ?? '') } }, { session });
    return bill;
  });
  row.status = 'converted';
  row.refId = String(result.body.id ?? '');
  return { quote: view(row), invoice: result.body };
}

export async function receiveOrder(actor: Actor, id: string) {
  const row = await DeskRecord.findOne({ _id: id, companyId: actor.companyId, kind: 'purchaseOrder' });
  if (!row) throw new AppError('NOT_FOUND', 'That purchase order does not exist.', 404);
  if (row.status === 'received') throw new AppError('CONFLICT', 'This purchase order is already received.', 409);
  const previous = row.status;
  const claimed = await DeskRecord.updateOne(
    { _id: row._id, companyId: actor.companyId, kind: 'purchaseOrder', status: { $ne: 'received' } },
    { $set: { status: 'received', refId: 'pending' } },
  );
  if (claimed.modifiedCount !== 1) throw new AppError('CONFLICT', 'This purchase order is already received.', 409);
  const data = row.data ?? {};
  try {
    const receipt = await receiveGoods(actor, {
      locationId: String(data.locationId ?? ''),
      supplierId: String(data.supplierId ?? ''),
      supplierBill: row.title,
      lines: Array.isArray(data.lines) ? data.lines as Array<{ stockItemId: string; qty: number; unitCostPaise: number }> : [],
    });
    await DeskRecord.updateOne({ _id: row._id }, { $set: { refId: receipt.id } });
    row.status = 'received';
    row.refId = receipt.id;
    return { order: view(row), receipt };
  } catch (err) {
    // shortcut: a crash after this mark and before the receipt commits leaves the order received with refId pending, receive it again from Purchases.
    await DeskRecord.updateOne({ _id: row._id, refId: 'pending' }, { $set: { status: previous, refId: '' } });
    throw err;
  }
}

export async function returnToSupplier(actor: Actor, input: { supplierId: string; locationId: string; stockItemId: string; qty: number; reason: string }) {
  if (!Number.isInteger(input.qty) || input.qty < 1) throw new AppError('VALIDATION', 'Return quantity must be at least 1.', 400);
  const supplier = await Supplier.findOne({ _id: input.supplierId, companyId: actor.companyId });
  if (!supplier) throw new AppError('NOT_FOUND', 'Choose a supplier first.', 404);
  const location = await getLocation(actor, input.locationId);
  const branch = await getBranch(actor, location.branchId);
  const item = await StockItem.findOne({ _id: input.stockItemId, companyId: actor.companyId });
  if (!item) throw new AppError('NOT_FOUND', 'That item does not exist.', 404);
  const parts = await expandedCostLines(actor.companyId, branch.id, [{ stockItemId: String(item._id), qty: input.qty }]);
  const taxable = parts.reduce((sum, part) => sum + part.unitCostPaise * part.qty, 0);
  let tax = 0;
  for (const part of parts) {
    const partItem = await StockItem.findOne({ _id: part.stockItemId, companyId: actor.companyId });
    const product = partItem ? await Product.findOne({ _id: partItem.productId, companyId: actor.companyId }) : null;
    tax += Math.round((part.unitCostPaise * part.qty * (product?.gstRatePercent ?? 0)) / 100);
  }
  const supplierGstin = String(supplier.gstin ?? '');
  const intra = supplierGstin.length < 2 || supplierGstin.slice(0, 2) === branch.stateCode;
  const cgst = intra ? Math.floor(tax / 2) : 0;
  const sgst = intra ? tax - cgst : 0;
  const igst = intra ? 0 : tax;
  await ensureChart(actor.companyId);
  const recordId = new mongoose.Types.ObjectId();
  const record = await withTxn(async (session) => {
    await post(parts.map((part) => ({
      companyId: actor.companyId,
      stockItemId: part.stockItemId,
      locationId: location.id,
      branchId: branch.id,
      qtyChange: -part.qty,
      bucket: 'onHand' as const,
      movementType: 'supplier_return',
      userId: actor.id,
      reason: input.reason,
      refType: 'supplierReturn',
      refId: String(supplier._id),
    })), session);
    if (taxable + tax > 0) {
      const narration = `${supplier.name} return`;
      const journal = [
        { accountId: await accountId(actor.companyId, 'SUPPLIERS', session), debitPaise: taxable + tax, creditPaise: 0, narration },
        { accountId: await accountId(actor.companyId, 'INVENTORY', session), debitPaise: 0, creditPaise: taxable, narration },
      ];
      if (cgst) journal.push({ accountId: await accountId(actor.companyId, 'IN_CGST', session), debitPaise: 0, creditPaise: cgst, narration });
      if (sgst) journal.push({ accountId: await accountId(actor.companyId, 'IN_SGST', session), debitPaise: 0, creditPaise: sgst, narration });
      if (igst) journal.push({ accountId: await accountId(actor.companyId, 'IN_IGST', session), debitPaise: 0, creditPaise: igst, narration });
      await postJournal({
        companyId: actor.companyId,
        branchId: branch.id,
        sourceType: 'supplierReturn',
        sourceId: String(recordId),
        date: new Date(),
        lines: journal,
      }, session);
    }
    const [row] = await DeskRecord.create([{
      _id: recordId,
      companyId: actor.companyId,
      branchId: branch.id,
      kind: 'supplierReturn',
      title: `${supplier.name} · ${item.sku}`,
      status: 'posted',
      amountPaise: taxable,
      refId: String(supplier._id),
      data: { stockItemId: String(item._id), qty: input.qty, reason: input.reason, locationId: location.id },
      createdBy: actor.id,
    }], { session });
    return row;
  });
  if (!record) throw new AppError('INTERNAL', 'Could not save the supplier return.', 500);
  return view(record);
}

export async function cancelInvoice(actor: Actor, id: string, reason: string) {
  const invoice = await Invoice.findOne({ _id: id, companyId: actor.companyId });
  if (!invoice) throw new AppError('NOT_FOUND', 'That invoice does not exist.', 404);
  assertBranch(actor, String(invoice.branchId));
  if (invoice.status === 'cancelled') throw new AppError('CONFLICT', 'This invoice is already cancelled.', 409);
  if (invoice.lines.some((line) => (line.returnedQty ?? 0) > 0)) {
    throw new AppError('CONFLICT', 'Return the remaining items first, or cancel only an invoice with no returns.', 409);
  }
  await withTxn(async (session) => {
    for (const line of invoice.lines) {
      if (line.serialUnitId) await releaseSerialUnit(line.serialUnitId, actor.companyId, session);
    }
    const restored = await expandedCostLines(
      actor.companyId,
      String(invoice.branchId),
      invoice.lines.map((line) => ({ stockItemId: line.stockItemId, qty: line.qty, unitCostPaise: line.unitCostPaise })),
    );
    await post(restored.map((line) => ({
      companyId: actor.companyId,
      stockItemId: line.stockItemId,
      locationId: String(invoice.locationId),
      branchId: String(invoice.branchId),
      qtyChange: line.qty,
      bucket: 'onHand' as const,
      movementType: 'cancel',
      unitCostPaise: line.unitCostPaise,
      userId: actor.id,
      reason: reason || `Cancel ${invoice.number}`,
      refType: 'invoice',
      refId: String(invoice._id),
      refNumber: invoice.number,
    })), session);
    invoice.status = 'cancelled';
    invoice.balancePaise = 0;
    await invoice.save({ session });
    const original = await JournalEntry.findOne({ companyId: actor.companyId, sourceType: 'invoice', sourceId: String(invoice._id) }).session(session);
    if (original) {
      await postJournal({
        companyId: actor.companyId,
        branchId: String(invoice.branchId),
        sourceType: 'invoice-cancel',
        sourceId: String(invoice._id),
        date: new Date(),
        lines: (original.lines as Array<{ accountId: unknown; debitPaise: number; creditPaise: number }>).map((line) => ({
          accountId: String(line.accountId),
          debitPaise: line.creditPaise,
          creditPaise: line.debitPaise,
          narration: `Cancel ${invoice.number}`,
        })),
      }, session);
    }
  });
  return { id: String(invoice._id), number: invoice.number, status: invoice.status };
}

export async function queueNotice(actor: Actor, input: { channel: 'email' | 'sms'; to: string; subject: string; body: string; refId?: string }) {
  if (!input.to.trim()) throw new AppError('VALIDATION', 'Enter who should receive this message.', 400);
  return createRecord(actor, {
    kind: 'notice',
    title: input.subject.trim() || input.channel,
    status: 'queued',
    refId: input.refId ?? '',
    data: { channel: input.channel, to: input.to.trim(), body: input.body, delivery: 'Queued locally. No mail or SMS provider is connected.' },
  });
}

export async function importProducts(actor: Actor, csv: string) {
  const lines = csv.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) throw new AppError('VALIDATION', 'Paste a header row and at least one product.', 400);
  const created = [];
  for (const line of lines.slice(1)) {
    const [name, sku, hsn, gst, mrp, price] = line.split(',').map((part) => part.trim());
    if (!name || !sku) continue;
    const gstRate = Number(gst);
    if (![0, 5, 12, 18, 28].includes(gstRate)) throw new AppError('VALIDATION', `${sku}: GST must be 0, 5, 12, 18, or 28.`, 400);
    const mrpPaise = Math.round(Number(mrp) * 100);
    const sellingPricePaise = Math.round(Number(price) * 100);
    created.push(await createProduct(actor, {
      name,
      sku,
      hsn: hsn || '85423100',
      gstRatePercent: gstRate as 0 | 5 | 12 | 18 | 28,
      mrpPaise,
      sellingPricePaise,
    }, { ip: null }));
  }
  return { created: created.length };
}

export async function exportCsv(actor: Actor, kind: string) {
  if (kind === 'products') {
    const page = await listProducts(actor, { limit: 500 });
    const rows = ['name,sku,hsn,gst,price'];
    for (const product of page.items) {
      for (const item of product.stockItems) rows.push([product.name, item.sku, product.hsn, product.gstRatePercent, (item.sellingPricePaise / 100).toFixed(2)].join(','));
    }
    return rows.join('\n');
  }
  if (kind === 'customers') {
    const rows = await Customer.find({ companyId: actor.companyId }).sort({ name: 1 }).limit(2000);
    return ['name,phone,email,gstin', ...rows.map((row) => [row.name, row.phone ?? '', row.email, row.gstin].join(','))].join('\n');
  }
  if (kind === 'tax') {
    const filter: Record<string, unknown> = { companyId: actor.companyId, status: { $ne: 'cancelled' } };
    if (actor.branchIds !== 'all') filter.branchId = { $in: actor.branchIds };
    const invoices = await Invoice.find(filter).sort({ createdAt: -1 }).limit(2000);
    return ['number,taxable,cgst,sgst,igst,total', ...invoices.map((row) => [row.number, row.taxablePaise, row.cgstPaise, row.sgstPaise, row.igstPaise, row.totalPaise].join(','))].join('\n');
  }
  const rows = await DeskRecord.find({ companyId: actor.companyId, kind }).sort({ createdAt: -1 }).limit(2000);
  return ['title,status,amountPaise', ...rows.map((row) => [row.title, row.status, row.amountPaise].join(','))].join('\n');
}

export async function books(actor: Actor) {
  await ensureChart(actor.companyId);
  const accounts = await Account.find({ companyId: actor.companyId }).sort({ code: 1 });
  const journals = await JournalEntry.find({ companyId: actor.companyId }).select('lines');
  const totals = new Map<string, { debit: number; credit: number }>();
  for (const journal of journals) {
    for (const line of journal.lines as Array<{ accountId: unknown; debitPaise: number; creditPaise: number }>) {
      const key = String(line.accountId);
      const current = totals.get(key) ?? { debit: 0, credit: 0 };
      current.debit += line.debitPaise;
      current.credit += line.creditPaise;
      totals.set(key, current);
    }
  }
  const rows = accounts.map((account) => {
    const total = totals.get(String(account._id)) ?? { debit: 0, credit: 0 };
    return { id: String(account._id), code: account.code, name: account.name, type: account.type, debitPaise: total.debit, creditPaise: total.credit, balancePaise: total.debit - total.credit };
  });
  const income = rows.filter((row) => row.type === 'income').reduce((sum, row) => sum + row.creditPaise - row.debitPaise, 0);
  const expense = rows.filter((row) => row.type === 'expense').reduce((sum, row) => sum + row.debitPaise - row.creditPaise, 0);
  return {
    accounts: rows,
    trialDebitPaise: rows.reduce((sum, row) => sum + row.debitPaise, 0),
    trialCreditPaise: rows.reduce((sum, row) => sum + row.creditPaise, 0),
    incomePaise: income,
    expensePaise: expense,
    profitPaise: income - expense,
    assetsPaise: rows.filter((row) => row.type === 'asset').reduce((sum, row) => sum + row.balancePaise, 0),
    liabilitiesPaise: rows.filter((row) => row.type === 'liability').reduce((sum, row) => sum + row.creditPaise - row.debitPaise, 0),
  };
}

export async function reports(actor: Actor) {
  const filter: Record<string, unknown> = { companyId: actor.companyId, status: { $ne: 'cancelled' } };
  if (actor.branchIds !== 'all') filter.branchId = { $in: actor.branchIds };
  const invoices = await Invoice.find(filter).sort({ createdAt: -1 }).limit(1000);
  const byProduct = new Map<string, { name: string; qty: number; amountPaise: number }>();
  const byCustomer = new Map<string, number>();
  for (const invoice of invoices) {
    byCustomer.set(invoice.customerName, (byCustomer.get(invoice.customerName) ?? 0) + invoice.totalPaise);
    for (const line of invoice.lines) {
      const soldQty = line.qty - (line.returnedQty ?? 0);
      const current = byProduct.get(line.sku) ?? { name: line.name, qty: 0, amountPaise: 0 };
      current.qty += soldQty;
      current.amountPaise += line.qty > 0 ? Math.round((line.lineTotalPaise * soldQty) / line.qty) : 0;
      byProduct.set(line.sku, current);
    }
  }
  const creditNotes = await CreditNote.find({ companyId: actor.companyId }).sort({ createdAt: -1 }).limit(100);
  const products = await Product.find({ companyId: actor.companyId, status: { $ne: 'archived' } }).select('name categoryId').limit(500);
  return {
    productSales: [...byProduct.entries()].map(([sku, row]) => ({ sku, ...row })).sort((a, b) => b.amountPaise - a.amountPaise).slice(0, 50),
    topCustomers: [...byCustomer.entries()].map(([name, amountPaise]) => ({ name, amountPaise })).sort((a, b) => b.amountPaise - a.amountPaise).slice(0, 20),
    tax: {
      taxablePaise: invoices.reduce((sum, row) => sum + row.taxablePaise, 0),
      cgstPaise: invoices.reduce((sum, row) => sum + row.cgstPaise, 0),
      sgstPaise: invoices.reduce((sum, row) => sum + row.sgstPaise, 0),
      igstPaise: invoices.reduce((sum, row) => sum + row.igstPaise, 0),
    },
    creditNotes: creditNotes.map((row) => ({ id: String(row._id), number: row.number, invoiceNumber: row.invoiceNumber, totalPaise: row.totalPaise })),
    productCount: products.length,
    invoiceCount: invoices.length,
    salesPaise: invoices.reduce((sum, row) => sum + row.totalPaise, 0),
  };
}

export async function customerProfile(actor: Actor, id: string) {
  const customer = await Customer.findOne({ _id: id, companyId: actor.companyId });
  if (!customer) throw new AppError('NOT_FOUND', 'That customer does not exist.', 404);
  const invoices = await Invoice.find({ companyId: actor.companyId, customerId: customer._id }).sort({ createdAt: -1 }).limit(50);
  const notes = await DeskRecord.find({ companyId: actor.companyId, kind: 'note', refId: id }).sort({ createdAt: -1 }).limit(30);
  return {
    id: String(customer._id),
    name: customer.name,
    phone: customer.phone ?? '',
    email: customer.email,
    gstin: customer.gstin,
    groupId: customer.customerGroupId,
    walletPaise: customer.walletPaise ?? 0,
    creditLimitPaise: customer.creditLimitPaise,
    duePaise: invoices.reduce((sum, row) => sum + row.balancePaise, 0),
    invoices: invoices.map((row) => ({ id: String(row._id), number: row.number, totalPaise: row.totalPaise, balancePaise: row.balancePaise, status: row.status })),
    notes: notes.map(view),
  };
}

export async function updateCustomer(actor: Actor, id: string, input: { name?: string; email?: string; customerGroupId?: string; billingCity?: string }) {
  const customer = await Customer.findOne({ _id: id, companyId: actor.companyId });
  if (!customer) throw new AppError('NOT_FOUND', 'That customer does not exist.', 404);
  if (input.name) customer.name = input.name;
  if (input.email != null) customer.email = input.email;
  if (input.customerGroupId != null) customer.customerGroupId = input.customerGroupId;
  if (input.billingCity != null) customer.billingCity = input.billingCity;
  await customer.save();
  return customerProfile(actor, id);
}

export async function dueCustomers(actor: Actor) {
  const filter: Record<string, unknown> = { companyId: actor.companyId, balancePaise: { $gt: 0 }, status: { $ne: 'cancelled' } };
  if (actor.branchIds !== 'all') filter.branchId = { $in: actor.branchIds };
  const invoices = await Invoice.find(filter).sort({ balancePaise: -1 }).limit(200);
  return { items: invoices.map((row) => ({ id: String(row._id), number: row.number, customerName: row.customerName, customerPhone: row.customerPhone, balancePaise: row.balancePaise })) };
}

export async function backup(actor: Actor) {
  const [products, customers, invoices, records] = await Promise.all([
    Product.countDocuments({ companyId: actor.companyId }),
    Customer.countDocuments({ companyId: actor.companyId }),
    Invoice.countDocuments({ companyId: actor.companyId }),
    DeskRecord.find({ companyId: actor.companyId }).sort({ createdAt: -1 }).limit(500),
  ]);
  return { exportedAt: new Date().toISOString(), products, customers, invoices, records: records.map(view) };
}

export async function websiteFeed(actor: Actor) {
  const page = await listProducts(actor, { limit: 200 });
  await DeskRecord.create([{
    companyId: actor.companyId,
    kind: 'website',
    title: 'Catalog snapshot',
    status: 'ready',
    amountPaise: page.items.length,
    data: { count: page.items.length },
    createdBy: actor.id,
  }]);
  return {
    items: page.items.map((product) => ({
      id: product.id,
      name: product.name,
      hsn: product.hsn,
      gstRatePercent: product.gstRatePercent,
      stockItems: product.stockItems.map((item) => ({ sku: item.sku, pricePaise: item.sellingPricePaise })),
    })),
  };
}

export async function categoryWorth(actor: Actor) {
  const products = await Product.find({ companyId: actor.companyId, status: { $ne: 'archived' } });
  const groups = new Map<string, { products: number; qtyHint: number }>();
  for (const product of products) {
    const key = product.categoryId ? String(product.categoryId) : 'uncategorised';
    const current = groups.get(key) ?? { products: 0, qtyHint: 0 };
    current.products += 1;
    groups.set(key, current);
  }
  return { items: [...groups.entries()].map(([categoryId, row]) => ({ categoryId, ...row })) };
}

async function postDeskMoney(actor: Actor, row: DeskDoc, kind: 'expense' | 'income') {
  const amount = row.amountPaise;
  const branchId = row.branchId ? String(row.branchId) : actor.branchIds === 'all' ? '' : actor.branchIds[0] ?? '';
  const branch = branchId
    ? await Branch.findOne({ _id: branchId, companyId: actor.companyId })
    : await Branch.findOne({ companyId: actor.companyId, status: 'active' });
  if (!branch) throw new AppError('VALIDATION', 'Choose a branch before recording money.', 400);
  await ensureChart(actor.companyId);
  await ensureBranchCash(actor.companyId, String(branch._id), branch.code);
  await withTxn(async (session) => {
    const cashId = await accountId(actor.companyId, `CASH_${branch.code}`, session);
    const otherId = await accountId(actor.companyId, kind === 'expense' ? 'EXPENSE' : 'OTHER_INCOME', session);
    const lines = kind === 'expense'
      ? [
          { accountId: otherId, debitPaise: amount, creditPaise: 0, narration: row.title },
          { accountId: cashId, debitPaise: 0, creditPaise: amount, narration: row.title },
        ]
      : [
          { accountId: cashId, debitPaise: amount, creditPaise: 0, narration: row.title },
          { accountId: otherId, debitPaise: 0, creditPaise: amount, narration: row.title },
        ];
    await postJournal({
      companyId: actor.companyId,
      branchId: String(branch._id),
      sourceType: kind,
      sourceId: String(row._id),
      date: new Date(),
      lines,
    }, session);
  });
}

export { GoodsReceipt };
void mongoose;
