import type { ClientSession } from 'mongoose';
import { nextSequence } from '../../core/counters';
import { AppError } from '../../core/errors';
import { Account, JournalEntry, type JournalLine } from './model';

const COMPANY_ACCOUNTS = [
  { code: 'SALES', name: 'Sales', type: 'income' },
  { code: 'OUT_CGST', name: 'Output CGST', type: 'liability' },
  { code: 'OUT_SGST', name: 'Output SGST', type: 'liability' },
  { code: 'OUT_IGST', name: 'Output IGST', type: 'liability' },
  { code: 'ROUND', name: 'Round Off', type: 'expense' },
  { code: 'COGS', name: 'Cost of Goods Sold', type: 'expense' },
  { code: 'INVENTORY', name: 'Inventory', type: 'asset' },
  { code: 'SUPPLIERS', name: 'Suppliers', type: 'liability' },
  { code: 'RECEIVABLE', name: 'Customer dues', type: 'asset' },
  { code: 'IN_CGST', name: 'Input CGST', type: 'asset' },
  { code: 'IN_SGST', name: 'Input SGST', type: 'asset' },
  { code: 'IN_IGST', name: 'Input IGST', type: 'asset' },
  { code: 'ADJUST', name: 'Stock adjustment', type: 'expense' },
  { code: 'EXPENSE', name: 'Shop expenses', type: 'expense' },
  { code: 'OTHER_INCOME', name: 'Other income', type: 'income' },
  { code: 'UPI', name: 'UPI collections', type: 'asset' },
  { code: 'CARD', name: 'Card collections', type: 'asset' },
  { code: 'BANK', name: 'Bank collections', type: 'asset' },
  { code: 'EXCHANGE', name: 'Exchange clearing', type: 'liability' },
  { code: 'WALLET', name: 'Customer wallets', type: 'liability' },
] as const;

export function paymentAccountCode(method: 'cash' | 'upi' | 'card' | 'bank' | 'exchange' | 'wallet', branchCode: string): string {
  if (method === 'cash') return `CASH_${branchCode}`;
  if (method === 'exchange') return 'EXCHANGE';
  if (method === 'wallet') return 'WALLET';
  return method.toUpperCase();
}

export async function ensureChart(companyId: string): Promise<void> {
  for (const account of COMPANY_ACCOUNTS) {
    await Account.updateOne(
      { companyId, code: account.code },
      { $setOnInsert: { companyId, ...account, system: true } },
      { upsert: true },
    );
  }
}

export async function ensureBranchCash(companyId: string, branchId: string, branchCode: string): Promise<void> {
  const code = `CASH_${branchCode}`;
  await Account.updateOne(
    { companyId, code },
    { $setOnInsert: { companyId, code, name: `Cash ${branchCode}`, type: 'asset', branchId, system: true } },
    { upsert: true },
  );
}

export async function accountId(companyId: string, code: string, session?: ClientSession): Promise<string> {
  const query = Account.findOne({ companyId, code });
  const doc = session ? await query.session(session) : await query;
  if (!doc) throw new AppError('INTERNAL', `Account ${code} is missing. Ask an administrator to open the books.`, 500);
  return String(doc._id);
}

/** Rejects an unbalanced entry. One journal per source event. */
export async function postJournal(
  input: {
    companyId: string;
    branchId: string;
    sourceType: string;
    sourceId: string;
    date: Date;
    lines: JournalLine[];
  },
  session: ClientSession,
): Promise<void> {
  let debit = 0;
  let credit = 0;
  for (const line of input.lines) {
    if (line.debitPaise < 0 || line.creditPaise < 0 || (line.debitPaise > 0 && line.creditPaise > 0)) {
      throw new AppError('VALIDATION', 'A journal line is either a debit or a credit, never both, and never negative.', 400);
    }
    debit += line.debitPaise;
    credit += line.creditPaise;
  }
  if (debit !== credit) {
    throw new AppError('UNBALANCED', `This entry does not balance. Debit ${debit} paise, credit ${credit} paise.`, 500);
  }
  const seq = await nextSequence(`journal:${input.companyId}`, session);
  await JournalEntry.create(
    [
      {
        companyId: input.companyId,
        number: `JV-${String(seq + 1).padStart(6, '0')}`,
        date: input.date,
        branchId: input.branchId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        lines: input.lines,
        status: 'posted',
      },
    ],
    { session },
  );
}
