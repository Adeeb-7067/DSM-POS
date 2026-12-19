import mongoose, { type ClientSession } from 'mongoose';
import { writeAudit } from '../../core/audit';
import { AppError } from '../../core/errors';
import { P, type Permission } from '../../core/permissions';
import { withTxn } from '../../core/txn';
import type { Actor } from '../../core/types';
import { assertBranch } from '../../core/scope';
import { scopedMatch, type ReportQuery } from '../../core/reportScope';
import { istDate } from '../../core/time';
import { Account, JournalEntry } from '../accounting/model';
import { accountId, ensureBranchCash, ensureChart, paymentAccountCode, postJournal } from '../accounting/service';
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
import { actorForPin } from '../users/authService';
import { assertPinApprovalAllowed, recordPinApproval } from '../../middleware/rateLimit';
import { DeskRecord, type DeskDoc } from './model';

/** Kinds the desk UI or server helpers actually create. */
export const KINDS = [
  'quote', 'subscription', 'purchaseOrder', 'supplierReturn', 'customerGroup', 'ticket', 'project', 'todo',
  'promo', 'shift', 'expense', 'income', 'transfer', 'attendance', 'holiday', 'department', 'salary', 'payroll',
  'note', 'event', 'document', 'message', 'task', 'setting', 'bankAccount', 'printer', 'notice', 'wallet',
  'approval', 'website', 'unit', 'priceList', 'customField',
] as const;

export type DeskKind = (typeof KINDS)[number];

const WALLET_TOPUP_LIMIT_PAISE = 5_000_000;
const WALLET_METHODS = ['cash', 'upi', 'card', 'bank'];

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

function permissionForRecord(kind: string): Permission {
  return RECORD_WRITE[kind as DeskKind] ?? P.branchManage;
}

function assertCanWriteRecord(actor: Actor, kind: string): void {
  if (kind === 'shift') {
    if (actor.permissions.has(P.shiftManage) || actor.permissions.has(P.posBill)) return;
    throw new AppError('FORBIDDEN', 'You do not have permission to change this desk record.', 403);
  }
  if (!actor.permissions.has(permissionForRecord(kind))) {
    throw new AppError('FORBIDDEN', 'You do not have permission to change this desk record.', 403);
  }
}

/**
 * Reads follow the write permission, with two counter exceptions.
 * A cashier applies promo codes and opens a shift, but cannot create either.
 */
function assertCanReadRecord(actor: Actor, kind: string): void {
  if (kind === 'shift') {
    if (actor.permissions.has(P.shiftManage) || actor.permissions.has(P.posBill)) return;
  } else if (kind === 'promo') {
    if (actor.permissions.has(P.invoiceCreate) || actor.permissions.has(P.posBill)) return;
  } else if (actor.permissions.has(permissionForRecord(kind))) {
    return;
  }
  throw new AppError('FORBIDDEN', 'You do not have permission to view this desk record.', 403);
}

function assertPromoPercent(data: Record<string, unknown> | undefined): void {
  if (data?.percent == null || data.percent === '') return;
  const percent = Number(data.percent);
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
    throw new AppError('VALIDATION', 'Percent off must be more than 0 and at most 100.', 400);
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
    createdBy: row.createdBy ? String(row.createdBy) : null,
    createdAt: row.createdAt,
  };
}

