import mongoose, { type ClientSession } from 'mongoose';
import { writeAudit } from '../../core/audit';
import { counterKey, formatGstNumber, nextSequence } from '../../core/counters';
import { AppError } from '../../core/errors';
import { financialYearLabel } from '../../core/time';
import type { Actor } from '../../core/types';
import { accountId, paymentAccountCode, postJournal } from '../accounting/service';
import { Customer } from '../customers/model';
import { upsertByPhone } from '../customers/service';
import { activeQrForItem } from '../identifiers/service';
import { post, wacPaise } from '../inventory/service';
import { expandedCostLines } from '../operations/fulfillment';
import { takeSerialUnit } from '../identifiers/service';
import { SerialUnit } from '../identifiers/model';
import { Company, DEFAULT_COMPANY_SETTINGS } from '../organization/model';
import { getBranch, getLocation } from '../organization/service';
import { resolve as resolvePrice } from '../pricing/service';
import { loadSellableItem } from '../products/service';
import { Invoice, type InvoiceLine } from '../sales/model';
import { calculateLine, roundInvoiceTotal } from '../tax/service';
import { actorForPin } from '../users/authService';
import { assertPinApprovalAllowed, recordPinApproval } from '../../middleware/rateLimit';

const SHIPPING_CAP_PAISE = 1_000_000;

export interface BillInput {
  locationId: string;
  lines: Array<{ stockItemId: string; qty: number; serialUnitId?: string }>;
  discountPaise?: number;
  payments: Array<{ method: 'cash' | 'upi' | 'card' | 'bank' | 'exchange'; amountPaise: number; reference?: string }>;
  customerPhone?: string;
  customerName?: string;
  customerGstin?: string;
  shippingPaise?: number;
  extraDiscountPaise?: number;
  couponCode?: string;
  salesperson?: string;
  note?: string;
  approval?: { pin: string; reason: string };
}

interface CustomerSnap {
  id: string;
  name: string;
  phone: string;
  gstin: string;
  customerGroupId: string;
}

