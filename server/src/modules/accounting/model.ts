import mongoose from 'mongoose';
import { insertOnly } from '../../core/insertOnly';

const accountSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    type: { type: String, enum: ['asset', 'liability', 'equity', 'income', 'expense'], required: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, default: null },
    system: { type: Boolean, default: true },
  },
  { timestamps: true },
);
accountSchema.index({ companyId: 1, code: 1 }, { unique: true });

const journalSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    number: { type: String, required: true },
    date: { type: Date, required: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    sourceType: { type: String, required: true },
    sourceId: { type: String, required: true },
    lines: [
      {
        accountId: { type: mongoose.Schema.Types.ObjectId, required: true },
        debitPaise: { type: Number, required: true, default: 0 },
        creditPaise: { type: Number, required: true, default: 0 },
        narration: { type: String, default: '' },
      },
    ],
    status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
    version: { type: Number, default: 1 },
  },
  { timestamps: true },
);
journalSchema.index({ sourceType: 1, sourceId: 1 }, { unique: true });
journalSchema.index({ branchId: 1, date: -1 });
insertOnly(journalSchema, 'Journal');

export interface AccountDoc {
  _id: mongoose.Types.ObjectId;
  code: string;
  name: string;
  type: string;
}

export interface JournalLine {
  accountId: string;
  debitPaise: number;
  creditPaise: number;
  narration?: string;
}

export const Account = (mongoose.models.Account ??
  mongoose.model<AccountDoc>('Account', accountSchema)) as mongoose.Model<AccountDoc>;

export const JournalEntry = (mongoose.models.JournalEntry ??
  mongoose.model('JournalEntry', journalSchema)) as mongoose.Model<{
  sourceType: string;
  sourceId: string;
  lines: JournalLine[];
}>;