export async function listRecords(actor: Actor, kind: string, q?: string) {
  assertCanReadRecord(actor, kind);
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
    assertPromoPercent(input.data);
    const exists = await DeskRecord.findOne({ companyId: actor.companyId, kind: 'promo', title });
    if (exists) throw new AppError('DUPLICATE', 'That promo code is already saved.', 409);
  }
  if (input.kind === 'wallet') {
    if (!Number.isInteger(input.amountPaise) || (input.amountPaise ?? 0) < 1 || !input.refId) {
      throw new AppError('VALIDATION', 'A wallet entry needs a customer and an amount of at least ₹0.01.', 400);
    }
    if ((input.amountPaise ?? 0) > WALLET_TOPUP_LIMIT_PAISE) {
      throw new AppError('VALIDATION', 'One wallet top-up can be at most ₹50,000.', 400);
    }
    if (!WALLET_METHODS.includes(String(input.data?.method ?? ''))) {
      throw new AppError('VALIDATION', 'Choose how the customer paid for this wallet credit.', 400);
    }
    if (String(input.data?.reason ?? '').trim().length < 3) {
      throw new AppError('VALIDATION', 'Say why this wallet credit is being added.', 400);
    }
  }
  if ((input.amountPaise ?? 0) < 0) throw new AppError('VALIDATION', 'Amount cannot be negative.', 400);
  if (input.kind === 'purchaseOrder' && (!Array.isArray(input.data?.lines) || input.data.lines.length === 0)) {
    throw new AppError('VALIDATION', 'Add at least one item line before saving the purchase order.', 400);
  }
  if (input.kind === 'supplierReturn') throw new AppError('VALIDATION', 'Record supplier returns from the Supplier returns page.', 400);
  if (input.kind === 'shift') {
    const open = await DeskRecord.findOne({ companyId: actor.companyId, kind: 'shift', createdBy: actor.id, status: 'open' });
    if (open) throw new AppError('CONFLICT', 'Close the open register before opening another.', 409);
  }
  const data: Record<string, unknown> = input.kind === 'shift' ? { note: String(input.data?.note ?? '') } : { ...(input.data ?? {}) };
  const status = input.kind === 'shift' || input.kind === 'purchaseOrder' ? 'open' : input.status;
  if (input.kind === 'attendance') {
    const today = istDate();
    const day = `${today.year}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`;
    data.day = day;
    const marked = await DeskRecord.findOne({ companyId: actor.companyId, kind: 'attendance', title, 'data.day': day });
    if (marked) throw new AppError('CONFLICT', 'This person is already marked for today.', 409);
  }
  const moneyKind = (input.kind === 'expense' || input.kind === 'income' || input.kind === 'wallet') && (input.amountPaise ?? 0) > 0 ? input.kind : null;
  const moneyBranch = moneyKind ? await deskMoneyBranch(actor, input.branchId) : null;
  const row = await withTxn(async (session) => {
    const [created] = await DeskRecord.create([{
      companyId: actor.companyId,
      branchId: input.branchId ?? null,
      kind: input.kind,
      title,
      status: status ?? 'open',
      amountPaise: input.amountPaise ?? 0,
      refId: input.refId ?? '',
      data,
      createdBy: actor.id,
    }], { session });
    if (!created) throw new AppError('INTERNAL', 'Could not save that record.', 500);
    if (input.kind === 'wallet' && input.refId) {
      const updated = await Customer.updateOne(
        { _id: input.refId, companyId: actor.companyId },
        { $inc: { walletPaise: input.amountPaise ?? 0 } },
        { session },
      );
      if (updated.matchedCount !== 1) throw new AppError('NOT_FOUND', 'That customer does not exist.', 404);
    }
    if (moneyKind && moneyBranch) await postDeskMoney(actor, created, moneyKind, moneyBranch, session);
    await writeAudit({
      companyId: actor.companyId,
      userId: actor.id,
      actorName: actor.name,
      role: actor.roleNames.join(', '),
      action: 'create',
      entity: input.kind,
      entityId: String(created._id),
      after: { title, amountPaise: input.amountPaise ?? 0, refId: input.refId ?? '' },
    }, session);
    return created;
  });
  return view(row);
}