async function priceCart(actor: Actor, input: BillInput, customer: CustomerSnap | null) {
  const location = await getLocation(actor, input.locationId);
  if (!location.sellable) {
    throw new AppError('VALIDATION', 'This counter is not on a sellable location. Use Store Floor.', 400);
  }
  const branch = await getBranch(actor, location.branchId);
  const customerId = customer?.id ?? null;
  const customerName = customer?.name ?? 'Walk-in';
  const customerPhone = customer?.phone ?? '';
  const customerGstin = customer?.gstin ?? '';
  const customerGroupId = customer?.customerGroupId || null;
  let place = branch.stateCode;
  if (customerGstin.length >= 2) place = customerGstin.slice(0, 2);

  const prepared = [];
  for (const line of input.lines) {
    if (!Number.isInteger(line.qty) || line.qty < 1) {
      throw new AppError('VALIDATION', 'Quantity must be a whole number of at least 1.', 400);
    }
    const { item, product } = await loadSellableItem(actor.companyId, line.stockItemId);
    if (product.trackingMode === 'serial') {
      if (!line.serialUnitId || line.qty !== 1) {
        throw new AppError(
          'SERIAL_REQUIRED',
          `${product.name} is tracked by serial number. Scan the unit label from goods receipt.`,
          409,
        );
      }
      const unit = await SerialUnit.findOne({
        _id: line.serialUnitId,
        companyId: actor.companyId,
        stockItemId: item._id,
        locationId: location.id,
        status: 'in_stock',
      });
      if (!unit) throw new AppError('SERIAL_SOLD', `${product.name} with this label is not in stock at this counter.`, 409);
    }
    const price = await resolvePrice({
      companyId: actor.companyId,
      stockItemId: String(item._id),
      branchId: branch.id,
      channel: 'pos',
      qty: line.qty,
      customerId,
      customerGroupId,
      mrpPaise: item.mrpPaise,
      defaultSellingPricePaise: item.defaultSellingPricePaise,
    });
    const cost = await wacPaise(String(item._id), branch.id);
    if (cost > 0 && price.pricePaise < cost && !actor.limits.canSellBelowCost && !actor.permissions.has('sales.price.belowCost')) {
      throw new AppError('BELOW_COST', `${product.name} is priced below cost. Ask a manager to approve it.`, 403);
    }
    const qr = await activeQrForItem(String(item._id));
    prepared.push({ item, product, price, qty: line.qty, cost, qr: qr?.code ?? null, gross: price.pricePaise * line.qty, serialUnitId: line.serialUnitId });
  }

  const grossTotal = prepared.reduce((sum, line) => sum + line.gross, 0);
  let discount = (input.discountPaise ?? 0) + (input.extraDiscountPaise ?? 0);
  if (discount > grossTotal) {
    throw new AppError('VALIDATION', `Discount ₹${(discount / 100).toFixed(2)} is more than the bill ₹${(grossTotal / 100).toFixed(2)}.`, 400);
  }
  if ((input.shippingPaise ?? 0) > SHIPPING_CAP_PAISE) {
    throw new AppError('VALIDATION', 'Shipping can be at most ₹10,000 on one bill.', 400);
  }
  if (input.couponCode?.trim()) {
    const { DeskRecord } = await import('../desk/model');
    const promo = await DeskRecord.findOne({
      companyId: actor.companyId,
      kind: 'promo',
      title: input.couponCode.trim().toUpperCase(),
      status: { $ne: 'inactive' },
    });
    if (!promo) throw new AppError('NOT_FOUND', 'That promo code is not active.', 404);
    const percent = Number((promo.data as { percent?: number } | undefined)?.percent ?? 0);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      throw new AppError('VALIDATION', 'This promo code has an invalid percent off. Ask a manager to correct it.', 400);
    }
    discount += percent > 0 ? Math.round((grossTotal * percent) / 100) : promo.amountPaise;
  }
  if (discount > grossTotal) discount = grossTotal;
  if (discount < 0 || discount > grossTotal) {
    throw new AppError('VALIDATION', 'Discount cannot be negative or more than the bill.', 400);
  }
  let approver: { id: string; name: string } | null = null;
  const limit = actor.limits.maxDiscountPercent;
  const overLimit = limit != null && grossTotal > 0 && discount * 100 > limit * grossTotal;
  if (overLimit) {
    const pin = input.approval?.pin?.trim() ?? '';
    const reason = input.approval?.reason?.trim() ?? '';
    if (!pin || reason.length < 3) {
      throw new AppError(
        'DISCOUNT_LIMIT',
        `Your discount limit is ${limit}%. Ask a manager to approve it with their PIN and a reason.`,
        403,
        { maxDiscountPercent: limit },
      );
    }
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
    if (manager.id === actor.id) {
      throw new AppError('FORBIDDEN', 'You cannot approve a discount on your own bill.', 403);
    }
    const cap = manager.limits.maxDiscountPercent;
    if (cap != null && discount * 100 > cap * grossTotal) {
      throw new AppError(
        'DISCOUNT_LIMIT',
        `That PIN can approve up to ${cap}%. Reduce the discount or ask someone with a higher limit.`,
        403,
        { maxDiscountPercent: cap },
      );
    }
    approver = { id: manager.id, name: manager.name };
  }
  const shares = allocate(prepared.map((line) => line.gross), discount);
  const invoiceLines: InvoiceLine[] = prepared.map((line, index) => {
    const tax = calculateLine({
      pricePaise: line.price.pricePaise,
      qty: line.qty,
      discountPaise: shares[index] ?? 0,
      gstRatePercent: line.product.gstRatePercent,
      pricesIncludeTax: line.price.pricesIncludeTax,
      sellerState: branch.stateCode,
      placeOfSupplyState: place,
    });
    return {
      stockItemId: String(line.item._id),
      sku: line.item.sku,
      name: line.product.name,
      variantName: line.item.variantName,
      hsn: line.product.hsn,
      qty: line.qty,
      uom: line.item.baseUom,
      unitPricePaise: line.price.pricePaise,
      discountPaise: shares[index] ?? 0,
      taxablePaise: tax.taxablePaise,
      gstRate: line.product.gstRatePercent,
      cgstPaise: tax.cgstPaise,
      sgstPaise: tax.sgstPaise,
      igstPaise: tax.igstPaise,
      cessPaise: 0,
      lineTotalPaise: tax.lineTotalPaise,
      unitCostPaise: line.cost,
      identifierCode: line.qr,
      serialUnitId: line.serialUnitId,
    };
  });

  const shippingPaise = input.shippingPaise ?? 0;
  const exact = invoiceLines.reduce((sum, line) => sum + line.lineTotalPaise, 0) + shippingPaise;
  const { totalPaise, roundOffPaise } = roundInvoiceTotal(exact);
  const taxablePaise = invoiceLines.reduce((sum, line) => sum + line.taxablePaise, 0);
  const cgstPaise = invoiceLines.reduce((sum, line) => sum + line.cgstPaise, 0);
  const sgstPaise = invoiceLines.reduce((sum, line) => sum + line.sgstPaise, 0);
  const igstPaise = invoiceLines.reduce((sum, line) => sum + line.igstPaise, 0);
  return {
    location,
    branch,
    place,
    customerId,
    customerName,
    customerPhone,
    customerGstin,
    invoiceLines,
    prepared,
    shippingPaise,
    totalPaise,
    roundOffPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    approver,
  };
}

