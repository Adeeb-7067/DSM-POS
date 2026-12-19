import mongoose, { type ClientSession } from 'mongoose';
import { writeAudit } from '../../core/audit';
import { AuditLog } from '../../core/audit';
import { counterKey, formatDocNumber, nextSequence } from '../../core/counters';
import { AppError } from '../../core/errors';
import { validateGstin } from '../../core/gstin';
import { P } from '../../core/permissions';
import { scopedMatch, type ReportQuery } from '../../core/reportScope';
import { assertBranch } from '../../core/scope';
import { IST_TIMEZONE, financialYearLabel } from '../../core/time';
import { withTxn } from '../../core/txn';
import type { Actor } from '../../core/types';
import { accountId, ensureBranchCash, ensureChart, paymentAccountCode, postJournal } from '../accounting/service';
import { Account, JournalEntry } from '../accounting/model';
import { Customer } from '../customers/model';
import { InventoryBalance, ItemCost } from '../inventory/model';
import { post, wacPaise } from '../inventory/service';
import { issueSerialUnits, releaseSerialUnit } from '../identifiers/service';
import { expandedCostLines } from './fulfillment';
import { getBranch, getLocation, loadLocation } from '../organization/service';
import { Product, StockItem } from '../products/model';
import { Invoice } from '../sales/model';
import { CreditNote, GoodsReceipt, HeldBill, StockTransfer, Supplier } from './model';

function branchScope(actor: Actor): Record<string, unknown> {
  if (actor.branchIds === 'all') return { companyId: actor.companyId };
  return { companyId: actor.companyId, branchId: { $in: actor.branchIds } };
}

export async function getInvoice(actor: Actor, id: string) {
  const row = await Invoice.findOne({ _id: id, companyId: actor.companyId });
  if (!row) throw new AppError('NOT_FOUND', 'That invoice does not exist.', 404);
  assertBranch(actor, String(row.branchId));
  const branch = await getBranch(actor, String(row.branchId));
  const notes = await CreditNote.find({ companyId: actor.companyId, invoiceId: row._id }).sort({ createdAt: 1 });
  return {
    creditNotes: notes.map((note) => ({
      id: String(note._id),
      number: note.number,
      totalPaise: note.totalPaise,
      refundMethod: String(note.get('refundMethod') ?? ''),
      refundCashPaise: Number(note.get('refundCashPaise') ?? 0),
      createdAt: note.get('createdAt') as Date | undefined,
    })),
    id: String(row._id),
    number: row.number,
    branchName: branch.name,
    branchCode: branch.code,
    gstin: row.gstin,
    placeOfSupplyState: row.placeOfSupplyState,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerGstin: row.customerGstin,
    lines: row.lines,
    taxablePaise: row.taxablePaise,
    cgstPaise: row.cgstPaise,
    sgstPaise: row.sgstPaise,
    igstPaise: row.igstPaise,
    shippingPaise: row.shippingPaise ?? 0,
    roundOffPaise: row.roundOffPaise,
    totalPaise: row.totalPaise,
    amountPaidPaise: row.amountPaidPaise,
    balancePaise: row.balancePaise,
    payments: row.payments,
    status: row.status,
    createdAt: row.createdAt,
    locationId: String(row.locationId),
  };
}

export async function listSuppliers(actor: Actor) {
  const rows = await Supplier.find({ companyId: actor.companyId }).sort({ name: 1 }).limit(200);
  return {
    items: rows.map((row) => ({
      id: String(row._id),
      name: row.name,
      phone: row.phone,
      gstin: row.gstin,
      city: row.city,
    })),
  };
}

