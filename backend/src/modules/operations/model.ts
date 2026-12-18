import mongoose from 'mongoose';

const supplierSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    phone: { type: String, default: '' },
    gstin: { type: String, default: '' },
    city: { type: String, default: '' },
    status: { type: String, default: 'active' },
  },
  { timestamps: true },
);
supplierSchema.index({ companyId: 1, name: 1 }, { unique: true });

const receiptSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true },
    locationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    supplierId: { type: mongoose.Schema.Types.ObjectId, required: true },
    supplierName: { type: String, required: true },
    number: { type: String, required: true },
    supplierBill: { type: String, default: '' },
    lines: { type: [mongoose.Schema.Types.Mixed], required: true },
    taxablePaise: { type: Number, required: true },
    taxPaise: { type: Number, required: true },
    totalPaise: { type: Number, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

const transferSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    number: { type: String, required: true },
    fromLocationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    toLocationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fromBranchId: { type: mongoose.Schema.Types.ObjectId, required: true },
    toBranchId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fromName: { type: String, required: true },
    toName: { type: String, required: true },
    lines: { type: [mongoose.Schema.Types.Mixed], required: true },
    status: { type: String, enum: ['in_transit', 'received'], default: 'in_transit' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

const creditNoteSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    invoiceNumber: { type: String, required: true },
    number: { type: String, required: true },
    lines: { type: [mongoose.Schema.Types.Mixed], required: true },
    taxablePaise: { type: Number, required: true },
    cgstPaise: { type: Number, required: true },
    sgstPaise: { type: Number, required: true },
    igstPaise: { type: Number, required: true },
    totalPaise: { type: Number, required: true },
    refundMethod: { type: String, default: 'cash' },
    refundCashPaise: { type: Number, default: 0 },
    reason: { type: String, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

const holdSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    label: { type: String, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true },
);

export interface SupplierDoc {
  _id: mongoose.Types.ObjectId;
  name: string;
  phone: string;
  gstin: string;
  city: string;
}

export interface ReceiptDoc {
  _id: mongoose.Types.ObjectId;
  number: string;
  supplierName: string;
  totalPaise: number;
  lines: Array<{ serialCodes?: string[] }>;
  createdAt?: Date;
}

export interface TransferDoc {
  _id: mongoose.Types.ObjectId;
  number: string;
  fromName: string;
  toName: string;
  status: string;
  toLocationId: mongoose.Types.ObjectId;
  lines: Array<{ stockItemId: string; sku: string; name: string; qty: number; unitCostPaise: number }>;
  createdAt?: Date;
}

export interface CreditNoteDoc {
  _id: mongoose.Types.ObjectId;
  number: string;
  invoiceNumber: string;
  totalPaise: number;
  reason: string;
}

export interface HoldDoc {
  _id: mongoose.Types.ObjectId;
  label: string;
  payload: unknown;
  createdAt?: Date;
}

const warehouseOrderSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    locationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    number: { type: String, required: true },
    externalRef: { type: String, default: '' },
    customerName: { type: String, default: '' },
    customerPhone: { type: String, default: '' },
    channel: { type: String, enum: ['walk_in', 'website', 'phone', 'bulk'], default: 'website' },
    status: {
      type: String,
      enum: ['open', 'picking', 'packed', 'shipped', 'picked_up', 'cancelled'],
      default: 'open',
      index: true,
    },
    lines: {
      type: [
        {
          stockItemId: { type: mongoose.Schema.Types.ObjectId, required: true },
          sku: { type: String, required: true },
          name: { type: String, required: true },
          qty: { type: Number, required: true },
        },
      ],
      required: true,
    },
    note: { type: String, default: '' },
    reserved: { type: Boolean, default: true },
    stockDeducted: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);
warehouseOrderSchema.index({ companyId: 1, number: 1 }, { unique: true });

export interface WarehouseOrderLine {
  stockItemId: mongoose.Types.ObjectId;
  sku: string;
  name: string;
  qty: number;
}

export interface WarehouseOrderDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  locationId: mongoose.Types.ObjectId;
  number: string;
  externalRef: string;
  customerName: string;
  customerPhone: string;
  channel: 'walk_in' | 'website' | 'phone' | 'bulk';
  status: 'open' | 'picking' | 'packed' | 'shipped' | 'picked_up' | 'cancelled';
  lines: WarehouseOrderLine[];
  note: string;
  reserved: boolean;
  stockDeducted: boolean;
  createdBy: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

export const Supplier = (mongoose.models.Supplier ?? mongoose.model<SupplierDoc>('Supplier', supplierSchema)) as mongoose.Model<SupplierDoc>;
export const GoodsReceipt = (mongoose.models.GoodsReceipt ?? mongoose.model<ReceiptDoc>('GoodsReceipt', receiptSchema)) as mongoose.Model<ReceiptDoc>;
export const StockTransfer = (mongoose.models.StockTransfer ?? mongoose.model<TransferDoc>('StockTransfer', transferSchema)) as mongoose.Model<TransferDoc>;
export const CreditNote = (mongoose.models.CreditNote ?? mongoose.model<CreditNoteDoc>('CreditNote', creditNoteSchema)) as mongoose.Model<CreditNoteDoc>;
export const HeldBill = (mongoose.models.HeldBill ?? mongoose.model<HoldDoc>('HeldBill', holdSchema)) as mongoose.Model<HoldDoc>;
export const WarehouseOrder = (mongoose.models.WarehouseOrder ??
  mongoose.model<WarehouseOrderDoc>('WarehouseOrder', warehouseOrderSchema)) as mongoose.Model<WarehouseOrderDoc>;
