import mongoose from 'mongoose';

const roleSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    system: { type: Boolean, default: false },
    permissions: { type: [String], required: true },
    maxDiscountPercent: { type: Number, default: null },
    maxRefundPaise: { type: Number, default: null },
    canSellBelowCost: { type: Boolean, default: false },
    maxAdjustmentValuePaise: { type: Number, default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
roleSchema.index({ companyId: 1, name: 1 }, { unique: true });

const userSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    phone: { type: String },
    passwordHash: { type: String, required: true, select: false },
    pinHash: { type: String, select: false },
    pinDigest: { type: String, select: false },
    roleIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Role' }],
    scope: {
      type: { type: String, enum: ['all', 'branches', 'locations'], required: true },
      branchIds: [{ type: mongoose.Schema.Types.ObjectId }],
      locationIds: [{ type: mongoose.Schema.Types.ObjectId }],
    },
    status: { type: String, enum: ['active', 'suspended', 'locked'], default: 'active' },
    failedLogins: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
userSchema.index({ phone: 1 }, { unique: true, sparse: true });
// shortcut: PIN uniqueness is company-wide via this digest, switch to per-branch digests if two branches must share a PIN.
userSchema.index({ pinDigest: 1 }, { unique: true, sparse: true });

const sessionSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    familyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, enum: ['rotated', 'logout', 'revoked'] },
    replacedById: { type: mongoose.Schema.Types.ObjectId, default: null },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface RoleDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  name: string;
  system: boolean;
  permissions: string[];
  maxDiscountPercent: number | null;
  maxRefundPaise: number | null;
  canSellBelowCost: boolean;
  maxAdjustmentValuePaise: number | null;
  version: number;
}

export interface UserScopeDoc {
  type: 'all' | 'branches' | 'locations';
  branchIds: mongoose.Types.ObjectId[];
  locationIds: mongoose.Types.ObjectId[];
}

export interface UserDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  name: string;
  email: string;
  phone?: string;
  passwordHash?: string;
  pinHash?: string;
  pinDigest?: string;
  roleIds: mongoose.Types.ObjectId[];
  scope: UserScopeDoc;
  status: 'active' | 'suspended' | 'locked';
  failedLogins: number;
  lockedUntil: Date | null;
  tokenVersion: number;
  createdBy: mongoose.Types.ObjectId | null;
  version: number;
}

export interface SessionDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  familyId: mongoose.Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: 'rotated' | 'logout' | 'revoked' | null;
  replacedById: mongoose.Types.ObjectId | null;
  ip: string | null;
  userAgent: string | null;
}

export const Role = (mongoose.models.Role ?? mongoose.model<RoleDoc>('Role', roleSchema)) as mongoose.Model<RoleDoc>;
export const User = (mongoose.models.User ?? mongoose.model<UserDoc>('User', userSchema)) as mongoose.Model<UserDoc>;
export const Session = (mongoose.models.Session ??
  mongoose.model<SessionDoc>('Session', sessionSchema)) as mongoose.Model<SessionDoc>;