export async function createSupplier(actor: Actor, input: { name: string; phone?: string; gstin?: string; city?: string }) {
  const phone = (input.phone ?? '').replace(/[\s-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, '');
  if (phone && !/^\d{10}$/.test(phone)) throw new AppError('VALIDATION', 'Supplier phone must be a 10-digit number.', 400);
  const gstin = input.gstin?.trim() ? validateGstin(input.gstin) : '';
  if (gstin && (await Supplier.exists({ companyId: actor.companyId, gstin }))) {
    throw new AppError('CONFLICT', 'Another supplier already has this GSTIN.', 409);
  }
  const [doc] = await Supplier.create([
    {
      companyId: actor.companyId,
      name: input.name.trim(),
      phone,
      gstin,
      city: input.city ?? '',
    },
  ]);
  if (!doc) throw new AppError('INTERNAL', 'Could not save the supplier.', 500);
  return { id: String(doc._id), name: doc.name, phone: doc.phone, gstin: doc.gstin, city: doc.city };
}

export async function listReceipts(actor: Actor) {
  const rows = await GoodsReceipt.find(branchScope(actor)).sort({ createdAt: -1 }).limit(50);
  return {
    items: rows.map((row) => ({
      id: String(row._id),
      number: row.number,
      supplierName: row.supplierName,
      totalPaise: row.totalPaise,
      createdAt: row.createdAt,
      serialCodes: (row.lines ?? []).flatMap((line) => line.serialCodes ?? []),
    })),
  };
}

export async function receiveGoods(
  actor: Actor,
  input: {
    locationId: string;
    supplierId: string;
    supplierBill?: string;
    lines: Array<{ stockItemId: string; qty: number; unitCostPaise: number }>;
  },
  existing?: ClientSession,
) {
  if (input.lines.length === 0) throw new AppError('VALIDATION', 'Add at least one item to receive.', 400);
  const location = await getLocation(actor, input.locationId);
  if (!location.receivable) throw new AppError('VALIDATION', 'This location cannot receive stock. Use Store Floor or Warehouse.', 400);
  const branch = await getBranch(actor, location.branchId);
  const supplier = await Supplier.findOne({ _id: input.supplierId, companyId: actor.companyId });
  if (!supplier) throw new AppError('NOT_FOUND', 'Choose a supplier first.', 404);
  await ensureChart(actor.companyId);
  await ensureBranchCash(actor.companyId, branch.id, branch.code);

  return inTxn(existing, async (session) => {
    const receiptId = new mongoose.Types.ObjectId();
    const number = formatDocNumber('GRN', branch.code, financialYearLabel(), await nextSequence(counterKey('grn', branch.gstin), session));
    const prepared = [];
    for (const line of input.lines) {
      if (!Number.isInteger(line.qty) || line.qty < 1) throw new AppError('VALIDATION', 'Received quantity must be at least 1.', 400);
      if (!Number.isInteger(line.unitCostPaise) || line.unitCostPaise < 0) {
        throw new AppError('VALIDATION', 'Purchase cost must be zero or more.', 400);
      }
      const item = await StockItem.findOne({ _id: line.stockItemId, companyId: actor.companyId });
      if (!item) throw new AppError('NOT_FOUND', 'One of the items does not exist.', 404);
      const product = await Product.findById(item.productId);
      if (!product) throw new AppError('NOT_FOUND', 'One of the products does not exist.', 404);
      const taxable = line.unitCostPaise * line.qty;
      const tax = Math.round((taxable * product.gstRatePercent) / 100);
      prepared.push({ item, product, qty: line.qty, unitCostPaise: line.unitCostPaise, taxable, tax, gstRate: product.gstRatePercent });
    }
    const taxablePaise = prepared.reduce((sum, line) => sum + line.taxable, 0);
    const taxPaise = prepared.reduce((sum, line) => sum + line.tax, 0);
    const supplierGstin = String(supplier.gstin ?? '');
    const intra = supplierGstin.length < 2 || supplierGstin.slice(0, 2) === branch.stateCode;
    const cgst = intra ? Math.floor(taxPaise / 2) : 0;
    const sgst = intra ? taxPaise - cgst : 0;
    const igst = intra ? 0 : taxPaise;

    await post(
      prepared.map((line) => ({
        companyId: actor.companyId,
        stockItemId: String(line.item._id),
        locationId: location.id,
        branchId: branch.id,
        qtyChange: line.qty,
        bucket: 'onHand' as const,
        movementType: 'purchase',
        unitCostPaise: line.unitCostPaise,
        refType: 'grn',
        refId: String(receiptId),
        refNumber: number,
        userId: actor.id,
        reason: `Receipt ${number}`,
      })),
      session,
    );
    const serialCodes = new Map<string, string[]>();
    for (const line of prepared) {
      await StockItem.updateOne({ _id: line.item._id }, { $set: { lastPurchaseCostPaise: line.unitCostPaise } }, { session });
      if (line.product.trackingMode === 'serial') {
        const units = await issueSerialUnits(actor.companyId, String(line.item._id), location.id, branch.id, line.qty, actor.id, session);
        serialCodes.set(String(line.item._id), units.map((unit) => unit.code));
      }
    }
    await GoodsReceipt.create(
      [
        {
          _id: receiptId,
          companyId: actor.companyId,
          branchId: branch.id,
          locationId: location.id,
          supplierId: supplier._id,
          supplierName: supplier.name,
          number,
          supplierBill: input.supplierBill ?? '',
          lines: prepared.map((line) => ({
            stockItemId: String(line.item._id),
            sku: line.item.sku,
            name: line.product.name,
            qty: line.qty,
            unitCostPaise: line.unitCostPaise,
            taxablePaise: line.taxable,
            taxPaise: line.tax,
            serialCodes: serialCodes.get(String(line.item._id)) ?? [],
          })),
          taxablePaise,
          taxPaise,
          totalPaise: taxablePaise + taxPaise,
          createdBy: actor.id,
        },
      ],
      { session },
    );
    const journal = [
      { accountId: await accountId(actor.companyId, 'INVENTORY', session), debitPaise: taxablePaise, creditPaise: 0, narration: number },
      { accountId: await accountId(actor.companyId, 'SUPPLIERS', session), debitPaise: 0, creditPaise: taxablePaise + taxPaise, narration: number },
    ];
    if (cgst) journal.push({ accountId: await accountId(actor.companyId, 'IN_CGST', session), debitPaise: cgst, creditPaise: 0, narration: number });
    if (sgst) journal.push({ accountId: await accountId(actor.companyId, 'IN_SGST', session), debitPaise: sgst, creditPaise: 0, narration: number });
    if (igst) journal.push({ accountId: await accountId(actor.companyId, 'IN_IGST', session), debitPaise: igst, creditPaise: 0, narration: number });
    await postJournal({ companyId: actor.companyId, branchId: branch.id, sourceType: 'grn', sourceId: String(receiptId), date: new Date(), lines: journal }, session);
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        branchId: branch.id,
        action: 'create',
        entity: 'goodsReceipt',
        entityId: String(receiptId),
        after: { number, taxablePaise },
      },
      session,
    );
    return {
      id: String(receiptId),
      number,
      taxablePaise,
      taxPaise,
      totalPaise: taxablePaise + taxPaise,
      serialCodes: [...serialCodes.values()].flat(),
    };
  });
}

