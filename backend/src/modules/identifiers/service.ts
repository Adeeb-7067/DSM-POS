import { randomBytes } from 'crypto';
import type { ClientSession } from 'mongoose';
import { AppError, duplicateField } from '../../core/errors';
import { writeAudit } from '../../core/audit';
import { withTxn } from '../../core/txn';
import type { Actor } from '../../core/types';
import { getBranch, getLocation } from '../organization/service';
import { availableAt } from '../inventory/service';
import { resolve as resolvePrice } from '../pricing/service';
import { calculateLine } from '../tax/service';
import { Product, StockItem } from '../products/model';
import { Identifier, SerialUnit } from './model';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Opaque shelf code. It identifies the item and nothing else — no price, stock or customer data. */
export function newDsmCode(): string {
  const bytes = randomBytes(12);
  let code = 'DSM1:';
  for (let i = 0; i < 12; i += 1) code += ALPHABET[bytes[i]! & 31];
  return code;
}

/** One label per physical unit. The product SKU stays unsellable. */
export async function issueSerialUnits(
  companyId: string,
  stockItemId: string,
  locationId: string,
  branchId: string,
  qty: number,
  userId: string,
  session: ClientSession,
): Promise<Array<{ id: string; code: string }>> {
  const units: Array<{ id: string; code: string }> = [];
  for (let n = 0; n < qty; n += 1) {
    let saved = false;
    for (let attempt = 0; attempt < 5 && !saved; attempt += 1) {
      const code = newDsmCode();
      try {
        const [unit] = await SerialUnit.create(
          [{ companyId, stockItemId, locationId, branchId, code, status: 'in_stock' }],
          { session },
        );
        if (!unit) throw new AppError('INTERNAL', 'Could not save a unit label.', 500);
        await Identifier.create(
          [{ companyId, code, type: 'serial_qr', stockItemId, serialUnitId: unit._id, status: 'active', createdBy: userId }],
          { session },
        );
        units.push({ id: String(unit._id), code });
        saved = true;
      } catch (err) {
        if (!duplicateField(err)) throw err;
      }
    }
    if (!saved) throw new AppError('INTERNAL', 'Could not issue a unique unit label.', 500);
  }
  return units;
}

export async function takeSerialUnit(id: string, companyId: string, session: ClientSession): Promise<void> {
  const updated = await SerialUnit.updateOne({ _id: id, companyId, status: 'in_stock' }, { $set: { status: 'sold' } }, { session });
  if (updated.modifiedCount !== 1) throw new AppError('CONFLICT', 'That unit was just sold. Scan it again.', 409);
}

export async function releaseSerialUnit(id: string, companyId: string, session: ClientSession): Promise<void> {
  await SerialUnit.updateOne({ _id: id, companyId, status: 'sold' }, { $set: { status: 'in_stock' } }, { session });
}

export async function issueProductQr(
  companyId: string,
  stockItemId: string,
  userId: string,
  session: ClientSession,
): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const code = newDsmCode();
      await Identifier.create(
        [
          {
            companyId,
            code,
            type: 'dsm_qr',
            stockItemId,
            status: 'active',
            createdBy: userId,
          },
        ],
        { session },
      );
      return code;
    } catch (err) {
      if (duplicateField(err) !== 'code') throw err;
    }
  }
  throw new AppError('INTERNAL', 'Could not issue a QR code. Try again.', 500);
}

export async function findByCode(companyId: string, code: string) {
  return Identifier.findOne({ companyId, code: code.trim() });
}

/** Accept the printed DSM code, the same code with a hyphen or no separator, or a wedge scanner's casing. */
export function normalizeScan(raw: string): string {
  const compact = raw.trim().toUpperCase().replace(/\s+/g, '');
  const match = compact.match(/^DSM1[:\-]?([A-Z2-7]{12})$/);
  return match ? `DSM1:${match[1]}` : raw.trim();
}

async function identifierForScan(companyId: string, raw: string) {
  const code = normalizeScan(raw);
  const byCode = await Identifier.findOne({ companyId, code });
  if (byCode) return byCode;
  const sku = raw.trim();
  const item = await StockItem.findOne({
    companyId,
    $or: [{ sku: sku.toUpperCase() }, { sku }, { barcodes: sku }],
  });
  if (!item) return null;
  return Identifier.findOne({ companyId, stockItemId: item._id, type: 'dsm_qr', status: 'active' });
}

export async function activeQrForItem(stockItemId: string) {
  return Identifier.findOne({ stockItemId, type: 'dsm_qr', status: 'active' });
}

export interface ResolvedItem {
  code: string;
  status: 'active' | 'replaced';
  message: string | null;
  stockItemId: string;
  productId: string;
  sku: string;
  name: string;
  variantName: string;
  hsn: string;
  gstRatePercent: number;
  trackingMode: string;
  qrMode: string;
  pricePaise: number;
  mrpPaise: number;
  pricesIncludeTax: boolean;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
  available: number;
  uom: string;
  serialUnitId: string | null;
}

