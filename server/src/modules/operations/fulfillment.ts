import mongoose, { type ClientSession } from 'mongoose';
import { writeAudit } from '../../core/audit';
import { counterKey, formatGstNumber, nextSequence } from '../../core/counters';
import { AppError } from '../../core/errors';
import { assertBranch } from '../../core/scope';
import { financialYearLabel } from '../../core/time';
import { withTxn } from '../../core/txn';
import type { Actor } from '../../core/types';
import { post, wacPaise, type StockMovement } from '../inventory/service';
import { getBranch, getLocation } from '../organization/service';
import { Product, StockItem, type StockItemDoc } from '../products/model';
import { WarehouseOrder, type WarehouseOrderDoc } from './model';

const OPEN_STATUSES = new Set(['open', 'picking']);
const DONE_STOCK = new Set(['packed', 'shipped', 'picked_up']);

export type FulfillChannel = 'walk_in' | 'website' | 'phone' | 'bulk';
export type FulfillStatus = WarehouseOrderDoc['status'];

/** Expand kit SKUs into component lines (kits never hold stock themselves). */
export async function explodeStockLines(
  companyId: string,
  lines: Array<{ stockItemId: string; qty: number }>,
): Promise<Array<{ stockItemId: string; qty: number }>> {
  const out = new Map<string, number>();
  for (const line of lines) {
    if (!Number.isInteger(line.qty) || line.qty < 1) {
      throw new AppError('VALIDATION', 'Quantity must be a whole number of at least 1.', 400);
    }
    const item = await StockItem.findOne({ _id: line.stockItemId, companyId });
    if (!item) throw new AppError('NOT_FOUND', 'That item does not exist.', 404);
    const components = item.kitComponents ?? [];
    if (components.length === 0) {
      out.set(String(item._id), (out.get(String(item._id)) ?? 0) + line.qty);
      continue;
    }
    for (const part of components) {
      const id = String(part.stockItemId);
      const qty = part.qty * line.qty;
      out.set(id, (out.get(id) ?? 0) + qty);
    }
  }
  return [...out.entries()].map(([stockItemId, qty]) => ({ stockItemId, qty }));
}

/** Kit lines become their components. A plain line keeps the cost from the sale. */
export async function expandedCostLines(
  companyId: string,
  branchId: string,
  lines: Array<{ stockItemId: string; qty: number; unitCostPaise?: number }>,
): Promise<Array<{ stockItemId: string; qty: number; unitCostPaise: number }>> {
  const out: Array<{ stockItemId: string; qty: number; unitCostPaise: number }> = [];
  for (const line of lines) {
    const parts = await explodeStockLines(companyId, [{ stockItemId: line.stockItemId, qty: line.qty }]);
    const plain = parts.length === 1 && parts[0]?.stockItemId === line.stockItemId;
    for (const part of parts) {
      const unitCostPaise = plain && line.unitCostPaise != null ? line.unitCostPaise : await wacPaise(part.stockItemId, branchId);
      const existing = out.find((row) => row.stockItemId === part.stockItemId && row.unitCostPaise === unitCostPaise);
      if (existing) existing.qty += part.qty;
      else out.push({ stockItemId: part.stockItemId, qty: part.qty, unitCostPaise });
    }
  }
  return out;
}

function view(row: WarehouseOrderDoc) {
  return {
    id: String(row._id),
    number: row.number,
    externalRef: row.externalRef,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    channel: row.channel,
    status: row.status,
    locationId: String(row.locationId),
    branchId: String(row.branchId),
    note: row.note,
    reserved: row.reserved,
    stockDeducted: row.stockDeducted,
    lines: row.lines.map((line) => ({
      stockItemId: String(line.stockItemId),
      sku: line.sku,
      name: line.name,
      qty: line.qty,
    })),
    createdAt: row.createdAt ?? null,
  };
}

async function reserveMoves(
  actor: Actor,
  row: WarehouseOrderDoc,
  locationId: string,
  branchId: string,
  session: ClientSession,
  sign: 1 | -1,
): Promise<void> {
  const exploded = await explodeStockLines(
    actor.companyId,
    row.lines.map((line) => ({ stockItemId: String(line.stockItemId), qty: line.qty })),
  );
  const movements: StockMovement[] = exploded.map((line) => ({
    companyId: actor.companyId,
    stockItemId: line.stockItemId,
    locationId,
    branchId,
    qtyChange: sign * line.qty,
    bucket: 'reserved' as const,
    movementType: sign > 0 ? 'fulfillment-reserve' : 'fulfillment-release',
    refType: 'warehouseOrder',
    refId: String(row._id),
    refNumber: row.number,
    userId: actor.id,
    reason: `${sign > 0 ? 'Reserve' : 'Release'} ${row.number}`,
  }));
  await post(movements, session);
}