export async function adjustStock(
  actor: Actor,
  input: { locationId: string; stockItemId: string; qtyChange: number; reason: string; damaged?: boolean },
) {
  if (!input.reason.trim()) throw new AppError('VALIDATION', 'Say why the stock is changing.', 400);
  const location = await getLocation(actor, input.locationId);
  const branch = await getBranch(actor, location.branchId);
  const item = await StockItem.findOne({ _id: input.stockItemId, companyId: actor.companyId });
  if (!item) throw new AppError('NOT_FOUND', 'That item does not exist.', 404);
  const cost = await wacPaise(String(item._id), branch.id);
  const value = Math.abs(input.qtyChange) * cost;
  if (actor.limits.maxAdjustmentValuePaise != null && value > actor.limits.maxAdjustmentValuePaise) {
    throw new AppError('ADJUSTMENT_LIMIT', 'This adjustment is above your limit. Ask a manager.', 403);
  }
  await ensureChart(actor.companyId);
  return withTxn(async (session) => {
    const refId = new mongoose.Types.ObjectId();
    if (input.damaged) {
      if (!Number.isInteger(input.qtyChange) || input.qtyChange < 1) {
        throw new AppError('VALIDATION', 'Enter how many units are damaged.', 400);
      }
      await post(
        [
          {
            companyId: actor.companyId,
            stockItemId: String(item._id),
            locationId: location.id,
            branchId: branch.id,
            qtyChange: -input.qtyChange,
            bucket: 'onHand',
            movementType: 'damage',
            refType: 'adjustment',
            refId: String(refId),
            userId: actor.id,
            reason: input.reason,
          },
          {
            companyId: actor.companyId,
            stockItemId: String(item._id),
            locationId: location.id,
            branchId: branch.id,
            qtyChange: input.qtyChange,
            bucket: 'damaged',
            movementType: 'damage',
            refType: 'adjustment',
            refId: String(refId),
            userId: actor.id,
            reason: input.reason,
          },
        ],
        session,
      );
    } else {
      if (!Number.isInteger(input.qtyChange) || input.qtyChange === 0) {
        throw new AppError('VALIDATION', 'Adjustment quantity must be a whole number other than zero.', 400);
      }
      await post(
        [
          {
            companyId: actor.companyId,
            stockItemId: String(item._id),
            locationId: location.id,
            branchId: branch.id,
            qtyChange: input.qtyChange,
            bucket: 'onHand',
            movementType: 'adjustment',
            unitCostPaise: input.qtyChange > 0 ? cost : undefined,
            refType: 'adjustment',
            refId: String(refId),
            userId: actor.id,
            reason: input.reason,
          },
        ],
        session,
      );
    }
    const qtyOut = input.damaged ? input.qtyChange : input.qtyChange < 0 ? -input.qtyChange : 0;
    const qtyIn = !input.damaged && input.qtyChange > 0 ? input.qtyChange : 0;
    const amount = (qtyOut || qtyIn) * cost;
    if (amount > 0) {
      const inventory = await accountId(actor.companyId, 'INVENTORY', session);
      const adjust = await accountId(actor.companyId, 'ADJUST', session);
      const lines =
        qtyOut > 0
          ? [
              { accountId: adjust, debitPaise: amount, creditPaise: 0, narration: input.reason },
              { accountId: inventory, debitPaise: 0, creditPaise: amount, narration: input.reason },
            ]
          : [
              { accountId: inventory, debitPaise: amount, creditPaise: 0, narration: input.reason },
              { accountId: adjust, debitPaise: 0, creditPaise: amount, narration: input.reason },
            ];
      await postJournal(
        { companyId: actor.companyId, branchId: branch.id, sourceType: 'adjustment', sourceId: String(refId), date: new Date(), lines },
        session,
      );
    }
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        branchId: branch.id,
        action: 'update',
        entity: 'stock',
        entityId: String(item._id),
        after: { qtyChange: input.qtyChange, damaged: Boolean(input.damaged) },
        reason: input.reason,
      },
      session,
    );
    return { ok: true };
  });
}

export async function listTransfers(actor: Actor) {
  const filter: Record<string, unknown> = { companyId: actor.companyId };
  if (actor.branchIds !== 'all') {
    filter.$or = [{ fromBranchId: { $in: actor.branchIds } }, { toBranchId: { $in: actor.branchIds } }];
  }
  const rows = await StockTransfer.find(filter).sort({ createdAt: -1 }).limit(50);
  return {
    items: rows.map((row) => ({
      id: String(row._id),
      number: row.number,
      fromName: row.fromName,
      toName: row.toName,
      status: row.status,
      lines: row.lines,
      createdAt: row.createdAt,
    })),
  };
}

