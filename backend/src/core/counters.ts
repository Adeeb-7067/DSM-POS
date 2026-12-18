import mongoose, { type ClientSession } from 'mongoose';
import { AppError } from './errors';
import { financialYearLabel } from './time';

const counterSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
);

interface CounterDoc {
  key: string;
  seq: number;
}

const Counter: mongoose.Model<CounterDoc> =
  mongoose.models.Counter ?? mongoose.model<CounterDoc>('Counter', counterSchema);

/**
 * Next number for `type:gstin:FY`, inside the same transaction as the document that uses it.
 * Branches that share a GSTIN share one series — GST treats them as one registration.
 */
export async function nextSequence(key: string, session: ClientSession): Promise<number> {
  const doc = await Counter.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 }, $setOnInsert: { key } },
    { upsert: true, returnDocument: 'after', session },
  );
  if (!doc) {
    throw new AppError('INTERNAL', 'Could not issue the next document number. Try again.', 500);
  }
  return doc.seq;
}

export function counterKey(type: string, gstin: string, when = new Date()): string {
  return `${type}:${gstin}:${financialYearLabel(when)}`;
}

/**
 * GST document numbers are at most 16 characters.
 * BPL/26-27/000123 is 16. A 4-letter code uses a shorter sequence width so it still fits.
 */
export function formatGstNumber(branchCode: string, fy: string, seq: number): string {
  const prefix = `${branchCode}/${fy}/`;
  const width = 16 - prefix.length;
  if (width < 4) {
    throw new AppError(
      'NUMBER_TOO_LONG',
      `Branch code ${branchCode} is too long for a 16-character GST document number. Use 2 to 4 letters.`,
      400,
    );
  }
  if (String(seq).length > width) {
    throw new AppError(
      'NUMBER_EXHAUSTED',
      'This financial year has run out of document numbers. Ask an administrator.',
      500,
    );
  }
  return prefix + String(seq).padStart(width, '0');
}

/** Non-invoice series such as CN-BPL/2627/0001, so they never look like a tax invoice number. */
export function formatDocNumber(type: 'CN' | 'GRN' | 'TR', branchCode: string, fy: string, seq: number): string {
  const prefix = `${type}-${branchCode}/${fy.replace('-', '')}/`;
  if (type !== 'CN') return prefix + String(seq).padStart(4, '0');
  const width = 16 - prefix.length;
  if (width < 3) {
    throw new AppError('NUMBER_TOO_LONG', `Branch code ${branchCode} is too long for a 16-character credit note number. Use 2 to 4 letters.`, 400);
  }
  if (String(seq).length > width) {
    throw new AppError('NUMBER_EXHAUSTED', 'This financial year has run out of credit note numbers. Ask an administrator.', 500);
  }
  return prefix + String(seq).padStart(width, '0');
}