export async function updateRecord(actor: Actor, id: string, input: { title?: string; status?: string; amountPaise?: number; data?: Record<string, unknown> }) {
  const row = await DeskRecord.findOne({ _id: id, companyId: actor.companyId });
  if (!row) throw new AppError('NOT_FOUND', 'That record does not exist.', 404);
  assertCanWriteRecord(actor, row.kind);
  if (row.branchId) assertBranch(actor, String(row.branchId));
  if (input.amountPaise != null && input.amountPaise !== row.amountPaise && ['expense', 'income', 'wallet'].includes(row.kind)) {
    throw new AppError('CONFLICT', 'This amount is already in the books. Add a correcting entry instead.', 409);
  }
  if (row.kind === 'shift' || row.kind === 'supplierReturn' || row.kind === 'wallet') {
    throw new AppError('CONFLICT', 'This record cannot be edited. Use its own screen, or add a correcting entry.', 409);
  }
  if (row.kind === 'purchaseOrder' && (input.status === 'received' || row.status === 'received' || input.data?.lines != null)) {
    throw new AppError('CONFLICT', 'Receive the purchase order from Purchase orders. A received order cannot be changed.', 409);
  }
  if (input.amountPaise != null && (!Number.isInteger(input.amountPaise) || input.amountPaise < 0)) {
    throw new AppError('VALIDATION', 'Amount must be a whole number of paise, 0 or more.', 400);
  }
  if (row.kind === 'promo') assertPromoPercent(input.data);
  if (input.title) row.title = input.title.trim();
  if (input.status) row.status = input.status;
  if (input.amountPaise != null) row.amountPaise = input.amountPaise;
  if (input.data) row.data = { ...(row.data ?? {}), ...input.data };
  await row.save();
  return view(row);
}

const CASH_VARIANCE_LIMIT_PAISE = 50_000;

interface CashMove {
  direction: 'in' | 'out';
  amountPaise: number;
  reason: string;
}

async function loadShift(actor: Actor, id: string) {
  const row = await DeskRecord.findOne({ _id: id, companyId: actor.companyId, kind: 'shift' });
  if (!row) throw new AppError('NOT_FOUND', 'That register does not exist.', 404);
  if (String(row.createdBy) !== actor.id && !actor.permissions.has(P.shiftManage)) {
    throw new AppError('FORBIDDEN', 'You can only count your own register.', 403);
  }
  if (row.branchId) assertBranch(actor, String(row.branchId));
  return row;
}

export async function shiftSummary(actor: Actor, id: string) {
  const row = await loadShift(actor, id);
  const opened = row.createdAt ?? new Date(0);
  const owner = String(row.createdBy);
  const invoices = await Invoice.find({
    companyId: actor.companyId,
    status: { $ne: 'cancelled' },
    $or: [
      { createdBy: row.createdBy, createdAt: { $gte: opened } },
      { 'payments.paidAt': { $gte: opened.toISOString() } },
    ],
  });
  let cashSalesPaise = 0;
  let cashCollectionsPaise = 0;
  let upiPaise = 0;
  let cardPaise = 0;
  let bankPaise = 0;
  for (const invoice of invoices) {
    const born = invoice.createdAt ?? new Date(0);
    for (const payment of invoice.payments) {
      const at = payment.paidAt ? new Date(payment.paidAt) : born;
      if (at < opened) continue;
      const taker = payment.collectedBy ?? String(invoice.get('createdBy'));
      if (taker !== owner) continue;
      const collected = Boolean(payment.paidAt) && born < opened;
      if (payment.method === 'cash') {
        if (collected) cashCollectionsPaise += payment.amountPaise;
        else cashSalesPaise += payment.amountPaise;
      } else if (payment.method === 'upi') upiPaise += payment.amountPaise;
      else if (payment.method === 'card') cardPaise += payment.amountPaise;
      else if (payment.method === 'bank') bankPaise += payment.amountPaise;
    }
  }
  const notes = await CreditNote.find({ companyId: actor.companyId, createdBy: row.createdBy, createdAt: { $gte: opened } });
  const cashRefundPaise = notes.reduce((sum, note) => {
    const method = String(note.get('refundMethod') ?? '');
    const cash = Number(note.get('refundCashPaise') ?? 0);
    return method === 'cash' ? sum + cash : sum;
  }, 0);
  const moves = (Array.isArray(row.data?.cashMoves) ? row.data.cashMoves : []) as CashMove[];
  const paidInPaise = moves.filter((move) => move.direction === 'in').reduce((sum, move) => sum + move.amountPaise, 0);
  const paidOutPaise = moves.filter((move) => move.direction === 'out').reduce((sum, move) => sum + move.amountPaise, 0);
  const openingPaise = row.amountPaise ?? 0;
  const topups = await DeskRecord.find({ companyId: actor.companyId, kind: 'wallet', createdBy: row.createdBy, createdAt: { $gte: opened }, 'data.method': 'cash' });
  const walletCashPaise = topups.reduce((sum, topup) => sum + (topup.amountPaise ?? 0), 0);
  cashCollectionsPaise += walletCashPaise;
  return {
    id: String(row._id),
    status: row.status,
    openingPaise,
    cashSalesPaise,
    cashRefundPaise,
    cashCollectionsPaise,
    walletCashPaise,
    paidInPaise,
    paidOutPaise,
    upiPaise,
    cardPaise,
    bankPaise,
    expectedPaise: openingPaise + cashSalesPaise - cashRefundPaise + cashCollectionsPaise + paidInPaise - paidOutPaise,
  };
}

