import { AppError, duplicateField } from '../../core/errors';
import { writeAudit } from '../../core/audit';
import { pageResult, withCursor } from '../../core/page';
import { P } from '../../core/permissions';
import { withTxn } from '../../core/txn';
import type { Actor } from '../../core/types';
import { issueProductQr, findByCode, activeQrForItem } from '../identifiers/service';
import { Brand, Category, PriceHistory, Product, StockItem, type ProductDoc, type StockItemDoc } from './model';
import { PriceList, PriceListItem } from '../pricing/model';

export interface VariantInput {
  sku: string;
  variantName: string;
  attributes?: Record<string, string>;
  mrpPaise: number;
  sellingPricePaise: number;
  barcode?: string;
}

export interface CreateProductInput {
  name: string;
  categoryId?: string | null;
  brandId?: string | null;
  manufacturer?: string;
  mpn?: string;
  description?: string;
  hsn: string;
  gstRatePercent: number;
  trackingMode?: 'none' | 'batch' | 'serial';
  sku?: string;
  mrpPaise?: number;
  sellingPricePaise?: number;
  uom?: string;
  variants?: VariantInput[];
  minStock?: number;
  reorderQty?: number;
  costPaise?: number | null;
  imageUrl?: string;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
}

function canSeeCost(actor: Actor): boolean {
  return actor.permissions.has(P.costView);
}

function stockView(item: StockItemDoc, qr: string | null, actor: Actor) {
  return {
    id: String(item._id),
    sku: item.sku,
    variantName: item.variantName,
    attributes: item.variantAttributes,
    barcodes: item.barcodes,
    uom: item.baseUom,
    mrpPaise: item.mrpPaise,
    sellingPricePaise: item.defaultSellingPricePaise,
    ...(canSeeCost(actor) ? { costPaise: item.lastPurchaseCostPaise } : {}),
    minStock: item.minStock,
    reorderQty: item.reorderQty,
    kitComponents: (item.kitComponents ?? []).map((part) => ({
      stockItemId: String(part.stockItemId),
      qty: part.qty,
    })),
    status: item.status,
    qr,
    version: item.version,
  };
}

function productView(product: ProductDoc) {
  return {
    id: String(product._id),
    name: product.name,
    slug: product.slug,
    categoryId: product.categoryId ? String(product.categoryId) : null,
    brandId: product.brandId ? String(product.brandId) : null,
    manufacturer: product.manufacturer,
    mpn: product.mpn,
    description: product.description,
    hsn: product.hsn,
    imageUrl: product.imageUrl ?? '',
    wholesalePaise: product.wholesalePaise ?? 0,
    discountPercent: product.discountPercent ?? 0,
    barcodeType: product.barcodeType ?? 'EAN13',
    validUntil: product.validUntil ?? '',
    gstRatePercent: product.gstRatePercent,
    trackingMode: product.trackingMode,
    qrMode: product.qrMode,
    status: product.status,
    version: product.version,
  };
}

export async function createCategory(actor: Actor, name: string, parentId?: string) {
  const slug = slugify(parentId ? `${parentId}-${name}` : name);
  const [doc] = await Category.create([{ companyId: actor.companyId, name: name.trim(), slug, parentId: parentId ?? null, status: 'active' }]);
  if (!doc) throw new AppError('INTERNAL', 'Could not create the category.', 500);
  return { id: String(doc._id), name: doc.name, slug: doc.slug, parentId: parentId ?? null };
}

export async function listCategories(actor: Actor) {
  const rows = await Category.find({ companyId: actor.companyId, status: 'active' }).sort({ name: 1 });
  return { items: rows.map((row) => ({ id: String(row._id), name: row.name, slug: row.slug, parentId: row.parentId ? String(row.parentId) : null })) };
}

export async function createBrand(actor: Actor, name: string) {
  const [doc] = await Brand.create([{ companyId: actor.companyId, name: name.trim(), status: 'active' }]);
  if (!doc) throw new AppError('INTERNAL', 'Could not create the brand.', 500);
  return { id: String(doc._id), name: doc.name };
}

export async function listBrands(actor: Actor) {
  const rows = await Brand.find({ companyId: actor.companyId, status: 'active' }).sort({ name: 1 });
  return { items: rows.map((row) => ({ id: String(row._id), name: row.name })) };
}

async function uniqueSlug(companyId: string, name: string): Promise<string> {
  const base = slugify(name) || 'item';
  let slug = base;
  let n = 2;
  while (await Product.exists({ companyId, slug })) {
    slug = `${base}-${n}`;
    n += 1;
  }
  return slug;
}

