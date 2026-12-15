import mongoose, { type ClientSession } from 'mongoose';
import { logger } from './logger';

const outboxSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    type: { type: String, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['pending', 'processing', 'done', 'failed'], default: 'pending' },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    lastError: { type: String, default: null },
    doneAt: { type: Date, default: null },
  },
  { timestamps: true },
);

outboxSchema.index({ status: 1, nextAttemptAt: 1 });

interface OutboxDoc {
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  type: string;
  payload: unknown;
  status: 'pending' | 'processing' | 'done' | 'failed';
  attempts: number;
  nextAttemptAt: Date;
  lastError: string | null;
}

const Outbox: mongoose.Model<OutboxDoc> = mongoose.models.Outbox ?? mongoose.model<OutboxDoc>('Outbox', outboxSchema);

export type OutboxHandler = (payload: unknown) => Promise<void>;

export async function enqueue(
  session: ClientSession,
  event: { companyId: string; type: string; payload: unknown },
): Promise<void> {
  await Outbox.create(
    [
      {
        companyId: event.companyId,
        type: event.type,
        payload: event.payload,
        status: 'pending',
        attempts: 0,
        nextAttemptAt: new Date(),
      },
    ],
    { session },
  );
}

export async function processOutbox(handlers: Record<string, OutboxHandler>, limit = 20): Promise<number> {
  const due = await Outbox.find({ status: 'pending', nextAttemptAt: { $lte: new Date() } })
    .sort({ nextAttemptAt: 1 })
    .limit(limit);
  let done = 0;
  for (const event of due) {
    const claimed = await Outbox.updateOne({ _id: event._id, status: 'pending' }, { $set: { status: 'processing' } });
    if (claimed.modifiedCount !== 1) continue;
    const handler = handlers[event.type];
    if (!handler) {
      // shortcut: unknown event types wait a minute instead of failing, so a handler added later can still run them.
      await Outbox.updateOne(
        { _id: event._id },
        { $set: { status: 'pending', nextAttemptAt: new Date(Date.now() + 60_000) } },
      );
      continue;
    }
    try {
      await handler(event.payload);
      await Outbox.updateOne({ _id: event._id }, { $set: { status: 'done', doneAt: new Date(), lastError: null } });
      done += 1;
    } catch (err) {
      const attempts = event.attempts + 1;
      const failed = attempts >= 10;
      const delay = Math.min(30 * 60 * 1000, 1000 * 2 ** attempts);
      const message = err instanceof Error ? err.message : 'The background job failed.';
      await Outbox.updateOne(
        { _id: event._id },
        {
          $set: {
            status: failed ? 'failed' : 'pending',
            attempts,
            lastError: message,
            nextAttemptAt: new Date(Date.now() + delay),
          },
        },
      );
      logger.warn({ type: event.type, attempts, err: message }, 'outbox attempt failed');
    }
  }
  return done;
}

