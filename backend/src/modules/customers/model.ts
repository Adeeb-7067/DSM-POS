import mongoose from 'mongoose';

const customerSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    type: { type: String, enum: ['individual', 'business'], default: 'individual' },
    name: { type: String, required: true },
    phone: { type: String },
    email: { type: String, default: '' },
    gstin: { type: String, default: '' },
    stateCode: { type: String, default: '' },
    billingCity: { type: String, default: '' },
    customerGroupId: { type: String, default: '' },
    creditLimitPaise: { type: Number, default: 0 },
    walletPaise: { type: Number, default: 0 },
    paymentTermsDays: { type: Number, default: 0 },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    version: { type: Number, default: 1 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);
customerSchema.index({ phone: 1 }, { unique: true, sparse: true });

export interface CustomerDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  type: 'individual' | 'business';
  name: string;
  phone?: string;
  email: string;
  gstin: string;
  stateCode: string;
  customerGroupId: string;
  creditLimitPaise: number;
  walletPaise?: number;
  billingCity: string;
}

export const Customer = (mongoose.models.Customer ??
  mongoose.model<CustomerDoc>('Customer', customerSchema)) as mongoose.Model<CustomerDoc>;