export async function createProduct(actor: Actor, input: CreateProductInput, meta: { ip: string | null }) {
  const tracking = input.trackingMode ?? 'none';
  const variants: VariantInput[] =
    input.variants && input.variants.length > 0
      ? input.variants
      : [
          {
            sku: input.sku ?? '',
            variantName: '',
            mrpPaise: input.mrpPaise ?? 0,
            sellingPricePaise: input.sellingPricePaise ?? 0,
          },
        ];
  if (variants.some((variant) => !variant.sku.trim())) {
    throw new AppError('VALIDATION', 'Every item needs a SKU.', 400);
  }
  for (const variant of variants) {
    if (variant.sellingPricePaise < 1) {
      throw new AppError('VALIDATION', `${variant.sku}: selling price must be more than ₹0.`, 400);
    }
    if (variant.sellingPricePaise > variant.mrpPaise) {
      throw new AppError('VALIDATION', `${variant.sku}: selling price cannot be above MRP.`, 400);
    }
  }
  const slug = await uniqueSlug(actor.companyId, input.name);
  try {
    return await withTxn(async (session) => {
      const [product] = await Product.create(
        [
          {
            companyId: actor.companyId,
            name: input.name.trim(),
            slug,
            categoryId: input.categoryId ?? null,
            brandId: input.brandId ?? null,
            manufacturer: input.manufacturer ?? '',
            mpn: input.mpn ?? '',
            description: input.description ?? '',
            hsn: input.hsn.trim(),
            imageUrl: input.imageUrl ?? '',
            gstRatePercent: input.gstRatePercent,
            trackingMode: tracking,
            qrMode: tracking === 'serial' ? 'unit' : 'product',
            status: 'active',
            createdBy: actor.id,
          },
        ],
        { session },
      );
      if (!product) throw new AppError('INTERNAL', 'Could not create the product.', 500);
      const stockItems = [];
      for (const variant of variants) {
        const [item] = await StockItem.create(
          [
            {
              companyId: actor.companyId,
              productId: product._id,
              sku: variant.sku.trim().toUpperCase(),
              variantName: variant.variantName,
              variantAttributes: variant.attributes ?? {},
              barcodes: variant.barcode ? [variant.barcode] : [],
              baseUom: input.uom ?? 'pcs',
              mrpPaise: variant.mrpPaise,
              defaultSellingPricePaise: variant.sellingPricePaise,
              lastPurchaseCostPaise: input.costPaise ?? null,
              minStock: input.minStock ?? 2,
              reorderQty: input.reorderQty ?? 10,
              status: 'active',
            },
          ],
          { session },
        );
        if (!item) throw new AppError('INTERNAL', 'Could not create the stock item.', 500);
        const qr = await issueProductQr(actor.companyId, String(item._id), actor.id, session);
        await PriceHistory.create(
          [
            {
              companyId: actor.companyId,
              stockItemId: item._id,
              field: 'selling',
              oldPaise: null,
              newPaise: variant.sellingPricePaise,
              userId: actor.id,
              reason: 'Opening price',
            },
          ],
          { session },
        );
        stockItems.push(stockView(item, qr, actor));
      }
      await writeAudit(
        {
          companyId: actor.companyId,
          userId: actor.id,
          actorName: actor.name,
          role: actor.roleNames.join(', '),
          ip: meta.ip,
          action: 'create',
          entity: 'product',
          entityId: String(product._id),
          after: { name: product.name, skus: stockItems.map((item) => item.sku) },
        },
        session,
      );
      return { ...productView(product), stockItems };
    });
  } catch (err) {
    if (duplicateField(err) === 'sku') {
      throw new AppError('DUPLICATE', 'That SKU is already used. Open the existing item or choose another SKU.', 409);
    }
    throw err;
  }
}