async function deductMoves(
  actor: Actor,
  row: WarehouseOrderDoc,
  locationId: string,
  branchId: string,
  session: ClientSession,
): Promise<void> {
  const exploded = await explodeStockLines(
    actor.companyId,
    row.lines.map((line) => ({ stockItemId: String(line.stockItemId), qty: line.qty })),
  );
  // Release reservation first, then take from on-hand (available nets to -qty).
  await post(
    exploded.map((line) => ({
      companyId: actor.companyId,
      stockItemId: line.stockItemId,
      locationId,
      branchId,
      qtyChange: -line.qty,
      bucket: 'reserved' as const,
      movementType: 'fulfillment-release',
      refType: 'warehouseOrder',
      refId: String(row._id),
      refNumber: row.number,
      userId: actor.id,
      reason: `Pack release ${row.number}`,
    })),
    session,
  );
  await post(
    exploded.map((line) => ({
      companyId: actor.companyId,
      stockItemId: line.stockItemId,
      locationId,
      branchId,
      qtyChange: -line.qty,
      bucket: 'onHand' as const,
      movementType: 'fulfillment-issue',
      refType: 'warehouseOrder',
      refId: String(row._id),
      refNumber: row.number,
      userId: actor.id,
      reason: `Pack ${row.number}`,
    })),
    session,
  );
}

export async function listWarehouseOrders(actor: Actor, status?: string) {
  const filter: Record<string, unknown> = { companyId: actor.companyId };
  if (actor.branchIds !== 'all') filter.branchId = { $in: actor.branchIds };
  if (status && status !== 'all') filter.status = status;
  const rows = await WarehouseOrder.find(filter).sort({ createdAt: -1 }).limit(100);
  return { items: rows.map(view) };
}

export async function createWarehouseOrder(
  actor: Actor,
  input: {
    locationId: string;
    externalRef?: string;
    customerName?: string;
    customerPhone?: string;
    channel?: FulfillChannel;
    note?: string;
    lines: Array<{ stockItemId: string; qty: number }>;
  },
) {
  if (!input.lines?.length) throw new AppError('VALIDATION', 'Add at least one item.', 400);
  const location = await getLocation(actor, input.locationId);
  const branch = await getBranch(actor, location.branchId);

  const prepared: Array<{ stockItemId: mongoose.Types.ObjectId; sku: string; name: string; qty: number }> = [];
  for (const line of input.lines) {
    if (!Number.isInteger(line.qty) || line.qty < 1) {
      throw new AppError('VALIDATION', 'Quantity must be a whole number of at least 1.', 400);
    }
    const item = await StockItem.findOne({ _id: line.stockItemId, companyId: actor.companyId });
    if (!item || item.status !== 'active') throw new AppError('NOT_FOUND', 'That item does not exist.', 404);
    const product = await Product.findOne({ _id: item.productId, companyId: actor.companyId });
    prepared.push({
      stockItemId: item._id,
      sku: item.sku,
      name: product?.name ?? item.sku,
      qty: line.qty,
    });
  }

  return withTxn(async (session) => {
    const orderId = new mongoose.Types.ObjectId();
    const number = formatGstNumber(
      branch.code,
      financialYearLabel(),
      await nextSequence(counterKey('wh', branch.gstin), session),
    );
    const [row] = await WarehouseOrder.create(
      [
        {
          _id: orderId,
          companyId: actor.companyId,
          branchId: branch.id,
          locationId: location.id,
          number,
          externalRef: (input.externalRef ?? '').trim(),
          customerName: (input.customerName ?? '').trim(),
          customerPhone: (input.customerPhone ?? '').trim(),
          channel: input.channel ?? 'website',
          status: 'open',
          lines: prepared,
          note: (input.note ?? '').trim(),
          reserved: true,
          stockDeducted: false,
          createdBy: actor.id,
        },
      ],
      { session },
    );
    if (!row) throw new AppError('INTERNAL', 'Could not save the warehouse order.', 500);
    await reserveMoves(actor, row, location.id, branch.id, session, 1);
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        branchId: branch.id,
        action: 'create',
        entity: 'warehouseOrder',
        entityId: String(orderId),
        after: { number, lines: prepared.length },
      },
      session,
    );
    return view(row);
  });
}

