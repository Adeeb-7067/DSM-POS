import mongoose from 'mongoose';
import { insertOnly } from '../../core/insertOnly';

const balanceSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    stockItemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    locationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    onHand: { type: Number, required: true, default: 0 },
    reserved: { type: Number, required: true, default: 0 },
    available: { type: Number, required: true, default: 0 },
    inTransit: { type: Number, required: true, default: 0 },
    damaged: { type: Number, required: true, default: 0 },
    quarantined: { type: Number, required: true, default: 0 },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
balanceSchema.index({ stockItemId: 1, locationId: 1 }, { unique: true });

const ledgerSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    stockItemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    locationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true },
    qtyChange: { type: Number, required: true },
    bucket: { type: String, enum: ['onHand', 'reserved', 'inTransit', 'damaged', 'quarantine'], required: true },
    movementType: { type: String, required: true },
    unitCostPaise: { type: Number, default: null },
    refType: { type: String, default: null },
    refId: { type: String, default: null },
    refNumber: { type: String, default: null },
    userId: { type: mongoose.Schema.Types.ObjectId, default: null },
    reason: { type: String, default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
ledgerSchema.index({ stockItemId: 1, locationId: 1, createdAt: -1 });
ledgerSchema.index({ refType: 1, refId: 1 });
insertOnly(ledgerSchema, 'Stock ledger');

const costSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    stockItemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true },
    wacPaise: { type: Number, required: true, default: 0 },
    qty: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
);
costSchema.index({ stockItemId: 1, branchId: 1 }, { unique: true });

export interface BalanceDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  stockItemId: mongoose.Types.ObjectId;
  locationId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  onHand: number;
  reserved: number;
  available: number;
  inTransit: number;
  damaged: number;
  quarantined: number;
}

export interface LedgerDoc {
  _id: mongoose.Types.ObjectId;
  stockItemId: mongoose.Types.ObjectId;
  locationId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  qtyChange: number;
  bucket: 'onHand' | 'reserved' | 'inTransit' | 'damaged' | 'quarantine';
  movementType: string;
  unitCostPaise: number | null;
  refNumber: string | null;
  createdAt?: Date;
}

export const InventoryBalance = (mongoose.models.InventoryBalance ??
  mongoose.model<BalanceDoc>('InventoryBalance', balanceSchema)) as mongoose.Model<BalanceDoc>;

export const InventoryTransaction = (mongoose.models.InventoryTransaction ??
  mongoose.model<LedgerDoc>('InventoryTransaction', ledgerSchema)) as mongoose.Model<LedgerDoc>;

export const ItemCost = (mongoose.models.ItemCost ??
  mongoose.model('ItemCost', costSchema)) as mongoose.Model<{
  stockItemId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  wacPaise: number;
  qty: number;
}>;
