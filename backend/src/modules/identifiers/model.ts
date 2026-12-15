import mongoose from 'mongoose';

const identifierSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    code: { type: String, required: true, unique: true },
    type: { type: String, enum: ['dsm_qr', 'ean', 'upc', 'internal', 'serial_qr'], required: true },
    stockItemId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    serialUnitId: { type: mongoose.Schema.Types.ObjectId, default: null },
    status: { type: String, enum: ['active', 'replaced', 'revoked'], default: 'active' },
    replacedById: { type: mongoose.Schema.Types.ObjectId, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);

identifierSchema.index(
  { stockItemId: 1, type: 1 },
  { unique: true, partialFilterExpression: { type: 'dsm_qr', status: 'active' } },
);

export interface IdentifierDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  code: string;
  type: 'dsm_qr' | 'ean' | 'upc' | 'internal' | 'serial_qr';
  stockItemId: mongoose.Types.ObjectId;
  serialUnitId: mongoose.Types.ObjectId | null;
  status: 'active' | 'replaced' | 'revoked';
  replacedById: mongoose.Types.ObjectId | null;
  createdBy: mongoose.Types.ObjectId | null;
}

export const Identifier = (mongoose.models.Identifier ??
  mongoose.model<IdentifierDoc>('Identifier', identifierSchema)) as mongoose.Model<IdentifierDoc>;

const serialUnitSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    stockItemId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    locationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true },
    code: { type: String, required: true, unique: true },
    status: { type: String, enum: ['in_stock', 'sold'], default: 'in_stock' },
  },
  { timestamps: true },
);

export interface SerialUnitDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  stockItemId: mongoose.Types.ObjectId;
  locationId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  code: string;
  status: 'in_stock' | 'sold';
}

export const SerialUnit = (mongoose.models.SerialUnit ??
  mongoose.model<SerialUnitDoc>('SerialUnit', serialUnitSchema)) as mongoose.Model<SerialUnitDoc>;
