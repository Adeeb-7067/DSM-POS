import type { Query, Schema } from 'mongoose';
import { AppError } from './errors';

/** Ledgers and audit logs are insert-only. Corrections are new rows, never edits. */
export function insertOnly(schema: Schema, what: string): void {
  const block = function blockMutation(this: Query<unknown, unknown>) {
    throw new AppError('IMMUTABLE', `${what} cannot be edited or deleted. Record a reversing entry instead.`, 409);
  };
  schema.pre('updateOne', block);
  schema.pre('updateMany', block);
  schema.pre('findOneAndUpdate', block);
  schema.pre('findOneAndDelete', block);
  schema.pre('findOneAndReplace', block);
  schema.pre('deleteOne', block);
  schema.pre('deleteMany', block);
  schema.pre('replaceOne', block);
  // shortcut: bulkWrite is not rejected by a hook, services must not call it on an insert-only collection.
  schema.pre('save', function rejectUpdate(next) {
    if (!this.isNew) {
      next(new AppError('IMMUTABLE', `${what} cannot be edited or deleted. Record a reversing entry instead.`, 409));
      return;
    }
    next();
  });
}
