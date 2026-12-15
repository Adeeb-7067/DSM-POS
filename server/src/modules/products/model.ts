import mongoose from 'mongoose';
import { insertOnly } from '../../core/insertOnly';

const categorySchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    slug: { type: String, required: true },
    parentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    status: { type: String, enum: ['active', 'archived'], default: 'active' },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
categorySchema.index({ companyId: 1, slug: 1 }, { unique: true });

const brandSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    status: { type: String, enum: ['active', 'archived'], default: 'active' },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
brandSchema.index({ companyId: 1, name: 1 }, { unique: true });

const productSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    slug: { type: String, required: true },
    categoryId: { type: mongoose.Schema.Types.ObjectId, default: null },
    subcategoryId: { type: mongoose.Schema.Types.ObjectId, default: null },
    brandId: { type: mongoose.Schema.Types.ObjectId, default: null },
    manufacturer: { type: String, default: '' },
    mpn: { type: String, default: '' },
    description: { type: String, default: '' },
    hsn: { type: String, required: true },
    gstRatePercent: { type: Number, enum: [0, 5, 12, 18, 28], required: true },
    trackingMode: { type: String, enum: ['none', 'batch', 'serial'], default: 'none' },
    qrMode: { type: String, enum: ['product', 'unit'], default: 'product' },
    imageUrl: { type: String, default: '' },
    wholesalePaise: { type: Number, default: 0 },
    discountPercent: { type: Number, default: 0 },
    barcodeType: { type: String, default: 'EAN13' },
    validUntil: { type: String, default: '' },
    status: { type: String, enum: ['draft', 'active', 'inactive', 'archived'], default: 'active' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
productSchema.index({ companyId: 1, slug: 1 }, { unique: true });
productSchema.index({ mpn: 1 });
productSchema.index({ name: 'text', mpn: 'text', description: 'text' });

const stockItemSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    productId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    sku: { type: String, required: true, unique: true },
    variantAttributes: { type: mongoose.Schema.Types.Mixed, default: {} },
    variantName: { type: String, default: '' },
    barcodes: { type: [String], default: [] },
    baseUom: { type: String, default: 'pcs' },
    mrpPaise: { type: Number, required: true },
    defaultSellingPricePaise: { type: Number, required: true },
    lastPurchaseCostPaise: { type: Number, default: null },
    minStock: { type: Number, default: 0 },
    reorderQty: { type: Number, default: 0 },
    /** When set, selling/packing this SKU deducts these components instead. */
    kitComponents: {
      type: [
        {
          stockItemId: { type: mongoose.Schema.Types.ObjectId, required: true },
          qty: { type: Number, required: true },
        },
      ],
      default: [],
    },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
stockItemSchema.index({ barcodes: 1 });

const priceHistorySchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    stockItemId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    field: { type: String, enum: ['mrp', 'selling'], required: true },
    oldPaise: { type: Number, default: null },
    newPaise: { type: Number, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, default: null },
    reason: { type: String, default: '' },
    version: { type: Number, default: 1 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
insertOnly(priceHistorySchema, 'Price history');

export interface ProductDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  name: string;
  slug: string;
  categoryId: mongoose.Types.ObjectId | null;
  brandId: mongoose.Types.ObjectId | null;
  manufacturer: string;
  mpn: string;
  description: string;
  hsn: string;
  imageUrl?: string;
  wholesalePaise?: number;
  discountPercent?: number;
  barcodeType?: string;
  validUntil?: string;
  gstRatePercent: number;
  trackingMode: 'none' | 'batch' | 'serial';
  qrMode: 'product' | 'unit';
  status: 'draft' | 'active' | 'inactive' | 'archived';
  version: number;
}

export interface StockItemDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  sku: string;
  variantAttributes: Record<string, string>;
  variantName: string;
  barcodes: string[];
  baseUom: string;
  mrpPaise: number;
  defaultSellingPricePaise: number;
  lastPurchaseCostPaise: number | null;
  minStock: number;
  reorderQty: number;
  kitComponents: Array<{ stockItemId: mongoose.Types.ObjectId; qty: number }>;
  status: 'active' | 'inactive';
  version: number;
}

export const Category = (mongoose.models.Category ??
  mongoose.model('Category', categorySchema)) as mongoose.Model<{ _id: mongoose.Types.ObjectId; name: string; slug: string; parentId: mongoose.Types.ObjectId | null }>;

export const Brand = (mongoose.models.Brand ??
  mongoose.model('Brand', brandSchema)) as mongoose.Model<{ _id: mongoose.Types.ObjectId; name: string }>;

export const Product = (mongoose.models.Product ??
  mongoose.model<ProductDoc>('Product', productSchema)) as mongoose.Model<ProductDoc>;

export const StockItem = (mongoose.models.StockItem ??
  mongoose.model<StockItemDoc>('StockItem', stockItemSchema)) as mongoose.Model<StockItemDoc>;

export const PriceHistory = (mongoose.models.PriceHistory ??
  mongoose.model('PriceHistory', priceHistorySchema)) as mongoose.Model<{
  stockItemId: mongoose.Types.ObjectId;
  field: string;
  oldPaise: number | null;
  newPaise: number;
}>;