export async function dispatchTransfer(
  actor: Actor,
  input: { fromLocationId: string; toLocationId: string; lines: Array<{ stockItemId: string; qty: number }> },
  existing?: ClientSession,
) {
  if (input.fromLocationId === input.toLocationId) throw new AppError('VALIDATION', 'Choose two different locations.', 400);
  if (input.lines.length === 0) throw new AppError('VALIDATION', 'Add at least one item to transfer.', 400);
  const from = await getLocation(actor, input.fromLocationId);
  const toDoc = await loadLocation(actor.companyId, input.toLocationId);
  const fromBranch = await getBranch(actor, from.branchId);
  const { Branch } = await import('../organization/model');
  const toBranchDoc = await Branch.findOne({ _id: toDoc.branchId, companyId: actor.companyId });
  if (!toBranchDoc) throw new AppError('NOT_FOUND', 'The destination branch does not exist.', 404);
  const toBranch = { name: toBranchDoc.name };

  return inTxn(existing, async (session) => {
    const transferId = new mongoose.Types.ObjectId();
    const number = formatDocNumber('TR', fromBranch.code, financialYearLabel(), await nextSequence(counterKey('transfer', fromBranch.gstin), session));
    const lines = [];
    for (const line of input.lines) {
      if (!Number.isInteger(line.qty) || line.qty < 1) throw new AppError('VALIDATION', 'Transfer quantity must be at least 1.', 400);
      const item = await StockItem.findOne({ _id: line.stockItemId, companyId: actor.companyId });
      if (!item) throw new AppError('NOT_FOUND', 'One of the items does not exist.', 404);
      const product = await Product.findById(item.productId);
      const cost = await wacPaise(String(item._id), fromBranch.id);
      lines.push({ stockItemId: String(item._id), sku: item.sku, name: product?.name ?? item.sku, qty: line.qty, unitCostPaise: cost });
    }
    const movements = [];
    for (const line of lines) {
      movements.push({
        companyId: actor.companyId,
        stockItemId: line.stockItemId,
        locationId: from.id,
        branchId: fromBranch.id,
        qtyChange: -line.qty,
        bucket: 'onHand' as const,
        movementType: 'transfer_out',
        refType: 'transfer',
        refId: String(transferId),
        refNumber: number,
        userId: actor.id,
        reason: `Transfer ${number}`,
      });
      movements.push({
        companyId: actor.companyId,
        stockItemId: line.stockItemId,
        locationId: String(toDoc._id),
        branchId: String(toDoc.branchId),
        qtyChange: line.qty,
        bucket: 'inTransit' as const,
        movementType: 'transfer_in_transit',
        refType: 'transfer',
        refId: String(transferId),
        refNumber: number,
        userId: actor.id,
        reason: `Transfer ${number}`,
      });
    }
    await post(movements, session);
    await StockTransfer.create(
      [
        {
          _id: transferId,
          companyId: actor.companyId,
          number,
          fromLocationId: from.id,
          toLocationId: toDoc._id,
          fromBranchId: fromBranch.id,
          toBranchId: toDoc.branchId,
          fromName: `${fromBranch.name} · ${from.name}`,
          toName: `${toBranch.name} · ${toDoc.name}`,
          lines,
          status: 'in_transit',
          createdBy: actor.id,
        },
      ],
      { session },
    );
    return { id: String(transferId), number, status: 'in_transit' };
  });
}

export async function receiveTransfer(actor: Actor, id: string) {
  const transfer = await StockTransfer.findOne({ _id: id, companyId: actor.companyId });
  if (!transfer) throw new AppError('NOT_FOUND', 'That transfer does not exist.', 404);
  if (transfer.status !== 'in_transit') throw new AppError('CONFLICT', 'This transfer is already received.', 409);
  const to = await getLocation(actor, String(transfer.toLocationId));
  const lines = transfer.lines;
  return withTxn(async (session) => {
    const movements = [];
    for (const line of lines) {
      movements.push({
        companyId: actor.companyId,
        stockItemId: line.stockItemId,
        locationId: to.id,
        branchId: to.branchId,
        qtyChange: -line.qty,
        bucket: 'inTransit' as const,
        movementType: 'transfer_received',
        refType: 'transfer',
        refId: String(transfer._id),
        refNumber: String(transfer.number),
        userId: actor.id,
        reason: `Received ${transfer.number}`,
      });
      movements.push({
        companyId: actor.companyId,
        stockItemId: line.stockItemId,
        locationId: to.id,
        branchId: to.branchId,
        qtyChange: line.qty,
        bucket: 'onHand' as const,
        movementType: 'transfer_in',
        unitCostPaise: line.unitCostPaise,
        refType: 'transfer',
        refId: String(transfer._id),
        refNumber: String(transfer.number),
        userId: actor.id,
        reason: `Received ${transfer.number}`,
      });
    }
    await post(movements, session);
    const updated = await StockTransfer.updateOne({ _id: transfer._id, status: 'in_transit' }, { $set: { status: 'received' } }, { session });
    if (updated.modifiedCount === 0) throw new AppError('CONFLICT', 'This transfer is already received. Refresh to see the stock.', 409);
    return { id: String(transfer._id), number: transfer.number, status: 'received' };
  });
}