export async function quoteBill(actor: Actor, input: BillInput) {
  if (input.lines.length === 0) {
    throw new AppError('VALIDATION', 'Add at least one item before completing the bill.', 400);
  }
  let customer: CustomerSnap | null = null;
  if (input.customerPhone) {
    const doc = await Customer.findOne({ companyId: actor.companyId, phone: input.customerPhone });
    if (doc) {
      customer = {
        id: String(doc._id),
        name: doc.name,
        phone: doc.phone ?? input.customerPhone,
        gstin: doc.gstin,
        customerGroupId: doc.customerGroupId,
      };
    }
  }
  const priced = await priceCart(actor, input, customer);
  return {
    totalPaise: priced.totalPaise,
    taxablePaise: priced.taxablePaise,
    cgstPaise: priced.cgstPaise,
    sgstPaise: priced.sgstPaise,
    igstPaise: priced.igstPaise,
    roundOffPaise: priced.roundOffPaise,
    shippingPaise: priced.shippingPaise,
    lines: priced.invoiceLines.map((line) => ({
      stockItemId: line.stockItemId,
      name: line.name,
      qty: line.qty,
      unitPricePaise: line.unitPricePaise,
      lineTotalPaise: line.lineTotalPaise,
      gstRate: line.gstRate,
    })),
  };
}

function allocate(grosses: number[], discount: number): number[] {
  const total = grosses.reduce((sum, value) => sum + value, 0);
  if (discount <= 0) return grosses.map(() => 0);
  let used = 0;
  return grosses.map((gross, index) => {
    if (index === grosses.length - 1) return discount - used;
    const share = Math.floor((discount * gross) / total);
    used += share;
    return share;
  });
}

