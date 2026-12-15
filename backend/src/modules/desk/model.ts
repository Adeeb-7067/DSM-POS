import mongoose from 'mongoose';

const deskSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    kind: { type: String, required: true, index: true },
    title: { type: String, required: true },
    status: { type: String, default: 'open' },
    amountPaise: { type: Number, default: 0 },
    refId: { type: String, default: '' },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);
deskSchema.index({ companyId: 1, kind: 1, createdAt: -1 });

export interface DeskDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId | null;
  kind: string;
  title: string;
  status: string;
  amountPaise: number;
  refId: string;
  data: Record<string, unknown>;
  createdBy: mongoose.Types.ObjectId;
  createdAt?: Date;
}

export const DeskRecord = (mongoose.models.DeskRecord ??
  mongoose.model<DeskDoc>('DeskRecord', deskSchema)) as mongoose.Model<DeskDoc>;