export async function addVariant(actor: Actor, productId: string, variant: VariantInput, meta: { ip: string | null }) {
  const product = await Product.findOne({ _id: productId, companyId: actor.companyId });
  if (!product) throw new AppError('NOT_FOUND', 'That product does not exist.', 404);
  if (variant.sellingPricePaise < 1) throw new AppError('VALIDATION', 'Selling price must be more than ₹0.', 400);
  if (variant.sellingPricePaise > variant.mrpPaise) throw new AppError('VALIDATION', 'Selling price cannot be above MRP.', 400);
  const sibling = await StockItem.findOne({ companyId: actor.companyId, productId: product._id });
  try {
    return await withTxn(async (session) => {
      const [item] = await StockItem.create([{
        companyId: actor.companyId,
        productId: product._id,
        sku: variant.sku.trim().toUpperCase(),
        variantName: variant.variantName.trim(),
        variantAttributes: variant.attributes ?? {},
        barcodes: variant.barcode ? [variant.barcode] : [],
        baseUom: sibling?.baseUom ?? 'pcs',
        mrpPaise: variant.mrpPaise,
        defaultSellingPricePaise: variant.sellingPricePaise,
        minStock: sibling?.minStock ?? 2,
        reorderQty: sibling?.reorderQty ?? 10,
        status: 'active',
      }], { session });
      if (!item) throw new AppError('INTERNAL', 'Could not create the stock item.', 500);
      const qr = await issueProductQr(actor.companyId, String(item._id), actor.id, session);
      await PriceHistory.create([{
        companyId: actor.companyId,
        stockItemId: item._id,
        field: 'selling',
        oldPaise: null,
        newPaise: variant.sellingPricePaise,
        userId: actor.id,
        reason: 'Opening price',
      }], { session });
      await writeAudit({
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        ip: meta.ip,
        action: 'create',
        entity: 'stockItem',
        entityId: String(item._id),
        after: { product: product.name, sku: item.sku, variantName: item.variantName },
      }, session);
      return stockView(item, qr, actor);
    });
  } catch (err) {
    if (duplicateField(err) === 'sku') {
      throw new AppError('DUPLICATE', 'That SKU is already used. Open the existing item or choose another SKU.', 409);
    }
    throw err;
  }
}

export async function listProducts(actor: Actor, query: { q?: string; cursor?: string; limit: number }) {
  const q = query.q?.trim() ?? '';
  const filter: Record<string, unknown> = { companyId: actor.companyId, status: { $ne: 'archived' } };
  let productIds: string[] | null = null;
  if (q) {
    const code = await findByCode(actor.companyId, q);
    const skuMatch = await StockItem.find({
      companyId: actor.companyId,
      $or: [{ sku: q.toUpperCase() }, { sku: new RegExp(escapeRegex(q), 'i') }, { barcodes: q }],
    }).select('productId');
    const nameMatch = await Product.find({
      companyId: actor.companyId,
      $or: [{ name: new RegExp(escapeRegex(q), 'i') }, { mpn: new RegExp(escapeRegex(q), 'i') }],
    }).select('_id');
    const ids = new Set<string>([...skuMatch.map((row) => String(row.productId)), ...nameMatch.map((row) => String(row._id))]);
    if (code) {
      const item = await StockItem.findById(code.stockItemId).select('productId');
      if (item) ids.add(String(item.productId));
    }
    productIds = [...ids];
    filter._id = { $in: productIds };
  }
  const docs = await Product.find(withCursor(filter, query.cursor))
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  const page = pageResult(docs, query.limit);
  const items = [];
  for (const product of page.rows) {
    const stocks = await StockItem.find({ productId: product._id });
    const priced = [];
    for (const stock of stocks) {
      const qr = await activeQrForItem(String(stock._id));
      priced.push(stockView(stock, qr?.code ?? null, actor));
    }
    items.push({ ...productView(product), stockItems: priced });
  }
  return { items, nextCursor: page.nextCursor };
}

export async function getProduct(actor: Actor, id: string) {
  const product = await Product.findOne({ _id: id, companyId: actor.companyId });
  if (!product) throw new AppError('NOT_FOUND', 'That product does not exist.', 404);
  const stocks = await StockItem.find({ productId: product._id });
  const stockItems = [];
  for (const stock of stocks) {
    const qr = await activeQrForItem(String(stock._id));
    stockItems.push(stockView(stock, qr?.code ?? null, actor));
  }
  return { ...productView(product), stockItems };
}