export async function returnSale(
  actor: Actor,
  input: { invoiceId: string; lines: Array<{ stockItemId: string; qty: number }>; reason: string },
  existing?: ClientSession,
  settlement?: { exchangePaise: number; refundCashPaise: number },
) {
  if (!input.reason.trim()) throw new AppError('VALIDATION', 'Say why the goods are coming back.', 400);
  const found = await Invoice.findOne({ _id: input.invoiceId, companyId: actor.companyId });
  if (!found) throw new AppError('NOT_FOUND', 'That invoice does not exist.', 404);
  assertBranch(actor, String(found.branchId));
  const branch = await getBranch(actor, String(found.branchId));
  await ensureChart(actor.companyId);
  await ensureBranchCash(actor.companyId, branch.id, branch.code);

  const run = async (session: ClientSession) => {
    const invoice = await Invoice.findOne({ _id: found._id, companyId: actor.companyId }).session(session);
    if (!invoice) throw new AppError('NOT_FOUND', 'That invoice does not exist.', 404);
    if (invoice.status === 'cancelled') throw new AppError('CONFLICT', 'A cancelled bill cannot be returned.', 409);
    const lines = invoice.lines.map((line) => ({ ...line }));
    const returned = [];
    for (const request of input.lines) {
      if (!Number.isInteger(request.qty) || request.qty < 1) throw new AppError('VALIDATION', 'Return quantity must be at least 1.', 400);
      const line = lines.find((row) => row.stockItemId === request.stockItemId);
      if (!line) throw new AppError('VALIDATION', 'That item is not on this bill.', 400);
      const already = line.returnedQty ?? 0;
      if (already + request.qty > line.qty) {
        throw new AppError('VALIDATION', `Only ${line.qty - already} of ${line.name} can still be returned.`, 400);
      }
      line.returnedQty = already + request.qty;
      if (line.serialUnitId) await releaseSerialUnit(line.serialUnitId, actor.companyId, session);
      const share = (value: number) => Math.round((value * request.qty) / line.qty);
      returned.push({
        stockItemId: line.stockItemId,
        name: line.name,
        qty: request.qty,
        taxablePaise: share(line.taxablePaise),
        cgstPaise: share(line.cgstPaise),
        sgstPaise: share(line.sgstPaise),
        igstPaise: share(line.igstPaise),
        lineTotalPaise: share(line.lineTotalPaise),
        unitCostPaise: line.unitCostPaise,
      });
    }
    if (returned.length === 0) throw new AppError('VALIDATION', 'Choose at least one item to return.', 400);
    const totalPaise = returned.reduce((sum, line) => sum + line.lineTotalPaise, 0);
    if (actor.limits.maxRefundPaise != null && totalPaise > actor.limits.maxRefundPaise) {
      throw new AppError('REFUND_LIMIT', 'This return is above your refund limit. Ask a manager.', 403);
    }
    const taxablePaise = returned.reduce((sum, line) => sum + line.taxablePaise, 0);
    const cgstPaise = returned.reduce((sum, line) => sum + line.cgstPaise, 0);
    const sgstPaise = returned.reduce((sum, line) => sum + line.sgstPaise, 0);
    const igstPaise = returned.reduce((sum, line) => sum + line.igstPaise, 0);
    const restored = await expandedCostLines(
      actor.companyId,
      branch.id,
      returned.map((line) => ({ stockItemId: line.stockItemId, qty: line.qty, unitCostPaise: line.unitCostPaise })),
    );
    const cogsPaise = restored.reduce((sum, line) => sum + line.unitCostPaise * line.qty, 0);
    const noteId = new mongoose.Types.ObjectId();
    const number = formatDocNumber('CN', branch.code, financialYearLabel(), await nextSequence(counterKey('credit', branch.gstin), session));

    await post(
      restored.map((line) => ({
        companyId: actor.companyId,
        stockItemId: line.stockItemId,
        locationId: String(invoice.locationId),
        branchId: branch.id,
        qtyChange: line.qty,
        bucket: 'onHand' as const,
        movementType: 'sale_return',
        unitCostPaise: line.unitCostPaise,
        refType: 'creditNote',
        refId: String(noteId),
        refNumber: number,
        userId: actor.id,
        reason: input.reason,
      })),
      session,
    );

    const againstDue = Math.min(invoice.balancePaise, totalPaise);
    const naturalRefund = totalPaise - againstDue;
    const refundCash = settlement ? settlement.refundCashPaise : naturalRefund;
    const exchangePaise = settlement?.exchangePaise ?? 0;
    const paidMethods = [...new Set(invoice.payments.map((payment) => payment.method))];
    const onlyMethod = paidMethods.length === 1 ? paidMethods[0] : 'cash';
    const customerId = invoice.get('customerId') as mongoose.Types.ObjectId | null;
    const refundMethod = (onlyMethod === 'wallet' && !customerId) || onlyMethod === 'exchange' ? 'cash' : (onlyMethod ?? 'cash');
    if (refundMethod === 'wallet' && refundCash) {
      await Customer.updateOne({ _id: customerId, companyId: actor.companyId }, { $inc: { walletPaise: refundCash } }, { session });
    }
    invoice.lines = lines;
    invoice.balancePaise = invoice.balancePaise - againstDue;
    if (againstDue > 0 && invoice.balancePaise === 0) invoice.status = 'paid';
    invoice.markModified('lines');
    await invoice.save({ session });

    await CreditNote.create(
      [
        {
          _id: noteId,
          companyId: actor.companyId,
          branchId: branch.id,
          invoiceId: invoice._id,
          invoiceNumber: invoice.number,
          number,
          lines: returned,
          taxablePaise,
          cgstPaise,
          sgstPaise,
          igstPaise,
          totalPaise,
          refundMethod,
          refundCashPaise: refundCash,
          reason: input.reason,
          createdBy: actor.id,
        },
      ],
      { session },
    );

    const journal = [
      { accountId: await accountId(actor.companyId, 'SALES', session), debitPaise: taxablePaise, creditPaise: 0, narration: number },
    ];
    if (cgstPaise) journal.push({ accountId: await accountId(actor.companyId, 'OUT_CGST', session), debitPaise: cgstPaise, creditPaise: 0, narration: number });
    if (sgstPaise) journal.push({ accountId: await accountId(actor.companyId, 'OUT_SGST', session), debitPaise: sgstPaise, creditPaise: 0, narration: number });
    if (igstPaise) journal.push({ accountId: await accountId(actor.companyId, 'OUT_IGST', session), debitPaise: igstPaise, creditPaise: 0, narration: number });
    const creditSide = taxablePaise + cgstPaise + sgstPaise + igstPaise;
    const gap = totalPaise - creditSide;
    if (gap > 0) journal.push({ accountId: await accountId(actor.companyId, 'ROUND', session), debitPaise: gap, creditPaise: 0, narration: number });
    if (gap < 0) journal.push({ accountId: await accountId(actor.companyId, 'ROUND', session), debitPaise: 0, creditPaise: -gap, narration: number });
    if (againstDue) journal.push({ accountId: await accountId(actor.companyId, 'RECEIVABLE', session), debitPaise: 0, creditPaise: againstDue, narration: number });
    if (exchangePaise) {
      journal.push({ accountId: await accountId(actor.companyId, 'EXCHANGE', session), debitPaise: 0, creditPaise: exchangePaise, narration: number });
    }
    if (refundCash) {
      journal.push({
        accountId: await accountId(
          actor.companyId,
          paymentAccountCode(['upi', 'card', 'bank', 'wallet'].includes(refundMethod) ? (refundMethod as 'upi' | 'card' | 'bank' | 'wallet') : 'cash', branch.code),
          session,
        ),
        debitPaise: 0,
        creditPaise: refundCash,
        narration: number,
      });
    }
    if (cogsPaise > 0) {
      journal.push({ accountId: await accountId(actor.companyId, 'INVENTORY', session), debitPaise: cogsPaise, creditPaise: 0, narration: number });
      journal.push({ accountId: await accountId(actor.companyId, 'COGS', session), debitPaise: 0, creditPaise: cogsPaise, narration: number });
    }
    await postJournal({ companyId: actor.companyId, branchId: branch.id, sourceType: 'creditNote', sourceId: String(noteId), date: new Date(), lines: journal }, session);
    return { id: String(noteId), number, totalPaise, refundCashPaise: refundCash };
  };
  return inTxn(existing, run);
}

