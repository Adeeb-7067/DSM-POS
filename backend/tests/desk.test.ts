import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { Invoice } from '../src/modules/sales/model';
import { CreditNote } from '../src/modules/operations/model';
import { openShift, seedDb, tokenFor } from './helpers';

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
    const tooBig = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'promo', title: 'QA150', data: { percent: 150 } });
    expect(tooBig.status).toBe(400);
    const raised = await request(app).patch(`/api/v1/desk/records/${promo.body.id}`).set(auth).send({ data: { percent: 150 } });
    expect(raised.status).toBe(400);
    const customer = await request(app).post('/api/v1/customers').set(auth).send({ name: 'Email Check', phone: '9876512345' });
    expect(customer.status).toBe(201);
    const badEmail = await request(app).patch(`/api/v1/desk/customers/${customer.body.id}`).set(auth).send({ email: 'not-an-email' });
    expect(badEmail.status).toBe(400);
    const goodEmail = await request(app).patch(`/api/v1/desk/customers/${customer.body.id}`).set(auth).send({ email: 'buyer@example.com', phone: '+91 98765 54321', gstin: '23AABCU9603R1ZM' });
    expect(goodEmail.status).toBe(200);
    expect(goodEmail.body.phone).toBe('9876554321');
    expect(goodEmail.body.gstin).toBe('23AABCU9603R1ZM');
    const bloated = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'note', title: 'Big note', data: { text: 'x'.repeat(70_000) } });
    expect(bloated.status).toBe(400);
    const shift = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'shift', title: 'Counter 1', amountPaise: 50000 });
    expect(shift.status).toBe(201);
    const second = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'shift', title: 'Counter 2', amountPaise: 10000 });
    expect(second.status).toBe(409);
  });

  it('applies a promo on a bill and reverses the journal when the invoice is cancelled', async () => {
    const seeded = await seedDb();
    const owner = await tokenFor('owner@dsm.test', 'Owner@123');
    const ownerAuth = { Authorization: `Bearer ${owner}` };
    await openShift(ownerAuth, seeded.branches.BPL.id);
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

  it('lets a cashier read promos and shifts, and refuses salary, payroll, and purchase orders', async () => {
    await seedDb();
    const owner = await tokenFor('owner@dsm.test', 'Owner@123');
    const cashier = await tokenFor('bpl.cashier@dsm.test', 'Cashier@123');
    const accountant = await tokenFor('accounts@dsm.test', 'Accounts@123');
    const ownerAuth = { Authorization: `Bearer ${owner}` };
    const cashierAuth = { Authorization: `Bearer ${cashier}` };
    const accountantAuth = { Authorization: `Bearer ${accountant}` };

    for (const kind of ['salary', 'payroll', 'bankAccount', 'expense', 'purchaseOrder', 'notAKind']) {
      const refused = await request(app).get('/api/v1/desk/records').query({ kind }).set(cashierAuth);
      expect(refused.status).toBe(403);
    }
    const promos = await request(app).get('/api/v1/desk/records').query({ kind: 'promo' }).set(cashierAuth);
    expect(promos.status).toBe(200);
    const shifts = await request(app).get('/api/v1/desk/records').query({ kind: 'shift' }).set(cashierAuth);
    expect(shifts.status).toBe(200);

    for (const kind of ['salary', 'payroll', 'expense', 'income', 'promo']) {
      const allowed = await request(app).get('/api/v1/desk/records').query({ kind }).set(ownerAuth);
      expect(allowed.status).toBe(200);
    }
    const expense = await request(app).get('/api/v1/desk/records').query({ kind: 'expense' }).set(accountantAuth);
    expect(expense.status).toBe(200);
    const income = await request(app).get('/api/v1/desk/records').query({ kind: 'income' }).set(accountantAuth);
    expect(income.status).toBe(200);
    const salary = await request(app).get('/api/v1/desk/records').query({ kind: 'salary' }).set(accountantAuth);
    expect(salary.status).toBe(403);
  });

  it('totals every invoice in the India date range and skips cancelled bills', async () => {
    const seeded = await seedDb();
    const owner = await tokenFor('owner@dsm.test', 'Owner@123');
    const manager = await tokenFor('bpl.manager@dsm.test', 'Manager@123');
    const april = new Date('2026-04-15T06:30:00.000Z');
    const march = new Date('2026-03-15T06:30:00.000Z');
    const base = {
      companyId: seeded.companyId,
      locationId: seeded.branches.BPL.locations.FLOOR,
      gstin: '23AADSM1234E1Z5',
      seriesKey: 'range-test',
      channel: 'pos',
      placeOfSupplyState: '23',
      customerName: 'Range',
      lines: [{ sku: 'X', name: 'Item', qty: 1, gstRate: 18, taxablePaise: 100, cgstPaise: 9, sgstPaise: 9, igstPaise: 0, lineTotalPaise: 118 }],
      taxablePaise: 100,
      cgstPaise: 9,
      sgstPaise: 9,
      igstPaise: 0,
      roundOffPaise: 0,
      totalPaise: 118,
      amountPaidPaise: 118,
      balancePaise: 0,
      status: 'paid',
      createdBy: seeded.users.owner,
    };
    const docs = Array.from({ length: 1001 }, (_, index) => ({
      ...base,
      branchId: seeded.branches.BPL.id,
      number: `APR-${index}`,
      createdAt: april,
      updatedAt: april,
    }));
    docs.push({ ...base, branchId: seeded.branches.BPL.id, number: 'APR-CANCEL', status: 'cancelled', createdAt: april, updatedAt: april });
    docs.push({ ...base, branchId: seeded.branches.BPL.id, number: 'MAR-1', createdAt: march, updatedAt: march });
    docs.push({ ...base, branchId: seeded.branches.IND.id, number: 'IND-1', createdAt: april, updatedAt: april });
    await Invoice.insertMany(docs);

    const bhopal = await request(app)
      .get('/api/v1/desk/reports')
      .query({ from: '2026-04-01', to: '2026-04-30', branchId: seeded.branches.BPL.id })
      .set({ Authorization: `Bearer ${owner}` });
    expect(bhopal.status).toBe(200);
    expect(bhopal.body.invoiceCount).toBe(1001);
    expect(bhopal.body.tax.cgstPaise).toBe(1001 * 9);
    expect(bhopal.body.tax.sgstPaise).toBe(1001 * 9);
    expect(bhopal.body.salesPaise).toBe(1001 * 118);

    const sales = await request(app)
      .get('/api/v1/ops/reports/sales')
      .query({ from: '2026-04-01', to: '2026-04-30', branchId: seeded.branches.BPL.id })
      .set({ Authorization: `Bearer ${owner}` });
    expect(sales.body.salesPaise).toBe(1001 * 118);
    expect(sales.body.days).toEqual([{ day: '2026-04-15', bills: 1001, totalPaise: 1001 * 118, taxPaise: 1001 * 18 }]);

    const marchOnly = await request(app)
      .get('/api/v1/desk/reports')
      .query({ from: '2026-03-01', to: '2026-03-31', branchId: seeded.branches.BPL.id })
      .set({ Authorization: `Bearer ${owner}` });
    expect(marchOnly.body.invoiceCount).toBe(1);

    const scoped = await request(app)
      .get('/api/v1/desk/reports')
      .query({ from: '2026-04-01', to: '2026-04-30' })
      .set({ Authorization: `Bearer ${manager}` });
    expect(scoped.body.invoiceCount).toBe(1001);
    const other = await request(app)
      .get('/api/v1/desk/reports')
      .query({ branchId: seeded.branches.IND.id })
      .set({ Authorization: `Bearer ${manager}` });
    expect(other.status).toBe(403);
    expect(mongoose.Types.ObjectId.isValid(seeded.companyId)).toBe(true);
  });

  it('expects 1,200 cash after 500 float, 800 cash sales and a 100 refund, and ignores UPI', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const shift = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'shift', title: 'Till 1', amountPaise: 50_000 });
    expect(shift.status).toBe(201);
    const at = new Date(new Date(shift.body.createdAt).getTime() + 1000);
    await Invoice.create({
      companyId: seeded.companyId,
      branchId: seeded.branches.BPL.id,
      locationId: seeded.branches.BPL.locations.FLOOR,
      gstin: '23AADSM1234E1Z5',
      number: 'SHIFT-1',
      seriesKey: 'shift-test',
      channel: 'pos',
      placeOfSupplyState: '23',
      lines: [],
      taxablePaise: 110_000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      roundOffPaise: 0,
      totalPaise: 110_000,
      amountPaidPaise: 110_000,
      balancePaise: 0,
      payments: [
        { method: 'cash', amountPaise: 80_000 },
        { method: 'upi', amountPaise: 30_000 },
      ],
      status: 'paid',
      createdBy: seeded.users.owner,
      createdAt: at,
      updatedAt: at,
    });
    await CreditNote.create({
      companyId: seeded.companyId,
      branchId: seeded.branches.BPL.id,
      invoiceId: new mongoose.Types.ObjectId(),
      invoiceNumber: 'SHIFT-1',
      number: 'CN-SHIFT',
      lines: [],
      taxablePaise: 10_000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalPaise: 10_000,
      refundMethod: 'cash',
      refundCashPaise: 10_000,
      reason: 'Customer return',
      createdBy: seeded.users.owner,
      createdAt: at,
      updatedAt: at,
    });
    const summary = await request(app).get(`/api/v1/desk/shifts/${shift.body.id}`).set(auth);
    expect(summary.status).toBe(200);
    expect(summary.body.expectedPaise).toBe(120_000);
    expect(summary.body.upiPaise).toBe(30_000);
    const paidOut = await request(app).post(`/api/v1/desk/shifts/${shift.body.id}/cash`).set(auth).send({ direction: 'out', amountPaise: 5_000, reason: 'Tea for staff' });
    expect(paidOut.body.expectedPaise).toBe(115_000);
    const closed = await request(app).post(`/api/v1/desk/shifts/${shift.body.id}/close`).set(auth).send({ countedPaise: 115_000 });
    expect(closed.status).toBe(200);
    expect(closed.body.differencePaise).toBe(0);
    const again = await request(app).post(`/api/v1/desk/shifts/${shift.body.id}/close`).set(auth).send({ countedPaise: 115_000 });
    expect(again.status).toBe(409);

    const next = await request(app).post('/api/v1/desk/records').set(auth).send({ kind: 'shift', title: 'Till 2', amountPaise: 0 });
    const off = await request(app).post(`/api/v1/desk/shifts/${next.body.id}/close`).set(auth).send({ countedPaise: 200_000 });
    expect(off.status).toBe(400);
    const noted = await request(app).post(`/api/v1/desk/shifts/${next.body.id}/close`).set(auth).send({ countedPaise: 200_000, note: 'Opening float was short' });
    expect(noted.status).toBe(200);
  });

  it('needs a manager PIN when a cashier closes with a cash difference, and refuses negative floats and empty orders', async () => {
    await seedDb();
    const owner = { Authorization: `Bearer ${await tokenFor('owner@dsm.test', 'Owner@123')}` };
    const cashier = { Authorization: `Bearer ${await tokenFor('bpl.cashier@dsm.test', 'Cashier@123')}` };
    const negative = await request(app).post('/api/v1/desk/records').set(cashier).send({ kind: 'shift', title: 'Till', amountPaise: -50_000 });
    expect(negative.status).toBe(400);
    const shift = await request(app).post('/api/v1/desk/records').set(cashier).send({ kind: 'shift', title: 'Till', amountPaise: 0 });
    expect(shift.status).toBe(201);
    const tooMuch = await request(app).post(`/api/v1/desk/shifts/${shift.body.id}/cash`).set(cashier).send({ direction: 'out', amountPaise: 100, reason: 'Tea' });
    expect(tooMuch.status).toBe(400);
    const noPin = await request(app).post(`/api/v1/desk/shifts/${shift.body.id}/close`).set(cashier).send({ countedPaise: 200_000, note: 'Found extra cash' });
    expect(noPin.status).toBe(403);
    expect(noPin.body.code).toBe('APPROVAL_REQUIRED');
    const ownPin = await request(app).post(`/api/v1/desk/shifts/${shift.body.id}/close`).set(cashier).send({ countedPaise: 200_000, note: 'Found extra cash', approval: { pin: '1234' } });
    expect(ownPin.status).toBe(403);
    const approved = await request(app).post(`/api/v1/desk/shifts/${shift.body.id}/close`).set(cashier).send({ countedPaise: 200_000, note: 'Found extra cash', approval: { pin: '5678' } });
    expect(approved.status).toBe(200);
    expect(approved.body.differencePaise).toBe(200_000);
    expect(approved.body.approvedBy).toBeTruthy();
    const emptyOrder = await request(app).post('/api/v1/desk/records').set(owner).send({ kind: 'purchaseOrder', title: 'Empty', data: { lines: [] } });
    expect(emptyOrder.status).toBe(400);
    expect((await request(app).patch(`/api/v1/desk/records/${shift.body.id}`).set(cashier).send({ status: 'open', amountPaise: 0 })).status).toBe(409);
    expect((await request(app).post('/api/v1/desk/records').set(owner).send({ kind: 'supplierReturn', title: 'Fake' })).status).toBe(400);
    const sneaky = await request(app).post('/api/v1/desk/records').set(cashier).send({ kind: 'shift', title: 'Till Fake', status: 'closed', data: { close: { differencePaise: 0 } } });
    expect(sneaky.status).toBe(201);
    expect(sneaky.body.status).toBe('open');
    expect(sneaky.body.data.close).toBeUndefined();
  });
});
