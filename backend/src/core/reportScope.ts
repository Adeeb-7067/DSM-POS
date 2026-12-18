import mongoose from 'mongoose';
import { AppError } from './errors';
import { assertBranch } from './scope';
import { istMidnight } from './time';
import type { Actor } from './types';

export interface ReportQuery {
  branchId?: string;
  from?: string;
  to?: string;
}

function reportWindow(query: ReportQuery): Record<string, Date> | undefined {
  const from = query.from ? istMidnight(query.from) : undefined;
  const to = query.to ? istMidnight(query.to) : undefined;
  if ((query.from && !from) || (query.to && !to)) {
    throw new AppError('VALIDATION', 'Use dates as YYYY-MM-DD.', 400);
  }
  if (from && to && from.getTime() > to.getTime()) {
    throw new AppError('VALIDATION', 'The from date must be on or before the to date.', 400);
  }
  const window: Record<string, Date> = {};
  if (from) window.$gte = from;
  if (to) window.$lt = new Date(to.getTime() + 86_400_000);
  return Object.keys(window).length > 0 ? window : undefined;
}

/** Company, branch scope, and an inclusive India-day range on `dateField`. */
export function scopedMatch(actor: Actor, query: ReportQuery, dateField: string): Record<string, unknown> {
  const filter: Record<string, unknown> = { companyId: new mongoose.Types.ObjectId(actor.companyId) };
  if (query.branchId) {
    assertBranch(actor, query.branchId);
    filter.branchId = new mongoose.Types.ObjectId(query.branchId);
  } else if (actor.branchIds !== 'all') {
    filter.branchId = { $in: actor.branchIds.map((id) => new mongoose.Types.ObjectId(id)) };
  }
  const window = reportWindow(query);
  if (window) filter[dateField] = window;
  return filter;
}

export function readReportQuery(query: Record<string, unknown>): ReportQuery {
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
  const branchId = text(query.branchId);
  if (branchId && !mongoose.isValidObjectId(branchId)) {
    throw new AppError('VALIDATION', 'Choose a branch from the list.', 400);
  }
  return { branchId, from: text(query.from), to: text(query.to) };
}