export async function completeBill(
  actor: Actor,
  input: BillInput,
  session: ClientSession,
  meta: { ip: string | null },
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (input.lines.length === 0) {
    throw new AppError('VALIDATION', 'Add at least one item before completing the bill.', 400);
  }
  let customer: CustomerSnap | null = null;
  if (input.customerPhone) {
    const saved = await upsertByPhone(actor, {
      phone: input.customerPhone,
      name: input.customerName,
      gstin: input.customerGstin,
    }, session);
    customer = {
      id: String(saved._id),
      name: saved.name,
      phone: saved.phone ?? input.customerPhone,
      gstin: saved.gstin,
      customerGroupId: saved.customerGroupId,
    };
  }
  const priced = await priceCart(actor, input, customer);
  const {
    location,
    branch,
    place,
    customerId,
    customerName,
    customerPhone,
    customerGstin,
    invoiceLines,
    prepared,
    shippingPaise,
    totalPaise,
    roundOffPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    approver,
  } = priced;
  const paid = input.payments.reduce((sum, payment) => sum + payment.amountPaise, 0);
  if (paid > totalPaise) {
    throw new AppError('PAYMENT_MISMATCH', 'The amount collected is more than the bill. Adjust the payment and try again.', 400, {
      totalPaise,
      paidPaise: paid,
    });
  }
  if (paid !== totalPaise && !input.customerPhone) {
    throw new AppError(
      'PAYMENT_MISMATCH',
      'A part payment or pay-later bill needs the customer phone. Otherwise collect the full amount.',
      400,
      { totalPaise, paidPaise: paid },
    );
  }
  const balancePaise = totalPaise - paid;
  if (balancePaise > 0) {
    if (!customerId) {
      throw new AppError('PAYMENT_MISMATCH', 'A part payment or pay-later bill needs the customer phone.', 400);
    }
    const customer = await Customer.findById(customerId).session(session);
    const limit = customer?.creditLimitPaise ?? 0;
    if (limit <= 0) {
      if (!actor.permissions.has('sales.invoice.create')) {
        throw new AppError(
          'CREDIT_LIMIT',
          'This customer has no credit limit. Collect the full amount, or ask a manager to set a credit limit.',
          403,
        );
      }
    } else {
      const openDue = await Invoice.aggregate([
        {
          $match: {
            companyId: new mongoose.Types.ObjectId(actor.companyId),
            customerId: new mongoose.Types.ObjectId(customerId),
            status: { $ne: 'cancelled' },
            balancePaise: { $gt: 0 },
          },
        },
        { $group: { _id: null, due: { $sum: '$balancePaise' } } },
      ]).session(session);
      const alreadyDue = openDue[0]?.due ?? 0;
      if (alreadyDue + balancePaise > limit) {
        throw new AppError(
          'CREDIT_LIMIT',
          `Credit limit is ₹${(limit / 100).toFixed(2)}. Open dues plus this bill would exceed it.`,
          403,
          { creditLimitPaise: limit, openDuePaise: alreadyDue, balancePaise },
        );
      }
    }
  }

  const company = await Company.findById(actor.companyId).session(session).lean();
  const companySettings = { ...DEFAULT_COMPANY_SETTINGS, ...(company?.settings ?? {}) };
  const invoiceId = new mongoose.Types.ObjectId();
  const number = formatGstNumber(
    companySettings.invoicePrefix || branch.code,
    financialYearLabel(),
    await nextSequence(counterKey('invoice', branch.gstin), session),
  );

  for (const line of invoiceLines) {
    if (line.serialUnitId) await takeSerialUnit(line.serialUnitId, actor.companyId, session);
  }
  const stockLines = await expandedCostLines(
    actor.companyId,
    branch.id,
    prepared.map((line) => ({ stockItemId: String(line.item._id), qty: line.qty, unitCostPaise: line.cost })),
  );
  await post(
    stockLines.map((line) => ({
      companyId: actor.companyId,
      stockItemId: line.stockItemId,
      locationId: location.id,
      branchId: branch.id,
      qtyChange: -line.qty,
      bucket: 'onHand' as const,
      movementType: 'sale',
      refType: 'invoice',
      refId: String(invoiceId),
      refNumber: number,
      userId: actor.id,
      reason: `Sale ${number}`,
    })),
    session,
  );

  const cogsPaise = stockLines.reduce((sum, line) => sum + line.unitCostPaise * line.qty, 0);

  await Invoice.create(
    [
      {
        _id: invoiceId,
        companyId: actor.companyId,
        branchId: branch.id,
        locationId: location.id,
        gstin: branch.gstin,
        number,
        seriesKey: counterKey('invoice', branch.gstin),
        channel: 'pos',
        placeOfSupplyState: place,
        customerId,
        customerName,
        customerPhone,
        customerGstin,
        lines: invoiceLines,
        taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        roundOffPaise,
        totalPaise,
        amountPaidPaise: paid,
        balancePaise,
        payments: input.payments,
        shippingPaise,
        couponCode: input.couponCode?.trim().toUpperCase() ?? '',
        salesperson: companySettings.allowAssignSalesperson === false ? actor.name : input.salesperson?.trim() || actor.name,
        note: input.note ?? '',
        status: balancePaise === 0 ? 'paid' : paid === 0 ? 'posted' : 'partially_paid',
        createdBy: actor.id,
      },
    ],
    { session },
  );

  const salesId = await accountId(actor.companyId, 'SALES', session);
  const lines = [{ accountId: salesId, debitPaise: 0, creditPaise: taxablePaise + shippingPaise, narration: number }];
  for (const payment of input.payments) {
    const code = paymentAccountCode(payment.method, branch.code);
    lines.unshift({
      accountId: await accountId(actor.companyId, code, session),
      debitPaise: payment.amountPaise,
      creditPaise: 0,
      narration: number,
    });
  }
  if (balancePaise > 0) {
    lines.unshift({ accountId: await accountId(actor.companyId, 'RECEIVABLE', session), debitPaise: balancePaise, creditPaise: 0, narration: number });
  }
  if (cgstPaise) lines.push({ accountId: await accountId(actor.companyId, 'OUT_CGST', session), debitPaise: 0, creditPaise: cgstPaise, narration: number });
  if (sgstPaise) lines.push({ accountId: await accountId(actor.companyId, 'OUT_SGST', session), debitPaise: 0, creditPaise: sgstPaise, narration: number });
  if (igstPaise) lines.push({ accountId: await accountId(actor.companyId, 'OUT_IGST', session), debitPaise: 0, creditPaise: igstPaise, narration: number });
  if (roundOffPaise > 0) lines.push({ accountId: await accountId(actor.companyId, 'ROUND', session), debitPaise: 0, creditPaise: roundOffPaise, narration: number });
  if (roundOffPaise < 0) lines.push({ accountId: await accountId(actor.companyId, 'ROUND', session), debitPaise: -roundOffPaise, creditPaise: 0, narration: number });
  if (cogsPaise > 0) {
    lines.push({ accountId: await accountId(actor.companyId, 'COGS', session), debitPaise: cogsPaise, creditPaise: 0, narration: number });
    lines.push({ accountId: await accountId(actor.companyId, 'INVENTORY', session), debitPaise: 0, creditPaise: cogsPaise, narration: number });
  }
  await postJournal(
    { companyId: actor.companyId, branchId: branch.id, sourceType: 'invoice', sourceId: String(invoiceId), date: new Date(), lines },
    session,
  );
  await writeAudit(
    {
      companyId: actor.companyId,
      userId: actor.id,
      actorName: actor.name,
      role: actor.roleNames.join(', '),
      branchId: branch.id,
      ip: meta.ip,
      action: 'create',
      entity: 'invoice',
      entityId: String(invoiceId),
      after: { number, totalPaise, approvedBy: approver?.name ?? null },
      reason: approver ? input.approval?.reason?.trim() ?? null : null,
    },
    session,
  );

  return {
    status: 201,
    body: {
      id: String(invoiceId),
      number,
      branchCode: branch.code,
      branchName: branch.name,
      gstin: branch.gstin,
      placeOfSupplyState: place,
      seller: {
        name: company?.legalName || branch.name,
        addressLine1: branch.addressLine1,
        addressLine2: branch.addressLine2,
        city: branch.city,
        state: branch.state,
        pincode: branch.pincode,
        phone: branch.phone || companySettings.phone,
        email: companySettings.email,
        gstin: branch.gstin,
      },
      invoiceMeta: {
        logoUrl: company?.logoUrl ?? '',
        paymentTerms: companySettings.paymentTerms,
        invoiceNotes: companySettings.invoiceNotes,
        bankDetails: companySettings.bankDetails,
        termsAndConditions: companySettings.termsAndConditions,
        printStyle: companySettings.printStyle,
      },
      customerName,
      customerPhone,
      customerGstin,
      lines: invoiceLines,
      taxablePaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      roundOffPaise,
      totalPaise,
      shippingPaise,
      paidPaise: paid,
      balancePaise,
      payments: input.payments,
      createdAt: new Date().toISOString(),
    },
  };
}