export async function addShiftCash(actor: Actor, id: string, input: { direction: 'in' | 'out'; amountPaise: number; reason: string }) {
  const row = await loadShift(actor, id);
  if (row.status !== 'open') throw new AppError('CONFLICT', 'This register is already closed.', 409);
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 1) throw new AppError('VALIDATION', 'Enter an amount of at least ₹0.01.', 400);
  if (input.reason.trim().length < 3) throw new AppError('VALIDATION', 'Say why cash was paid in or paid out.', 400);
  const move = { id: String(new mongoose.Types.ObjectId()), direction: input.direction, amountPaise: input.amountPaise, reason: input.reason.trim() };
  const pushed = await DeskRecord.updateOne({ _id: row._id, status: 'open' }, { $push: { 'data.cashMoves': move } });
  if (pushed.modifiedCount !== 1) throw new AppError('CONFLICT', 'This register is already closed.', 409);
  const summary = await shiftSummary(actor, id);
  if (input.direction === 'out' && summary.expectedPaise < 0) {
    await DeskRecord.updateOne({ _id: row._id }, { $pull: { 'data.cashMoves': { id: move.id } } });
    const before = summary.expectedPaise + input.amountPaise;
    throw new AppError('VALIDATION', `Only ₹${(Math.max(0, before) / 100).toFixed(2)} should be in the drawer. You cannot pay out more than that.`, 400);
  }
  return summary;
}

