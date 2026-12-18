import mongoose from 'mongoose';

const invoiceSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    locationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    gstin: { type: String, required: true },
    number: { type: String, required: true },
    seriesKey: { type: String, required: true },
    channel: { type: String, enum: ['pos', 'website', 'bulk'], required: true },
    placeOfSupplyState: { type: String, required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, default: null },
    customerName: { type: String, default: 'Walk-in' },
    customerPhone: { type: String, default: '' },
    customerGstin: { type: String, default: '' },
    lines: { type: [mongoose.Schema.Types.Mixed], required: true },
    taxablePaise: { type: Number, required: true },
    cgstPaise: { type: Number, required: true },
    sgstPaise: { type: Number, required: true },
    igstPaise: { type: Number, required: true },
    roundOffPaise: { type: Number, required: true },
    totalPaise: { type: Number, required: true },
    amountPaidPaise: { type: Number, required: true },
    balancePaise: { type: Number, required: true, default: 0 },
    payments: { type: [mongoose.Schema.Types.Mixed], default: [] },
    shippingPaise: { type: Number, default: 0 },
    couponCode: { type: String, default: '' },
    salesperson: { type: String, default: '' },
    note: { type: String, default: '' },
    status: { type: String, enum: ['posted', 'partially_paid', 'paid', 'cancelled'], default: 'paid' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
invoiceSchema.index({ seriesKey: 1, number: 1 }, { unique: true });
invoiceSchema.index({ companyId: 1, gstin: 1, createdAt: -1 });
invoiceSchema.index({ companyId: 1, branchId: 1, createdAt: -1 });

export interface InvoiceLine {
  stockItemId: string;
  sku: string;
  name: string;
  variantName: string;
  hsn: string;
  qty: number;
  uom: string;
  unitPricePaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstRate: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  lineTotalPaise: number;
  unitCostPaise: number;
  identifierCode: string | null;
  serialUnitId?: string;
}

export interface InvoiceDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  locationId: mongoose.Types.ObjectId;
  number: string;
  customerName: string;
  customerPhone: string;
  customerGstin: string;
  lines: Array<InvoiceLine & { returnedQty?: number }>;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  shippingPaise?: number;
  roundOffPaise: number;
  totalPaise: number;
  amountPaidPaise: number;
  payments: Array<{ method: string; amountPaise: number; reference?: string; paidAt?: string; collectedBy?: string }>;
  status: string;
  balancePaise: number;
  createdAt?: Date;
  gstin: string;
  placeOfSupplyState: string;
  channel: string;
}

export const Invoice = (mongoose.models.Invoice ??
  mongoose.model<InvoiceDoc>('Invoice', invoiceSchema)) as mongoose.Model<InvoiceDoc>;