export async function updateProduct(
  actor: Actor,
  id: string,
  input: {
    name?: string;
    hsn?: string;
    gstRatePercent?: number;
    manufacturer?: string;
    mpn?: string;
    description?: string;
    imageUrl?: string;
    wholesalePaise?: number;
    discountPercent?: number;
    barcodeType?: string;
    validUntil?: string;
    status?: 'active' | 'inactive' | 'archived';
  },
  meta: { ip: string | null },
) {
  const product = await Product.findOne({ _id: id, companyId: actor.companyId });
  if (!product) throw new AppError('NOT_FOUND', 'That product does not exist.', 404);
  const before = { name: product.name, hsn: product.hsn, gstRatePercent: product.gstRatePercent, status: product.status };
  if (input.name && input.name !== product.name) {
    const base = slugify(input.name) || 'item';
    let slug = base;
    let n = 2;
    while (await Product.exists({ companyId: actor.companyId, slug, _id: { $ne: product._id } })) {
      slug = `${base}-${n}`;
      n += 1;
    }
    product.name = input.name;
    product.slug = slug;
  }
  if (input.hsn) product.hsn = input.hsn;
  if (input.gstRatePercent != null) product.gstRatePercent = input.gstRatePercent as ProductDoc['gstRatePercent'];
  if (input.manufacturer != null) product.manufacturer = input.manufacturer;
  if (input.mpn != null) product.mpn = input.mpn;
  if (input.description != null) product.description = input.description;
  if (input.imageUrl != null) product.imageUrl = input.imageUrl;
  if (input.wholesalePaise != null) product.wholesalePaise = input.wholesalePaise;
  if (input.discountPercent != null) product.discountPercent = input.discountPercent;
  if (input.barcodeType != null) product.barcodeType = input.barcodeType;
  if (input.validUntil != null) product.validUntil = input.validUntil;
  if (input.status) product.status = input.status;
  product.version += 1;
  await withTxn(async (session) => {
    await product.save({ session });
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        ip: meta.ip,
        action: 'update',
        entity: 'product',
        entityId: id,
        before,
        after: { name: product.name, hsn: product.hsn, gstRatePercent: product.gstRatePercent, status: product.status },
      },
      session,
    );
  });
  return getProduct(actor, id);
}

export async function updatePrice(
  actor: Actor,
  stockItemId: string,
  input: { sellingPricePaise?: number; mrpPaise?: number; reason: string },
  meta: { ip: string | null },
) {
  const item = await StockItem.findOne({ _id: stockItemId, companyId: actor.companyId });
  if (!item) throw new AppError('NOT_FOUND', 'That stock item does not exist.', 404);
  const selling = input.sellingPricePaise ?? item.defaultSellingPricePaise;
  const mrp = input.mrpPaise ?? item.mrpPaise;
  if (selling < 1) throw new AppError('VALIDATION', 'Selling price must be more than ₹0.', 400);
  if (selling > mrp) throw new AppError('VALIDATION', 'Selling price cannot be above MRP. Raise the MRP first, or in the same update.', 400);
  const qrBefore = await activeQrForItem(stockItemId);
  await withTxn(async (session) => {
    if (input.sellingPricePaise != null && input.sellingPricePaise !== item.defaultSellingPricePaise) {
      await PriceHistory.create(
        [
          {
            companyId: actor.companyId,
            stockItemId,
            field: 'selling',
            oldPaise: item.defaultSellingPricePaise,
            newPaise: input.sellingPricePaise,
            userId: actor.id,
            reason: input.reason,
          },
        ],
        { session },
      );
    }
    if (input.mrpPaise != null && input.mrpPaise !== item.mrpPaise) {
      await PriceHistory.create(
        [
          {
            companyId: actor.companyId,
            stockItemId,
            field: 'mrp',
            oldPaise: item.mrpPaise,
            newPaise: input.mrpPaise,
            userId: actor.id,
            reason: input.reason,
          },
        ],
        { session },
      );
    }
    await StockItem.updateOne(
      { _id: item._id },
      { $set: { defaultSellingPricePaise: selling, mrpPaise: mrp }, $inc: { version: 1 } },
      { session },
    );
    if (input.sellingPricePaise != null) {
      const list = await PriceList.findOne({ companyId: actor.companyId, type: 'channel', targetIds: 'pos', active: true }).session(session);
      if (list) {
        await PriceListItem.updateOne(
          { priceListId: list._id, stockItemId: item._id, minQty: 1 },
          {
            $set: { pricePaise: selling, companyId: actor.companyId },
            $setOnInsert: { priceListId: list._id, stockItemId: item._id, minQty: 1 },
          },
          { upsert: true, session },
        );
      }
    }
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        ip: meta.ip,
        action: 'update',
        entity: 'stockItem',
        entityId: stockItemId,
        before: { selling: item.defaultSellingPricePaise, mrp: item.mrpPaise },
        after: { selling, mrp },
        reason: input.reason,
      },
      session,
    );
  });
  const qrAfter = await activeQrForItem(stockItemId);
  return { sellingPricePaise: selling, mrpPaise: mrp, qr: qrAfter?.code ?? null, previousQr: qrBefore?.code ?? null };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function loadSellableItem(companyId: string, stockItemId: string) {
  const item = await StockItem.findOne({ _id: stockItemId, companyId, status: 'active' });
  if (!item) throw new AppError('NOT_FOUND', 'That item is not for sale.', 404);
  const product = await Product.findOne({ _id: item.productId, companyId });
  if (!product || product.status !== 'active') {
    throw new AppError('ITEM_INACTIVE', 'This item is not for sale. Ask a manager to activate it.', 409);
  }
  return { item, product };
}
