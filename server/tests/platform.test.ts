import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { writeAudit } from '../src/core/audit';
import { nextSequence } from '../src/core/counters';
import { errorHandler } from '../src/core/http';
import { withIdempotency } from '../src/core/idempotency';
import { enqueue, processOutbox } from '../src/core/outbox';
import { withTxn } from '../src/core/txn';
import type { Actor } from '../src/core/types';

function actor(): Actor {
  return {
    id: new mongoose.Types.ObjectId().toString(),
    companyId: new mongoose.Types.ObjectId().toString(),
    name: 'Test Owner',
    email: 'test@dsm.test',
    roleNames: ['Owner'],
    permissions: new Set(['pos.bill.create']),
    limits: {
      maxDiscountPercent: null,
      maxRefundPaise: null,
      canSellBelowCost: true,
      maxAdjustmentValuePaise: null,
    },
    scopeType: 'all',
    branchIds: 'all',
    locationIds: 'all',
    tokenVersion: 0,
    sessionId: null,
  };
}

describe('transactions, counters, idempotency, audit, outbox', () => {
  it('saves nothing when a transaction throws', async () => {
    const { Branch } = await import('../src/modules/organization/model');
    await expect(
      withTxn(async (session) => {
        await Branch.create(
          [
            {
              companyId: new mongoose.Types.ObjectId(),
              code: 'ZZZ',
              name: 'Temp',
              addressLine1: '1 Road',
              city: 'Bhopal',
              state: 'Madhya Pradesh',
              stateCode: '23',
              pincode: '462001',
              gstin: '23AADSM1234E1Z5',
              status: 'active',
            },
          ],
          { session },
        );
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await Branch.countDocuments({ code: 'ZZZ' })).toBe(0);
  });

  it('issues unique gapless numbers under concurrent transactions', async () => {
    const key = 'invoice:23AADSM1234E1Z5:26-27';
    const numbers = await Promise.all(
      Array.from({ length: 20 }, () => withTxn((session) => nextSequence(key, session))),
    );
    const sorted = [...numbers].sort((a, b) => a - b);
    expect(new Set(sorted).size).toBe(20);
    expect(sorted[0]).toBe(1);
    expect(sorted[19]).toBe(20);
  });

  it('returns the same response for the same Idempotency-Key and does not write twice', async () => {
    const who = actor();
    const Marker = (mongoose.models.IdemMarker ??
      mongoose.model('IdemMarker', new mongoose.Schema({ n: Number }))) as mongoose.Model<{ n: number }>;
    await Marker.createCollection();
    const mini = express();
    mini.use(express.json());
    mini.use((req, _res, next) => {
      req.actor = who;
      next();
    });
    mini.post('/api/v1/pos/bills', async (req, res, next) => {
      try {
        const result = await withIdempotency(req, async (session) => {
          const [doc] = await Marker.create([{ n: 1 }], { session });
          if (!doc) throw new Error('marker missing');
          return { status: 201, body: { id: String(doc._id) } };
        });
        res.status(result.status).json(result.body);
      } catch (err) {
        next(err);
      }
    });
    mini.use(errorHandler);

    const key = 'bill-key-0001';
    const first = await request(mini).post('/api/v1/pos/bills').set('Idempotency-Key', key);
    const second = await request(mini).post('/api/v1/pos/bills').set('Idempotency-Key', key);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await Marker.countDocuments()).toBe(1);

    const [left, right] = await Promise.all([
      request(mini).post('/api/v1/pos/bills').set('Idempotency-Key', 'bill-key-0002'),
      request(mini).post('/api/v1/pos/bills').set('Idempotency-Key', 'bill-key-0002'),
    ]);
    const statuses = [left.status, right.status].sort();
    expect(statuses).toEqual([201, 201]);
    expect(left.body).toEqual(right.body);
    expect(await Marker.countDocuments()).toBe(2);

    const missing = await request(mini).post('/api/v1/pos/bills');
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('rolls the outbox back with the transaction, then a worker can finish a committed event', async () => {
    const companyId = new mongoose.Types.ObjectId().toString();
    await expect(
      withTxn(async (session) => {
        await enqueue(session, { companyId, type: 'test.ping', payload: { ok: true } });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await mongoose.model('Outbox').countDocuments()).toBe(0);

    await withTxn(async (session) => {
      await enqueue(session, { companyId, type: 'test.ping', payload: { ok: true } });
    });
    let seen = 0;
    const done = await processOutbox({
      'test.ping': async () => {
        seen += 1;
      },
    });
    expect(done).toBe(1);
    expect(seen).toBe(1);
    expect(await mongoose.model('Outbox').countDocuments({ status: 'done' })).toBe(1);
  });

  it('rejects updates and deletes of audit logs', async () => {
    const companyId = new mongoose.Types.ObjectId().toString();
    await writeAudit({
      companyId,
      action: 'login',
      entity: 'user',
      entityId: new mongoose.Types.ObjectId().toString(),
      actorName: 'Test Owner',
    });
    const AuditLog = mongoose.model('AuditLog');
    await expect(AuditLog.updateOne({}, { $set: { action: 'tamper' } })).rejects.toThrow(/cannot be edited/i);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/cannot be edited/i);
    expect(await AuditLog.countDocuments()).toBe(1);
  });
});
