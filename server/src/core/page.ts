import mongoose from 'mongoose';
import { AppError } from './errors';

export function parseCursor(cursor?: string): mongoose.Types.ObjectId | null {
  if (!cursor) return null;
  if (!mongoose.isValidObjectId(cursor)) {
    throw new AppError('VALIDATION', 'The page cursor is not valid. Reload the list.', 400);
  }
  return new mongoose.Types.ObjectId(cursor);
}

export function withCursor(filter: Record<string, unknown>, cursor?: string): Record<string, unknown> {
  const id = parseCursor(cursor);
  if (!id) return filter;
  const current = filter._id;
  if (current && typeof current === 'object') {
    return { ...filter, _id: { ...(current as object), $lt: id } };
  }
  return { ...filter, _id: { $lt: id } };
}

export function pageResult<T extends { _id: mongoose.Types.ObjectId }>(
  rows: T[],
  limit: number,
): { rows: T[]; nextCursor: string | null } {
  if (rows.length <= limit) return { rows, nextCursor: null };
  const kept = rows.slice(0, limit);
  const last = kept[kept.length - 1];
  return { rows: kept, nextCursor: last ? String(last._id) : null };
}
