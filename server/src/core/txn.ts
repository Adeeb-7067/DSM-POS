import mongoose, { type ClientSession } from 'mongoose';
import { AppError } from './errors';

/**
 * Run `fn` in a multi-document transaction.
 * Mongoose retries TransientTransactionError and only retries the commit on UnknownTransactionCommitResult.
 * `fn` may run twice if the first attempt is aborted — only write to the database (and the outbox) inside it.
 */
export async function withTxn<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let ran = false;
    let result: T | undefined;
    await session.withTransaction(
      async () => {
        result = await fn(session);
        ran = true;
      },
      {
        readPreference: 'primary',
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
      },
    );
    if (!ran) {
      throw new AppError('INTERNAL', 'The save did not run. Try again.', 500);
    }
    return result as T;
  } finally {
    await session.endSession();
  }
}