function inTxn<T>(existing: ClientSession | undefined, run: (session: ClientSession) => Promise<T>): Promise<T> {
  return existing ? run(existing) : withTxn(run);
}

export async function exchangeSale(
  actor: Actor,
  input: {
    invoiceId: string;
    lines: Array<{ stockItemId: string; qty: number }>;
    locationId: string;
    newLines: Array<{ stockItemId: string; qty: number; serialUnitId?: string }>;
    method: 'cash' | 'upi' | 'card' | 'bank';
    reason: string;
  },
  session: ClientSession,
) {
  const { quoteBill, completeBill } = await import('../pos/billing');
  const invoice = await Invoice.findOne({ _id: input.invoiceId, companyId: actor.companyId }).session(session);
  if (!invoice) throw new AppError('NOT_FOUND', 'That invoice does not exist.', 404);
  const customer = invoice.customerPhone
    ? { customerPhone: invoice.customerPhone, customerName: invoice.customerName, customerGstin: invoice.customerGstin || undefined }
    : {};
  const quoted = await quoteBill(actor, { locationId: input.locationId, lines: input.newLines, payments: [], ...customer });
  let returnPaise = 0;
  for (const request of input.lines) {
    const line = invoice.lines.find((row) => row.stockItemId === request.stockItemId);
    if (!line) throw new AppError('VALIDATION', 'That item is not on this bill.', 400);
    returnPaise += Math.round((line.lineTotalPaise * request.qty) / line.qty);
  }
  const credit = returnPaise - Math.min(invoice.balancePaise, returnPaise);
  const apply = Math.min(credit, quoted.totalPaise);
  const refundPaise = credit - apply;
  const collectPaise = quoted.totalPaise - apply;
  const note = await returnSale(actor, { invoiceId: input.invoiceId, lines: input.lines, reason: input.reason }, session, {
    exchangePaise: apply,
    refundCashPaise: refundPaise,
  });
  const payments: Array<{ method: 'cash' | 'upi' | 'card' | 'bank' | 'exchange'; amountPaise: number }> = [];
  if (apply > 0) payments.push({ method: 'exchange', amountPaise: apply });
  if (collectPaise > 0) payments.push({ method: input.method, amountPaise: collectPaise });
  const bill = await completeBill(actor, {
    locationId: input.locationId,
    lines: input.newLines,
    payments,
    ...customer,
    note: `Exchange against ${note.number}`,
  }, session, { ip: null });
  return { creditNote: note, invoice: bill.body, collectPaise, refundPaise };
}

