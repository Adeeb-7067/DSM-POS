import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { seedDb, tokenFor } from './helpers';

describe('desk records', () => {
  it('keeps promo codes unique and allows only one open register', async () => {
    await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const promo = await request(app).post('/api/v1/desk/records').set(auth).send({
      kind: 'promo',
      title: 'save10',
      amountPaise: 1000,
      data: { percent: 10 },
    });
    expect(promo.status).toBe(201);
    expect(promo.body.title).toBe('SAVE10');
    const again = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'promo', title: 'SAVE10', data: { percent: 10 } });
    expect(again.status).toBe(409);
    const shift = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'shift', title: 'Counter 1', amountPaise: 50000 });
    expect(shift.status).toBe(201);
    const second = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'shift', title: 'Counter 2', amountPaise: 10000 });
    expect(second.status).toBe(409);
  });

  it('applies a promo on a bill and reverses the journal when the invoice is cancelled', async () => {
    const seeded = await seedDb();
    const owner = await tokenFor('owner@dsm.test', 'Owner@123');
    const ownerAuth = { Authorization: `Bearer ${owner}` };
    await request(app).post('/api/v1/desk/records').set(ownerAuth).send({ kind: 'promo', title: 'SAVE10', data: { percent: 10 } });
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(ownerAuth);
    const item = products.body.items[0].stockItems[0];
    const preview = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set(ownerAuth)
      .send({ code: item.qr, locationId: seeded.branches.BPL.locations.FLOOR });
    const probe = await request(app)
      .post('/api/v1/pos/bills')
      .set(ownerAuth)
      .set('Idempotency-Key', 'coupon-probe-0001')
      .send({
        locationId: seeded.branches.BPL.locations.FLOOR,
        lines: [{ stockItemId: item.id, qty: 1 }],
        couponCode: 'save10',
        payments: [{ method: 'bank', amountPaise: 10_000_000 }],
      });
    expect(probe.status).toBe(400);
    const totalPaise = probe.body.details.totalPaise as number;
    expect(totalPaise).toBeLessThan(preview.body.lineTotalPaise);
    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(ownerAuth)
      .set('Idempotency-Key', 'coupon-bill-0001')
      .send({
        locationId: seeded.branches.BPL.locations.FLOOR,
        lines: [{ stockItemId: item.id, qty: 1 }],
        couponCode: 'SAVE10',
        salesperson: 'Ravi',
        payments: [{ method: 'bank', amountPaise: totalPaise }],
      });
    expect(bill.status).toBe(201);
    expect(bill.body.totalPaise).toBe(totalPaise);
    const cancelled = await request(app)
      .post(`/api/v1/desk/invoices/${bill.body.id}/cancel`)
      .set(ownerAuth)
      .send({ reason: 'Cancelled from test' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('cancelled');
    const { JournalEntry } = await import('../src/modules/accounting/model');
    const reverse = await JournalEntry.findOne({ sourceType: 'invoice-cancel', sourceId: bill.body.id });
    expect(reverse).toBeTruthy();
    const debit = reverse?.lines.reduce((sum, line) => sum + line.debitPaise, 0);
    const credit = reverse?.lines.reduce((sum, line) => sum + line.creditPaise, 0);
    expect(debit).toBe(credit);
  });

  it('converts a two-line quote once and refuses a second attendance for the same day', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ limit: 50 }).set(auth);
    const rows = products.body.items as Array<{ name: string; stockItems: Array<{ id: string }> }>;
    const first = rows.find((row) => /DHT22/i.test(row.name))?.stockItems[0];
    const second = rows.find((row) => /Jumper/i.test(row.name))?.stockItems[0];
    if (!first || !second) throw new Error('need two SKUs');
    const quote = await request(app).post('/api/v1/desk/records').set(auth).send({
      kind: 'quote',
      title: 'Workshop quote',
      data: {
        phone: '9876543210',
        customerName: 'Workshop quote',
        locationId: seeded.branches.BPL.locations.FLOOR,
        lines: [
          { stockItemId: first.id, qty: 1 },
          { stockItemId: second.id, qty: 2 },
        ],
      },
    });
    expect(quote.status).toBe(201);
    const converted = await request(app).post(`/api/v1/desk/quotes/${quote.body.id}/convert`).set(auth);
    expect(converted.status).toBe(200);
    expect(converted.body.invoice.lines).toHaveLength(2);
    const again = await request(app).post(`/api/v1/desk/quotes/${quote.body.id}/convert`).set(auth);
    expect(again.status).toBe(409);

    const present = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'attendance', title: 'Ravi Kumar' });
    expect(present.status).toBe(201);
    const duplicate = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'attendance', title: 'Ravi Kumar' });
    expect(duplicate.status).toBe(409);
  });
});