/** Read-only. Scanning twice must not change stock. The bill checks everything again. */
export async function resolveCode(actor: Actor, input: { code: string; locationId: string }): Promise<ResolvedItem> {
  const location = await getLocation(actor, input.locationId);
  const branch = await getBranch(actor, location.branchId);
  const identifier = await identifierForScan(actor.companyId, input.code);
  if (!identifier) {
    throw new AppError('NOT_FOUND', 'No item uses this code. Search by name or SKU, or reprint the label.', 404);
  }
  if (identifier.status === 'revoked') {
    throw new AppError('REVOKED', 'This label was revoked. Reprint a new label from the product page.', 409);
  }
  if (identifier.status === 'replaced') {
    throw new AppError('REPLACED', 'This label was replaced. Please reprint it from the product page.', 409);
  }
  const item = await StockItem.findOne({ _id: identifier.stockItemId, companyId: actor.companyId });
  const product = item ? await Product.findOne({ _id: item.productId, companyId: actor.companyId }) : null;
  if (!item || !product || item.status !== 'active' || product.status === 'inactive' || product.status === 'archived') {
    throw new AppError('ITEM_INACTIVE', 'This item is not for sale. Pick another, or ask a manager to activate it.', 409);
  }
  let serialUnitId: string | null = null;
  if (identifier.type === 'serial_qr' && identifier.serialUnitId) {
    const unit = await SerialUnit.findOne({ _id: identifier.serialUnitId, companyId: actor.companyId });
    if (!unit || unit.status !== 'in_stock') {
      throw new AppError('SERIAL_SOLD', `${product.name} with this label is already sold.`, 409);
    }
    if (String(unit.locationId) !== location.id) {
      throw new AppError('SERIAL_LOCATION', 'This unit is not at this counter.', 409);
    }
    serialUnitId = String(unit._id);
  } else if (product.trackingMode === 'serial') {
    throw new AppError(
      'SERIAL_REQUIRED',
      `${product.name} is tracked by serial number. Scan the serial label on the unit instead of the product code.`,
      409,
    );
  }
  const price = await resolvePrice({
    companyId: actor.companyId,
    stockItemId: String(item._id),
    branchId: branch.id,
    channel: 'pos',
    qty: 1,
    mrpPaise: item.mrpPaise,
    defaultSellingPricePaise: item.defaultSellingPricePaise,
  });
  const tax = calculateLine({
    pricePaise: price.pricePaise,
    qty: 1,
    discountPaise: 0,
    gstRatePercent: product.gstRatePercent,
    pricesIncludeTax: price.pricesIncludeTax,
    sellerState: branch.stateCode,
    placeOfSupplyState: branch.stateCode,
  });
  const available = await availableAt(String(item._id), location.id);
  return {
    code: identifier.code,
    status: 'active' as const,
    message: null,
    stockItemId: String(item._id),
    productId: String(product._id),
    sku: item.sku,
    name: product.name,
    variantName: item.variantName,
    hsn: product.hsn,
    gstRatePercent: product.gstRatePercent,
    trackingMode: product.trackingMode,
    qrMode: product.qrMode,
    pricePaise: price.pricePaise,
    mrpPaise: item.mrpPaise,
    pricesIncludeTax: price.pricesIncludeTax,
    taxablePaise: tax.taxablePaise,
    cgstPaise: tax.cgstPaise,
    sgstPaise: tax.sgstPaise,
    igstPaise: tax.igstPaise,
    lineTotalPaise: tax.lineTotalPaise,
    available,
    uom: item.baseUom,
    serialUnitId,
  };
}

export async function replaceQr(actor: Actor, stockItemId: string, meta: { ip: string | null }) {
  const item = await StockItem.findOne({ _id: stockItemId, companyId: actor.companyId });
  if (!item) throw new AppError('NOT_FOUND', 'That stock item does not exist.', 404);
  return withTxn(async (session) => {
    const current = await Identifier.findOne({ stockItemId, type: 'dsm_qr', status: 'active' }).session(session);
    const code = await issueProductQr(actor.companyId, stockItemId, actor.id, session);
    const created = await Identifier.findOne({ code }).session(session);
    if (current && created) {
      await Identifier.updateOne(
        { _id: current._id },
        { $set: { status: 'replaced', replacedById: created._id } },
        { session },
      );
    }
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        ip: meta.ip,
        action: 'update',
        entity: 'identifier',
        entityId: String(created?._id ?? stockItemId),
        before: { code: current?.code ?? null },
        after: { code },
        reason: 'Label replaced',
      },
      session,
    );
    return { code, previousCode: current?.code ?? null };
  });
}