export async function collectDue(actor: Actor, invoiceId: string, input: { method: 'cash' | 'upi' | 'card' | 'wallet'; amountPaise: number; reference?: string }, existing?: ClientSession) {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 1) throw new AppError('VALIDATION', 'Enter the amount received.', 400);
  const invoice = await Invoice.findOne({ _id: invoiceId, companyId: actor.companyId });
  if (!invoice) throw new AppError('NOT_FOUND', 'That invoice does not exist.', 404);
  assertBranch(actor, String(invoice.branchId));
  if (input.amountPaise > invoice.balancePaise) throw new AppError('VALIDATION', 'That is more than the amount still due.', 400);
  const branch = await getBranch(actor, String(invoice.branchId));
  await ensureChart(actor.companyId);
  await ensureBranchCash(actor.companyId, branch.id, branch.code);
  return inTxn(existing, async (session) => {
    const fresh = await Invoice.findOne({ _id: invoice._id, balancePaise: { $gte: input.amountPaise } }).session(session);
    if (!fresh) throw new AppError('CONFLICT', 'The due amount changed. Reload and try again.', 409);
    if (input.method === 'wallet') {
      const customerId = fresh.get('customerId') as mongoose.Types.ObjectId | null;
      const spent = customerId
        ? await Customer.updateOne(
          { _id: customerId, companyId: actor.companyId, walletPaise: { $gte: input.amountPaise } },
          { $inc: { walletPaise: -input.amountPaise } },
          { session },
        )
        : { modifiedCount: 0 };
      if (spent.modifiedCount !== 1) throw new AppError('VALIDATION', 'The customer wallet does not have enough credit.', 400);
    }
    fresh.balancePaise -= input.amountPaise;
    fresh.amountPaidPaise += input.amountPaise;
    fresh.payments = [...fresh.payments, { method: input.method, amountPaise: input.amountPaise, reference: input.reference, paidAt: new Date().toISOString(), collectedBy: actor.id }];
    fresh.status = fresh.balancePaise === 0 ? 'paid' : 'partially_paid';
    fresh.markModified('payments');
    await fresh.save({ session });
    const receiptId = new mongoose.Types.ObjectId();
    await postJournal(
      {
        companyId: actor.companyId,
        branchId: branch.id,
        sourceType: 'collection',
        sourceId: String(receiptId),
        date: new Date(),
        lines: [
          { accountId: await accountId(actor.companyId, paymentAccountCode(input.method, branch.code), session), debitPaise: input.amountPaise, creditPaise: 0, narration: fresh.number },
          { accountId: await accountId(actor.companyId, 'RECEIVABLE', session), debitPaise: 0, creditPaise: input.amountPaise, narration: fresh.number },
        ],
      },
      session,
    );
    return { id: String(fresh._id), balancePaise: fresh.balancePaise, status: fresh.status };
  });
}

export async function listHolds(actor: Actor) {
  const rows = await HeldBill.find({ companyId: actor.companyId, userId: actor.id }).sort({ createdAt: -1 }).limit(20);
  return { items: rows.map((row) => ({ id: String(row._id), label: row.label, payload: row.payload, createdAt: row.createdAt })) };
}

export async function saveHold(actor: Actor, label: string, payload: unknown) {
  const [doc] = await HeldBill.create([{ companyId: actor.companyId, userId: actor.id, label: label.trim() || 'Held bill', payload }]);
  if (!doc) throw new AppError('INTERNAL', 'Could not hold this bill.', 500);
  return { id: String(doc._id), label: doc.label };
}

export async function takeHold(actor: Actor, id: string) {
  const doc = await HeldBill.findOneAndDelete({ _id: id, companyId: actor.companyId, userId: actor.id });
  if (!doc) throw new AppError('NOT_FOUND', 'That held bill is gone.', 404);
  return { id: String(doc._id), payload: doc.payload };
}

