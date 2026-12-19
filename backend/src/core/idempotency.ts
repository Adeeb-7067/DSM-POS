import { createHash } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import type { Request } from 'express';
import { AppError } from './errors';
import { withTxn } from './txn';

const idempotencySchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    method: { type: String, required: true },
    path: { type: String, required: true },
    bodyHash: { type: String, default: null },
    status: { type: String, enum: ['pending', 'completed'], required: true },
    statusCode: { type: Number, default: null },
    responseBody: { type: mongoose.Schema.Types.Mixed, default: null },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 7 },
  },
  { versionKey: false },
);
idempotencySchema.index({ companyId: 1, key: 1 }, { unique: true });

interface IdempotencyDoc {
  key: string;
  companyId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  method: string;
  path: string;
  bodyHash: string | null;
  status: 'pending' | 'completed';
  statusCode: number | null;
  responseBody: unknown;
  createdAt: Date;
}

const IdempotencyKey: mongoose.Model<IdempotencyDoc> =
  mongoose.models.IdempotencyKey ?? mongoose.model<IdempotencyDoc>('IdempotencyKey', idempotencySchema);

const KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readKey(req: Request): string {
  const header = req.header('Idempotency-Key')?.trim() ?? '';
  if (!KEY_PATTERN.test(header)) {
    throw new AppError(
      'IDEMPOTENCY_KEY_REQUIRED',
      'Send an Idempotency-Key header (8–128 letters, numbers or dashes) so a double-click cannot create two bills.',
      400,
    );
  }
  return header;
}

async function readCompleted(key: string, companyId: string): Promise<IdempotencyDoc | null> {
  const started = Date.now();
  while (Date.now() - started < 5000) {
    const doc = await IdempotencyKey.findOne({ key, companyId });
    if (!doc) return null;
    if (doc.status === 'completed') return doc;
    // shortcut: a crashed request leaves the key pending for 60s, then the next try takes it, switch to a lock owner token if bill completion ever exceeds 60s.
    if (Date.now() - doc.createdAt.getTime() > 60_000) {
      const taken = await IdempotencyKey.deleteOne({ key, companyId, status: 'pending' });
      if (taken.deletedCount === 1) return null;
    }
    await sleep(50);
  }
  return IdempotencyKey.findOne({ key, companyId });
}

export interface IdempotentResult {
  status: number;
  body: unknown;
  replay: boolean;
}

/**
 * Successful responses are stored and replayed. A failed attempt releases the key so the cashier can retry the same bill.
 * The stored response is written inside `fn`'s transaction, so a crash cannot leave a bill without its replay record.
 */
export async function withIdempotency(
  req: Request,
  fn: (session: ClientSession) => Promise<{ status: number; body: unknown }>,
): Promise<IdempotentResult> {
  if (!req.actor) {
    throw new AppError('UNAUTHENTICATED', 'Sign in again.', 401);
  }
  const actor = req.actor;
  const key = readKey(req);
  const method = req.method;
  const path = req.originalUrl.split('?')[0] ?? req.path;
  const bodyHash = createHash('sha256').update(JSON.stringify(req.body ?? null)).digest('hex');

  const claim = async (): Promise<'fresh' | IdempotencyDoc> => {
    try {
      await IdempotencyKey.create({
        key,
        companyId: actor.companyId,
        userId: actor.id,
        method,
        path,
        bodyHash,
        status: 'pending',
        createdAt: new Date(),
      });
      return 'fresh';
    } catch (err) {
      const duplicate = typeof err === 'object' && err !== null && 'code' in err && (err as { code: number }).code === 11000;
      if (!duplicate) throw err;
      const existing = await IdempotencyKey.findOne({ key, companyId: actor.companyId });
      if (!existing) return claim();
      if (String(existing.userId) !== actor.id || existing.method !== method || existing.path !== path || (existing.bodyHash && existing.bodyHash !== bodyHash)) {
        throw new AppError(
          'IDEMPOTENCY_KEY_REUSED',
          'This Idempotency-Key was already used for a different action. Start again so you do not replay the wrong bill.',
          409,
        );
      }
      if (existing.status === 'completed') return existing;
      const waited = await readCompleted(key, actor.companyId);
      if (waited?.status === 'completed') return waited;
      if (!waited) return claim();
      throw new AppError(
        'IDEMPOTENCY_IN_PROGRESS',
        'This bill is already being saved. Wait a moment, then check whether it completed before trying again.',
        409,
      );
    }
  };

  const owned = await claim();
  if (owned !== 'fresh') {
    return { status: owned.statusCode ?? 200, body: owned.responseBody, replay: true };
  }

  try {
    const result = await withTxn(async (session) => {
      const out = await fn(session);
      await IdempotencyKey.updateOne(
        { key, companyId: actor.companyId },
        { $set: { status: 'completed', statusCode: out.status, responseBody: out.body } },
        { session },
      );
      return out;
    });
    return { ...result, replay: false };
  } catch (err) {
    await IdempotencyKey.deleteOne({ key, companyId: actor.companyId, status: 'pending' });
    throw err;
  }
}