export async function transitionWarehouseOrder(actor: Actor, id: string, status: FulfillStatus) {
  const row = await WarehouseOrder.findOne({ _id: id, companyId: actor.companyId });
  if (!row) throw new AppError('NOT_FOUND', 'That warehouse order does not exist.', 404);
  assertBranch(actor, String(row.branchId));
  if (row.status === status) return view(row);

  const from = row.status;
  const allowed: Record<string, FulfillStatus[]> = {
    open: ['picking', 'packed', 'cancelled'],
    picking: ['packed', 'cancelled'],
    packed: ['shipped', 'picked_up', 'cancelled'],
    shipped: [],
    picked_up: [],
    cancelled: [],
  };
  if (!allowed[from]?.includes(status)) {
    throw new AppError('VALIDATION', `Cannot move an order from ${from} to ${status}.`, 400);
  }

  return withTxn(async (session) => {
    const fresh = await WarehouseOrder.findOne({ _id: id, companyId: actor.companyId }).session(session);
    if (!fresh) throw new AppError('NOT_FOUND', 'That warehouse order does not exist.', 404);
    if (fresh.status === status) return view(fresh);
    if (fresh.status !== from) throw new AppError('CONFLICT', 'This order changed. Refresh and try again.', 409);

    const locationId = String(fresh.locationId);
    const branchId = String(fresh.branchId);

    if (status === 'cancelled') {
      if (fresh.stockDeducted) {
        throw new AppError('VALIDATION', 'Stock already left the shelf. Create a return instead of cancelling.', 400);
      }
      if (fresh.reserved) {
        await reserveMoves(actor, fresh, locationId, branchId, session, -1);
        fresh.reserved = false;
      }
      fresh.status = 'cancelled';
      await fresh.save({ session });
      return view(fresh);
    }

    if (status === 'picking') {
      fresh.status = 'picking';
      await fresh.save({ session });
      return view(fresh);
    }

    if (DONE_STOCK.has(status)) {
      if (!fresh.stockDeducted) {
        if (!fresh.reserved) throw new AppError('VALIDATION', 'This order has no reservation to pack.', 400);
        await deductMoves(actor, fresh, locationId, branchId, session);
        fresh.reserved = false;
        fresh.stockDeducted = true;
      }
      fresh.status = status;
      await fresh.save({ session });
      return view(fresh);
    }

    throw new AppError('VALIDATION', 'Unsupported status.', 400);
  });
}

export async function stockTake(
  actor: Actor,
  input: { locationId: string; lines: Array<{ stockItemId: string; countedQty: number }>; reason?: string },
) {
  if (!input.lines?.length) throw new AppError('VALIDATION', 'Add at least one counted line.', 400);
  const location = await getLocation(actor, input.locationId);
  const branch = await getBranch(actor, location.branchId);
  const reason = (input.reason ?? 'Stock take').trim() || 'Stock take';
  const { InventoryBalance } = await import('../inventory/model');
  const { adjustStock } = await import('./service');

  const results = [];
  for (const line of input.lines) {
    if (!Number.isInteger(line.countedQty) || line.countedQty < 0) {
      throw new AppError('VALIDATION', 'Counted quantity must be zero or more.', 400);
    }
    const bal = await InventoryBalance.findOne({
      companyId: actor.companyId,
      stockItemId: line.stockItemId,
      locationId: location.id,
    });
    const onHand = bal?.onHand ?? 0;
    const qtyChange = line.countedQty - onHand;
    if (qtyChange === 0) {
      results.push({ stockItemId: line.stockItemId, onHand, countedQty: line.countedQty, qtyChange: 0 });
      continue;
    }
    await adjustStock(actor, {
      locationId: location.id,
      stockItemId: line.stockItemId,
      qtyChange,
      reason: `${reason} (${onHand} → ${line.countedQty})`,
    });
    results.push({ stockItemId: line.stockItemId, onHand, countedQty: line.countedQty, qtyChange });
  }
  void branch;
  return { locationId: location.id, items: results };
}

export async function setKitComponents(
  actor: Actor,
  stockItemId: string,
  components: Array<{ stockItemId: string; qty: number }>,
) {
  const item = await StockItem.findOne({ _id: stockItemId, companyId: actor.companyId });
  if (!item) throw new AppError('NOT_FOUND', 'That item does not exist.', 404);
  const cleaned: StockItemDoc['kitComponents'] = [];
  for (const part of components) {
    if (!Number.isInteger(part.qty) || part.qty < 1) {
      throw new AppError('VALIDATION', 'Each kit part needs a quantity of at least 1.', 400);
    }
    if (part.stockItemId === stockItemId) {
      throw new AppError('VALIDATION', 'A kit cannot include itself.', 400);
    }
    const child = await StockItem.findOne({ _id: part.stockItemId, companyId: actor.companyId });
    if (!child) throw new AppError('NOT_FOUND', 'A kit part does not exist.', 404);
    if ((child.kitComponents ?? []).length > 0) {
      throw new AppError('VALIDATION', 'Nested kits are not supported. Use plain components only.', 400);
    }
    cleaned.push({ stockItemId: child._id, qty: part.qty });
  }
  item.kitComponents = cleaned;
  item.version += 1;
  await item.save();
  return {
    id: String(item._id),
    sku: item.sku,
    kitComponents: cleaned.map((part) => ({ stockItemId: String(part.stockItemId), qty: part.qty })),
  };
}

void OPEN_STATUSES;