export async function salesReport(actor: Actor, query: ReportQuery = {}) {
  const match = { ...scopedMatch(actor, query, 'createdAt'), status: { $ne: 'cancelled' } };
  const noteMatch = scopedMatch(actor, query, 'createdAt');
  const [dayRows, gstRows, dueRows, noteTotals, dues, notes] = await Promise.all([
    Invoice.aggregate<{ _id: string; bills: number; totalPaise: number; taxPaise: number }>([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: IST_TIMEZONE } },
          bills: { $sum: 1 },
          totalPaise: { $sum: '$totalPaise' },
          taxPaise: { $sum: { $add: ['$cgstPaise', '$sgstPaise', '$igstPaise'] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Invoice.aggregate<{ _id: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number }>([
      { $match: match },
      { $unwind: '$lines' },
      {
        $group: {
          _id: '$lines.gstRate',
          taxablePaise: { $sum: '$lines.taxablePaise' },
          cgstPaise: { $sum: '$lines.cgstPaise' },
          sgstPaise: { $sum: '$lines.sgstPaise' },
          igstPaise: { $sum: '$lines.igstPaise' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Invoice.aggregate<{ duePaise: number }>([
      { $match: { ...match, balancePaise: { $gt: 0 } } },
      { $group: { _id: null, duePaise: { $sum: '$balancePaise' } } },
    ]),
    CreditNote.aggregate<{ returnPaise: number }>([
      { $match: noteMatch },
      { $group: { _id: null, returnPaise: { $sum: '$totalPaise' } } },
    ]),
    Invoice.find({ ...match, balancePaise: { $gt: 0 } }).sort({ createdAt: -1 }).limit(200),
    CreditNote.find(noteMatch).sort({ createdAt: -1 }).limit(200),
  ]);
  return {
    days: dayRows.map((row) => ({ day: row._id, bills: row.bills, totalPaise: row.totalPaise, taxPaise: row.taxPaise })),
    gst: gstRows.map((row) => ({ rate: row._id, taxablePaise: row.taxablePaise, cgstPaise: row.cgstPaise, sgstPaise: row.sgstPaise, igstPaise: row.igstPaise })),
    dues: dues.map((invoice) => ({
      id: String(invoice._id),
      number: invoice.number,
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone,
      balancePaise: invoice.balancePaise,
    })),
    returns: notes.map((note) => ({
      id: String(note._id),
      number: note.number,
      invoiceNumber: note.invoiceNumber,
      totalPaise: note.totalPaise,
      reason: note.reason,
    })),
    salesPaise: dayRows.reduce((sum, row) => sum + row.totalPaise, 0),
    returnPaise: noteTotals[0]?.returnPaise ?? 0,
    netSalesPaise: dayRows.reduce((sum, row) => sum + row.totalPaise, 0) - (noteTotals[0]?.returnPaise ?? 0),
    duePaise: dueRows[0]?.duePaise ?? 0,
  };
}

export async function stockReport(actor: Actor, branchId?: string) {
  const filter: Record<string, unknown> = { companyId: actor.companyId };
  if (branchId) {
    assertBranch(actor, branchId);
    filter.branchId = branchId;
  } else if (actor.branchIds !== 'all') {
    filter.branchId = { $in: actor.branchIds };
  }
  const balances = await InventoryBalance.find(filter).select('stockItemId branchId onHand available damaged inTransit').lean();
  const costs = await ItemCost.find(filter).select('stockItemId branchId wacPaise').lean();
  const costKey = new Map(costs.map((row) => [`${String(row.stockItemId)}:${String(row.branchId)}`, row.wacPaise]));
  const items = await StockItem.find({ companyId: actor.companyId }).select('productId sku minStock reorderQty').lean();
  const products = await Product.find({ companyId: actor.companyId }).select('name').lean();
  const productName = new Map(products.map((product) => [String(product._id), product.name]));
  const itemById = new Map(items.map((item) => [String(item._id), item]));
  const rows = balances.map((balance) => {
    const item = itemById.get(String(balance.stockItemId));
    const wac = costKey.get(`${String(balance.stockItemId)}:${String(balance.branchId)}`) ?? 0;
    return {
      stockItemId: String(balance.stockItemId),
      sku: item?.sku ?? '',
      name: item ? (productName.get(String(item.productId)) ?? item.sku) : 'Item',
      onHand: balance.onHand,
      available: balance.available,
      damaged: balance.damaged,
      inTransit: balance.inTransit,
      valuePaise: balance.onHand * wac,
      reorder: item ? balance.available <= item.minStock : false,
      reorderQty: item?.reorderQty ?? 0,
    };
  });
  return { items: rows, valuePaise: rows.reduce((sum, row) => sum + row.valuePaise, 0) };
}

export async function listJournals(actor: Actor) {
  const filter: Record<string, unknown> = { companyId: actor.companyId };
  if (actor.branchIds !== 'all') filter.branchId = { $in: actor.branchIds };
  const rows = await JournalEntry.find(filter).sort({ date: -1 }).limit(80);
  const accounts = await Account.find({ companyId: actor.companyId });
  const names = new Map(accounts.map((account) => [String(account._id), account.name]));
  return {
    items: rows.map((row) => {
      const doc = row as unknown as {
        _id: mongoose.Types.ObjectId;
        number: string;
        date: Date;
        sourceType: string;
        lines: Array<{ accountId: mongoose.Types.ObjectId; debitPaise: number; creditPaise: number; narration: string }>;
      };
      return {
        id: String(doc._id),
        number: doc.number,
        date: doc.date,
        sourceType: doc.sourceType,
        debitPaise: doc.lines.reduce((sum, line) => sum + line.debitPaise, 0),
        lines: doc.lines.map((line) => ({
          account: names.get(String(line.accountId)) ?? 'Account',
          debitPaise: line.debitPaise,
          creditPaise: line.creditPaise,
          narration: line.narration,
        })),
      };
    }),
  };
}

export async function listAudit(actor: Actor) {
  const rows = await AuditLog.find({ companyId: actor.companyId }).sort({ createdAt: -1 }).limit(80);
  return {
    items: rows.map((row) => ({
      id: String(row._id),
      actorName: row.actorName,
      action: row.action,
      entity: row.entity,
      createdAt: row.createdAt,
    })),
  };
}

export async function searchAll(actor: Actor, q: string) {
  const text = q.trim();
  if (text.length < 2) return { products: [], invoices: [], customers: [] };
  const safe = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(safe, 'i');
  const canSee = (permission: string) => actor.permissions.has(permission);
  const skuMatches = canSee(P.productView)
    ? await StockItem.find({ companyId: actor.companyId, sku: rx }).select('productId').limit(8)
    : [];
  const skuProductIds = skuMatches.map((item) => item.productId);
  const products = canSee(P.productView)
    ? await Product.find({
      companyId: actor.companyId,
      $or: [{ name: rx }, ...(skuProductIds.length ? [{ _id: { $in: skuProductIds } }] : [])],
    }).limit(8)
    : [];
  const invoices = canSee(P.invoiceView) || canSee(P.posBill)
    ? await Invoice.find({
      ...branchScope(actor),
      $or: [{ number: rx }, { customerName: rx }, { customerPhone: text }],
    })
      .sort({ createdAt: -1 })
      .limit(8)
    : [];
  const { Customer } = await import('../customers/model');
  const customers = canSee(P.customerView)
    ? await Customer.find({
      companyId: actor.companyId,
      $or: [{ name: rx }, { phone: text }],
    }).limit(8)
    : [];
  return {
    products: products.map((product) => ({ id: String(product._id), name: product.name })),
    invoices: invoices.map((invoice) => ({ id: String(invoice._id), number: invoice.number, customerName: invoice.customerName })),
    customers: customers.map((customer) => ({ id: String(customer._id), name: customer.name, phone: customer.phone ?? '' })),
  };
}

export async function customerHistory(actor: Actor, customerId: string) {
  const rows = await Invoice.find({ ...branchScope(actor), customerId }).sort({ createdAt: -1 }).limit(30);
  return {
    items: rows.map((row) => ({
      id: String(row._id),
      number: row.number,
      totalPaise: row.totalPaise,
      balancePaise: row.balancePaise,
      status: row.status,
      createdAt: row.createdAt,
    })),
  };
}