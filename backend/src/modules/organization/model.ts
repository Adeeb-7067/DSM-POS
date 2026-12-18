import mongoose from 'mongoose';

export interface CompanySettings {
  phone: string;
  email: string;
  invoicePrefix: string;
  paymentTerms: string;
  invoiceNotes: string;
  bankDetails: string;
  termsAndConditions: string;
  printStyle: 'standard' | 'compact';
  allowAssignSalesperson: boolean;
  defaultShippingPaise: number;
}

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  phone: '',
  email: '',
  invoicePrefix: '',
  paymentTerms: 'Payment On Receipt',
  invoiceNotes: 'Looking forward for your business.',
  bankDetails: '',
  termsAndConditions: '',
  printStyle: 'standard',
  allowAssignSalesperson: true,
  defaultShippingPaise: 0,
};

const companySettingsSchema = new mongoose.Schema(
  {
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    invoicePrefix: { type: String, default: '' },
    paymentTerms: { type: String, default: DEFAULT_COMPANY_SETTINGS.paymentTerms },
    invoiceNotes: { type: String, default: DEFAULT_COMPANY_SETTINGS.invoiceNotes },
    bankDetails: { type: String, default: '' },
    termsAndConditions: { type: String, default: '' },
    printStyle: { type: String, enum: ['standard', 'compact'], default: 'standard' },
    allowAssignSalesperson: { type: Boolean, default: true },
    defaultShippingPaise: { type: Number, default: 0 },
  },
  { _id: false },
);

const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    legalName: { type: String, required: true },
    pan: { type: String, required: true },
    timezone: { type: String, required: true, default: 'Asia/Kolkata' },
    fyStartMonth: { type: Number, required: true, default: 4 },
    logoUrl: { type: String, default: '' },
    settings: { type: companySettingsSchema, default: () => ({ ...DEFAULT_COMPANY_SETTINGS }) },
    status: { type: String, enum: ['active'], default: 'active' },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);

const branchSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    addressLine1: { type: String, required: true },
    addressLine2: { type: String, default: '' },
    city: { type: String, required: true },
    state: { type: String, required: true },
    stateCode: { type: String, required: true },
    pincode: { type: String, required: true },
    gstin: { type: String, required: true },
    phone: { type: String, default: '' },
    imageUrl: { type: String, default: '' },
    status: { type: String, enum: ['active', 'suspended', 'closed'], default: 'active' },
    defaultLocationId: { type: mongoose.Schema.Types.ObjectId, default: null },
    managerUserId: { type: mongoose.Schema.Types.ObjectId, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);

const locationSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    type: { type: String, enum: ['store', 'warehouse', 'damaged', 'quarantine', 'transit'], required: true },
    sellable: { type: Boolean, required: true },
    receivable: { type: Boolean, required: true },
    status: { type: String, enum: ['active', 'closed'], default: 'active' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);

locationSchema.index({ branchId: 1, code: 1 }, { unique: true });

export interface CompanyDoc {
  _id: mongoose.Types.ObjectId;
  name: string;
  legalName: string;
  pan: string;
  timezone: string;
  fyStartMonth: number;
  logoUrl?: string;
  settings?: Partial<CompanySettings>;
  status: 'active';
  version: number;
}

export interface BranchDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  code: string;
  name: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  gstin: string;
  phone: string;
  imageUrl?: string;
  status: 'active' | 'suspended' | 'closed';
  defaultLocationId: mongoose.Types.ObjectId | null;
  managerUserId: mongoose.Types.ObjectId | null;
  createdBy: mongoose.Types.ObjectId | null;
  version: number;
}

export interface LocationDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  code: string;
  name: string;
  type: 'store' | 'warehouse' | 'damaged' | 'quarantine' | 'transit';
  sellable: boolean;
  receivable: boolean;
  status: 'active' | 'closed';
  createdBy: mongoose.Types.ObjectId | null;
  version: number;
}

export const Company = (mongoose.models.Company ??
  mongoose.model<CompanyDoc>('Company', companySchema)) as mongoose.Model<CompanyDoc>;

export const Branch = (mongoose.models.Branch ??
  mongoose.model<BranchDoc>('Branch', branchSchema)) as mongoose.Model<BranchDoc>;

export const StockLocation = (mongoose.models.StockLocation ??
  mongoose.model<LocationDoc>('StockLocation', locationSchema)) as mongoose.Model<LocationDoc>;
