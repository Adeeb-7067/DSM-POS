import { AppError } from '../../core/errors';
import type { Actor } from '../../core/types';
import { PriceList, PriceListItem, type PriceListDoc } from './model';

export interface ResolvePriceInput {
  companyId: string;
  stockItemId: string;
  branchId: string;
  channel: string;
  qty: number;
  customerId?: string | null;
  customerGroupId?: string | null;
  mrpPaise: number;
  defaultSellingPricePaise: number;
}

export interface ResolvedPrice {
  pricePaise: number;
  pricesIncludeTax: boolean;
  source: string;
  mrpPaise: number;
}

function listIsCurrent(list: PriceListDoc, now: Date): boolean {
  if (!list.active) return false;
  if (list.validFrom && list.validFrom > now) return false;
  if (list.validTo && list.validTo < now) return false;
  return true;
}

async function priceOnList(list: PriceListDoc, stockItemId: string, qty: number): Promise<number | null> {
  const row = await PriceListItem.findOne({
    priceListId: list._id,
    stockItemId,
    minQty: { $lte: qty },
  }).sort({ minQty: -1 });
  return row ? row.pricePaise : null;
}

/**
 * First match wins: customer, customer group, channel, branch, company-wide branch list, then the stock item price.
 * The result is never above MRP.
 */
export async function resolve(input: ResolvePriceInput): Promise<ResolvedPrice> {
  const now = new Date();
  const lists = await PriceList.find({ companyId: input.companyId, active: true });
  const current = lists.filter((list) => listIsCurrent(list, now));
  const buckets: Array<{ list: PriceListDoc; source: string }> = [];
  const pushMatches = (type: PriceListDoc['type'], target: string | null | undefined, source: string) => {
    if (!target) return;
    for (const list of current) {
      if (list.type === type && list.targetIds.includes(target)) buckets.push({ list, source });
    }
  };
  pushMatches('customer', input.customerId, 'customer');
  pushMatches('customerGroup', input.customerGroupId, 'customerGroup');
  pushMatches('channel', input.channel, 'channel');
  pushMatches('branch', input.branchId, 'branch');
  for (const list of current) {
    if (list.type === 'branch' && list.targetIds.length === 0) buckets.push({ list, source: 'company' });
  }

  let pricePaise = input.defaultSellingPricePaise;
  let pricesIncludeTax = true;
  let source = 'default';
  for (const bucket of buckets) {
    const found = await priceOnList(bucket.list, input.stockItemId, input.qty);
    if (found != null) {
      pricePaise = found;
      pricesIncludeTax = bucket.list.pricesIncludeTax;
      source = bucket.source;
      break;
    }
  }
  if (pricePaise > input.mrpPaise) pricePaise = input.mrpPaise;
  return { pricePaise, pricesIncludeTax, source, mrpPaise: input.mrpPaise };
}

export async function createPriceList(
  actor: Actor,
  input: {
    name: string;
    type: PriceListDoc['type'];
    targetIds: string[];
    pricesIncludeTax: boolean;
  },
) {
  const [doc] = await PriceList.create([
    {
      companyId: actor.companyId,
      name: input.name,
      type: input.type,
      targetIds: input.targetIds,
      pricesIncludeTax: input.pricesIncludeTax,
      active: true,
      createdBy: actor.id,
    },
  ]);
  if (!doc) throw new AppError('INTERNAL', 'Could not create the price list.', 500);
  return { id: String(doc._id), name: doc.name, type: doc.type, pricesIncludeTax: doc.pricesIncludeTax };
}

export async function addPrice(
  actor: Actor,
  priceListId: string,
  input: { stockItemId: string; minQty: number; pricePaise: number },
) {
  const list = await PriceList.findOne({ _id: priceListId, companyId: actor.companyId });
  if (!list) throw new AppError('NOT_FOUND', 'That price list does not exist.', 404);
  await PriceListItem.findOneAndUpdate(
    { priceListId, stockItemId: input.stockItemId, minQty: input.minQty },
    {
      $set: { pricePaise: input.pricePaise, companyId: actor.companyId },
      $setOnInsert: { priceListId, stockItemId: input.stockItemId, minQty: input.minQty },
    },
    { upsert: true },
  );
  return { ok: true };
}

export async function listPriceLists(actor: Actor) {
  const lists = await PriceList.find({ companyId: actor.companyId }).sort({ name: 1 });
  return {
    items: lists.map((list) => ({
      id: String(list._id),
      name: list.name,
      type: list.type,
      targetIds: list.targetIds,
      pricesIncludeTax: list.pricesIncludeTax,
      active: list.active,
    })),
  };
}
