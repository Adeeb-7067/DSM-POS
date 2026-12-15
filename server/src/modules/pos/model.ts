import mongoose from 'mongoose';

const registerSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    locationId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    deviceId: { type: String, required: true, unique: true },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);

export interface RegisterDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  locationId: mongoose.Types.ObjectId;
  name: string;
  deviceId: string;
  status: 'active' | 'inactive';
  createdBy: mongoose.Types.ObjectId | null;
  version: number;
}

export const Register = (mongoose.models.Register ??
  mongoose.model<RegisterDoc>('Register', registerSchema)) as mongoose.Model<RegisterDoc>;