export async function closeShift(actor: Actor, id: string, input: { countedPaise: number; note?: string; approval?: { pin: string } }) {
  const row = await loadShift(actor, id);
  if (row.status !== 'open') throw new AppError('CONFLICT', 'This register is already closed.', 409);
  if (!Number.isInteger(input.countedPaise) || input.countedPaise < 0) throw new AppError('VALIDATION', 'Enter the counted cash.', 400);
  const summary = await shiftSummary(actor, id);
  const differencePaise = input.countedPaise - summary.expectedPaise;
  const note = input.note?.trim() ?? '';
  const ownDrawer = actor.id === String(row.createdBy);
  const topRole = actor.roleNames.some((name) => name === 'Owner' || name === 'Company Admin');
  let approvedBy: string | null = actor.permissions.has(P.shiftManage) && (!ownDrawer || topRole) ? actor.name : null;
  if (Math.abs(differencePaise) > CASH_VARIANCE_LIMIT_PAISE) {
    const gap = `₹${(Math.abs(differencePaise) / 100).toFixed(2)} ${differencePaise < 0 ? 'short' : 'over'}`;
    if (note.length < 3) {
      throw new AppError('VALIDATION', `The drawer is ${gap}. Write what happened before closing.`, 400, { differencePaise });
    }
    if (!approvedBy) {
      const pin = input.approval?.pin?.trim() ?? '';
      if (!pin) throw new AppError('APPROVAL_REQUIRED', `The drawer is ${gap}. A manager must approve with their PIN.`, 403, { differencePaise });
      const pinKey = `${actor.companyId}:${actor.id}`;
      assertPinApprovalAllowed(pinKey);
      let manager: Actor;
      try {
        manager = await actorForPin(pin, actor.companyId);
      } catch (err) {
        if (err instanceof AppError && err.code === 'INVALID_CREDENTIALS') recordPinApproval(pinKey, false);
        throw err;
      }
      recordPinApproval(pinKey, true);
      if (manager.id === String(row.createdBy) || !manager.permissions.has(P.shiftManage)) {
        throw new AppError('FORBIDDEN', 'That PIN cannot approve a cash difference. Ask a manager.', 403);
      }
      approvedBy = manager.name;
    }
  }
  const close = { ...summary, status: 'closed', countedPaise: input.countedPaise, differencePaise, note, approvedBy };
  const moved = (Array.isArray(row.data?.cashMoves) ? row.data.cashMoves : []).length;
  const closed = await DeskRecord.updateOne(
    { _id: row._id, status: 'open', [`data.cashMoves.${moved}`]: { $exists: false } },
    { $set: { status: 'closed', 'data.close': close } },
  );
  if (closed.modifiedCount !== 1) throw new AppError('CONFLICT', 'This register changed while you were counting. Open it again and recount.', 409);
  return close;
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
  if (!Array.isArray(row.data?.lines) || row.data.lines.length === 0) {
    throw new AppError('VALIDATION', 'This purchase order has no item lines, so there is nothing to receive.', 400);
  }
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
  const itemId = String(item._id);
  const product = await Product.findOne({ _id: item.productId, companyId: actor.companyId });
  if (product?.trackingMode === 'serial') {
    throw new AppError('VALIDATION', `${item.sku} is tracked by serial number. Return it by serial from Stock.`, 400);
  }
  const receipts = await GoodsReceipt.find({
    companyId: actor.companyId,
    branchId: branch.id,
    supplierId: supplier._id,
    'lines.stockItemId': { $in: [itemId, item._id] },
  }).sort({ createdAt: -1 });
  const bought = receipts.flatMap((receipt) => (receipt.lines as Array<{ stockItemId: unknown; qty: number; unitCostPaise: number }>).filter((line) => String(line.stockItemId) === itemId));
  if (bought.length === 0) {
    throw new AppError('VALIDATION', `${supplier.name} has not supplied ${item.sku} to ${branch.name}. Pick the supplier it was bought from.`, 400);
  }
  const parts = await expandedCostLines(actor.companyId, branch.id, [{ stockItemId: itemId, qty: input.qty }]);
  const stockValue = parts.reduce((sum, part) => sum + part.unitCostPaise * part.qty, 0);
  const taxable = (bought[0]?.unitCostPaise ?? 0) * input.qty;
  const tax = Math.round((taxable * (product?.gstRatePercent ?? 0)) / 100);
  const variance = taxable - stockValue;
  const supplierGstin = String(supplier.gstin ?? '');
  const intra = supplierGstin.length < 2 || supplierGstin.slice(0, 2) === branch.stateCode;
  const cgst = intra ? Math.floor(tax / 2) : 0;
  const sgst = intra ? tax - cgst : 0;
  const igst = intra ? 0 : tax;
  await ensureChart(actor.companyId);
  const recordId = new mongoose.Types.ObjectId();
  const record = await withTxn(async (session) => {
    await Supplier.updateOne({ _id: supplier._id }, { $set: { updatedAt: new Date() } }, { session });
    const returned = await DeskRecord.find({ companyId: actor.companyId, branchId: branch.id, kind: 'supplierReturn', refId: String(supplier._id), 'data.stockItemId': itemId }).session(session);
    const left = bought.reduce((sum, line) => sum + line.qty, 0) - returned.reduce((sum, row) => sum + Number(row.data?.qty ?? 0), 0);
    if (input.qty > left) {
      throw new AppError('VALIDATION', `Only ${Math.max(left, 0)} of ${item.sku} bought from ${supplier.name} can still be returned.`, 400);
    }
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
        { accountId: await accountId(actor.companyId, 'INVENTORY', session), debitPaise: 0, creditPaise: stockValue, narration },
      ];
      if (variance) {
        journal.push({ accountId: await accountId(actor.companyId, 'ADJUST', session), debitPaise: variance < 0 ? -variance : 0, creditPaise: variance > 0 ? variance : 0, narration });
      }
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
  if (invoice.lines.every((line) => (line.returnedQty ?? 0) >= line.qty)) {
    throw new AppError('CONFLICT', 'Every item on this invoice is already returned, so there is nothing left to cancel.', 409);
  }
  if (invoice.lines.some((line) => (line.returnedQty ?? 0) > 0)) {
    throw new AppError('CONFLICT', 'This invoice has a return. Return the remaining items instead of cancelling it.', 409);
  }
  const branch = await getBranch(actor, String(invoice.branchId));
  await ensureChart(actor.companyId);
  await ensureBranchCash(actor.companyId, branch.id, branch.code);
  await withTxn(async (session) => {
    const claimed = await Invoice.findOneAndUpdate(
      { _id: invoice._id, companyId: actor.companyId, status: { $ne: 'cancelled' }, 'lines.returnedQty': { $not: { $gt: 0 } } },
      { $set: { status: 'cancelled', balancePaise: 0 } },
      { session },
    );
    if (!claimed) throw new AppError('CONFLICT', 'This invoice was already cancelled or has a return.', 409);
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
    const collections = claimed.payments.filter((payment) => payment.collectedBy);
    for (const [index, payment] of collections.entries()) {
      const method = payment.method as 'cash' | 'upi' | 'card' | 'bank' | 'wallet';
      const customerId = claimed.get('customerId') as mongoose.Types.ObjectId | null;
      if (method === 'wallet' && customerId) {
        await Customer.updateOne({ _id: customerId, companyId: actor.companyId }, { $inc: { walletPaise: payment.amountPaise } }, { session });
      }
      await postJournal({
        companyId: actor.companyId,
        branchId: branch.id,
        sourceType: 'collection-cancel',
        sourceId: `${String(invoice._id)}:${index}`,
        date: new Date(),
        lines: [
          { accountId: await accountId(actor.companyId, 'RECEIVABLE', session), debitPaise: payment.amountPaise, creditPaise: 0, narration: `Cancel ${invoice.number}` },
          { accountId: await accountId(actor.companyId, paymentAccountCode(method, branch.code), session), debitPaise: 0, creditPaise: payment.amountPaise, narration: `Refund ${invoice.number}` },
        ],
      }, session);
    }
    await writeAudit({
      companyId: actor.companyId,
      userId: actor.id,
      actorName: actor.name,
      role: actor.roleNames.join(', '),
      branchId: branch.id,
      action: 'cancel',
      entity: 'invoice',
      entityId: String(invoice._id),
      reason,
      before: { status: claimed.status, totalPaise: claimed.totalPaise, amountPaidPaise: claimed.amountPaidPaise },
      after: { status: 'cancelled', refundedCollectionsPaise: collections.reduce((sum, payment) => sum + payment.amountPaise, 0) },
    }, session);
  });
  return { id: String(invoice._id), number: invoice.number, status: 'cancelled' };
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

function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(',');
}

export async function exportCsv(actor: Actor, kind: string) {
  if (kind === 'products') {
    const page = await listProducts(actor, { limit: 500 });
    const rows = ['name,sku,hsn,gst,price'];
    for (const product of page.items) {
      for (const item of product.stockItems) rows.push(csvRow([product.name, item.sku, product.hsn, product.gstRatePercent, (item.sellingPricePaise / 100).toFixed(2)]));
    }
    return rows.join('\n');
  }
  if (kind === 'customers') {
    const rows = await Customer.find({ companyId: actor.companyId }).sort({ name: 1 }).limit(2000);
    return ['name,phone,email,gstin', ...rows.map((row) => csvRow([row.name, row.phone ?? '', row.email, row.gstin]))].join('\n');
  }
  if (kind === 'tax') {
    const filter: Record<string, unknown> = { companyId: actor.companyId, status: { $ne: 'cancelled' } };
    if (actor.branchIds !== 'all') filter.branchId = { $in: actor.branchIds };
    const invoices = await Invoice.find(filter).sort({ createdAt: -1 }).limit(2000);
    const rs = (paise: number) => (paise / 100).toFixed(2);
    return ['number,taxable_rs,cgst_rs,sgst_rs,igst_rs,total_rs', ...invoices.map((row) => csvRow([row.number, rs(row.taxablePaise), rs(row.cgstPaise), rs(row.sgstPaise), rs(row.igstPaise), rs(row.totalPaise)]))].join('\n');
  }
  assertCanReadRecord(actor, kind);
  const filter: Record<string, unknown> = { companyId: actor.companyId, kind };
  if (actor.branchIds !== 'all') filter.$or = [{ branchId: null }, { branchId: { $in: actor.branchIds } }];
  const rows = await DeskRecord.find(filter).sort({ createdAt: -1 }).limit(2000);
  return ['title,status,amount_rs', ...rows.map((row) => csvRow([row.title, row.status, ((row.amountPaise ?? 0) / 100).toFixed(2)]))].join('\n');
}

export async function books(actor: Actor, query: ReportQuery = {}) {
  await ensureChart(actor.companyId);
  const accounts = await Account.find({ companyId: actor.companyId }).sort({ code: 1 });
  const grouped = await JournalEntry.aggregate<{ _id: mongoose.Types.ObjectId; debit: number; credit: number }>([
    { $match: scopedMatch(actor, query, 'date') },
    { $unwind: '$lines' },
    { $group: { _id: '$lines.accountId', debit: { $sum: '$lines.debitPaise' }, credit: { $sum: '$lines.creditPaise' } } },
  ]);
  const totals = new Map(grouped.map((row) => [String(row._id), { debit: row.debit, credit: row.credit }]));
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

export async function reports(actor: Actor, query: ReportQuery = {}) {
  const match = { ...scopedMatch(actor, query, 'createdAt'), status: { $ne: 'cancelled' } };
  const [taxRow] = await Invoice.aggregate<{
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    salesPaise: number;
    invoiceCount: number;
  }>([
    { $match: match },
    {
      $group: {
        _id: null,
        taxablePaise: { $sum: '$taxablePaise' },
        cgstPaise: { $sum: '$cgstPaise' },
        sgstPaise: { $sum: '$sgstPaise' },
        igstPaise: { $sum: '$igstPaise' },
        salesPaise: { $sum: '$totalPaise' },
        invoiceCount: { $sum: 1 },
      },
    },
  ]);
  const productSales = await Invoice.aggregate<{ sku: string; name: string; qty: number; amountPaise: number }>([
    { $match: match },
    { $unwind: '$lines' },
    {
      $group: {
        _id: '$lines.sku',
        name: { $first: '$lines.name' },
        qty: { $sum: { $subtract: ['$lines.qty', { $ifNull: ['$lines.returnedQty', 0] }] } },
        amountPaise: {
          $sum: {
            $cond: [
              { $gt: ['$lines.qty', 0] },
              {
                $round: [
                  {
                    $multiply: [
                      '$lines.lineTotalPaise',
                      { $divide: [{ $subtract: ['$lines.qty', { $ifNull: ['$lines.returnedQty', 0] }] }, '$lines.qty'] },
                    ],
                  },
                  0,
                ],
              },
              0,
            ],
          },
        },
      },
    },
    { $sort: { amountPaise: -1 } },
    { $limit: 50 },
    { $project: { _id: 0, sku: '$_id', name: 1, qty: 1, amountPaise: 1 } },
  ]);
  const topCustomers = await Invoice.aggregate<{ name: string; amountPaise: number }>([
    { $match: match },
    { $group: { _id: '$customerName', amountPaise: { $sum: '$totalPaise' } } },
    { $sort: { amountPaise: -1 } },
    { $limit: 20 },
    { $project: { _id: 0, name: '$_id', amountPaise: 1 } },
  ]);
  const creditNotes = await CreditNote.find(scopedMatch(actor, query, 'createdAt')).sort({ createdAt: -1 }).limit(200);
  const productCount = await Product.countDocuments({ companyId: actor.companyId, status: { $ne: 'archived' } });
  const tax = taxRow ?? { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, salesPaise: 0, invoiceCount: 0 };
  return {
    productSales,
    topCustomers,
    tax: {
      taxablePaise: tax.taxablePaise,
      cgstPaise: tax.cgstPaise,
      sgstPaise: tax.sgstPaise,
      igstPaise: tax.igstPaise,
    },
    creditNotes: creditNotes.map((row) => ({ id: String(row._id), number: row.number, invoiceNumber: row.invoiceNumber, totalPaise: row.totalPaise })),
    productCount,
    invoiceCount: tax.invoiceCount,
    salesPaise: tax.salesPaise,
  };
}

export async function customerProfile(actor: Actor, id: string) {
  const customer = await Customer.findOne({ _id: id, companyId: actor.companyId });
  if (!customer) throw new AppError('NOT_FOUND', 'That customer does not exist.', 404);
  const branchFilter = actor.branchIds === 'all' ? {} : { branchId: { $in: actor.branchIds } };
  const invoices = await Invoice.find({ companyId: actor.companyId, customerId: customer._id, ...branchFilter }).sort({ createdAt: -1 }).limit(50);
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

export async function updateCustomer(actor: Actor, id: string, input: { name?: string; phone?: string; email?: string; gstin?: string; customerGroupId?: string; billingCity?: string }) {
  const customer = await Customer.findOne({ _id: id, companyId: actor.companyId });
  if (!customer) throw new AppError('NOT_FOUND', 'That customer does not exist.', 404);
  if (input.name) customer.name = input.name;
  if (input.phone != null) {
    const nextPhone = input.phone.trim();
    if (nextPhone && nextPhone !== customer.phone) {
      const clash = await Customer.findOne({ phone: nextPhone, _id: { $ne: customer._id } });
      if (clash) throw new AppError('DUPLICATE', 'Another customer already uses this phone number.', 409);
    }
    customer.phone = nextPhone || undefined;
  }
  if (input.email != null) customer.email = input.email;
  if (input.gstin != null) {
    const nextGstin = input.gstin.trim().toUpperCase();
    customer.gstin = nextGstin;
    customer.stateCode = nextGstin ? nextGstin.slice(0, 2) : '';
    customer.type = nextGstin ? 'business' : 'individual';
  }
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

async function deskMoneyBranch(actor: Actor, recordBranchId: string | undefined) {
  const branchId = recordBranchId ?? (actor.branchIds === 'all' ? '' : actor.branchIds[0] ?? '');
  const branch = branchId
    ? await Branch.findOne({ _id: branchId, companyId: actor.companyId })
    : await Branch.findOne({ companyId: actor.companyId, status: 'active' });
  if (!branch) throw new AppError('VALIDATION', 'Choose a branch before recording money.', 400);
  await ensureChart(actor.companyId);
  await ensureBranchCash(actor.companyId, String(branch._id), branch.code);
  return { id: String(branch._id), code: branch.code };
}

async function postDeskMoney(
  actor: Actor,
  row: DeskDoc,
  kind: 'expense' | 'income' | 'wallet',
  branch: { id: string; code: string },
  session: ClientSession,
) {
  const amount = row.amountPaise;
  const method = kind === 'wallet' ? String(row.data?.method ?? 'cash') as 'cash' | 'upi' | 'card' | 'bank' : 'cash';
  const cashId = await accountId(actor.companyId, paymentAccountCode(method, branch.code), session);
  const otherId = await accountId(actor.companyId, kind === 'expense' ? 'EXPENSE' : kind === 'wallet' ? 'WALLET' : 'OTHER_INCOME', session);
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
    branchId: branch.id,
    sourceType: kind,
    sourceId: String(row._id),
    date: new Date(),
    lines,
  }, session);
}

export { GoodsReceipt };
void mongoose;
