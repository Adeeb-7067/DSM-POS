import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { seedDb, tokenFor } from './helpers';
import { withTxn } from '../src/core/txn';
import { post, reconcile } from '../src/modules/inventory/service';
import mongoose from 'mongoose';

describe('catalog, stock and billing', () => {
  it('gives every new stock item one QR, and a price change keeps that QR', async () => {
    await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const list = await request(app).get('/api/v1/products').query({ q: 'ESP32' }).set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    const product = list.body.items[0];
    expect(product.stockItems.length).toBe(2);
    const item = product.stockItems[0];
    expect(item.qr).toMatch(/^DSM1:[A-Z2-7]{12}$/);
    const priced = await request(app)
      .patch(`/api/v1/products/stock-items/${item.id}/price`)
      .set('Authorization', `Bearer ${token}`)
      .send({ sellingPricePaise: item.sellingPricePaise - 100, reason: 'Shelf offer' });
    expect(priced.status).toBe(200);
    expect(priced.body.qr).toBe(item.qr);
    expect(priced.body.previousQr).toBe(item.qr);
  });

  it('edits a product and hides it after archive', async () => {
    await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const list = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const id = list.body.items[0].id as string;
    const edited = await request(app).patch(`/api/v1/products/${id}`).set(auth).send({ name: 'DHT22 Sensor', hsn: '90251900' });
    expect(edited.status).toBe(200);
    expect(edited.body.name).toBe('DHT22 Sensor');
    expect(edited.body.hsn).toBe('90251900');
    const archived = await request(app).patch(`/api/v1/products/${id}`).set(auth).send({ status: 'archived' });
    expect(archived.status).toBe(200);
    expect(archived.body.status).toBe('archived');
    const after = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    expect(after.body.items.find((item: { id: string }) => item.id === id)).toBeUndefined();
  });

  it('resolves a QR and rejects an unknown code', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('bpl.cashier@dsm.test', 'Cashier@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const qr = products.body.items[0].stockItems[0].qr as string;
    const resolved = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set(auth)
      .send({ code: qr, locationId: seeded.branches.BPL.locations.FLOOR });
    expect(resolved.status).toBe(200);
    expect(resolved.body.sku).toBe('DSM-DHT22');
    expect(resolved.body.available).toBeGreaterThan(0);
    const bySku = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set(auth)
      .send({ code: 'DSM-DHT22', locationId: seeded.branches.BPL.locations.FLOOR });
    expect(bySku.status).toBe(200);
    expect(bySku.body.sku).toBe('DSM-DHT22');
    const byHyphen = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set(auth)
      .send({ code: qr.replace('DSM1:', 'DSM1-').toLowerCase(), locationId: seeded.branches.BPL.locations.FLOOR });
    expect(byHyphen.status).toBe(200);
    expect(byHyphen.body.code).toBe(qr);
    const missing = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set(auth)
      .send({ code: 'DSM1:AAAAAAAAAAAA', locationId: seeded.branches.BPL.locations.FLOOR });
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('NOT_FOUND');
    const otherBranch = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set(auth)
      .send({ code: qr, locationId: seeded.branches.NGP.locations.FLOOR });
    expect(otherBranch.status).toBe(403);
  });

  it('lets only one of two concurrent sales take the last units', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set('Authorization', `Bearer ${token}`);
    const stockItemId = products.body.items[0].stockItems[0].id as string;
    const locationId = seeded.branches.BPL.locations.FLOOR;
    if (!locationId) throw new Error('missing floor');
    await withTxn((session) =>
      post(
        [
          {
            companyId: seeded.companyId,
            stockItemId,
            locationId,
            branchId: seeded.branches.BPL.id,
            qtyChange: -25,
            bucket: 'onHand',
            movementType: 'adjustment',
            userId: seeded.users.owner,
            reason: 'Set stock to 5',
          },
        ],
        session,
      ),
    );
    const sell = () =>
      withTxn((session) =>
        post(
          [
            {
              companyId: seeded.companyId,
              stockItemId,
              locationId,
              branchId: seeded.branches.BPL.id,
              qtyChange: -3,
              bucket: 'onHand',
              movementType: 'sale',
              userId: seeded.users.owner,
              reason: 'Race',
            },
          ],
          session,
        ),
      );
    const results = await Promise.allSettled([sell(), sell()]);
    const ok = results.filter((result) => result.status === 'fulfilled');
    const failed = results.filter((result) => result.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    const { InventoryBalance } = await import('../src/modules/inventory/model');
    const balance = await InventoryBalance.findOne({ stockItemId, locationId });
    expect(balance?.available).toBe(2);
    expect(balance?.onHand).toBe(2);
  });

  it('keeps the ledger equal to the balances', async () => {
    const seeded = await seedDb();
    const mismatches = await reconcile(seeded.companyId);
    expect(mismatches).toEqual([]);
  });

  it('rejects a ledger edit', async () => {
    await seedDb();
    await expect(mongoose.model('InventoryTransaction').updateOne({}, { $set: { qtyChange: 0 } })).rejects.toThrow(/cannot be edited/i);
  });

  it('completes one bill for a repeated idempotency key and posts a balanced journal', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('bpl.cashier@dsm.test', 'Cashier@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const item = products.body.items[0].stockItems[0];
    const preview = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set(auth)
      .send({ code: item.qr, locationId: seeded.branches.BPL.locations.FLOOR });
    const body = {
      locationId: seeded.branches.BPL.locations.FLOOR,
      lines: [{ stockItemId: item.id, qty: 1 }],
      payments: [{ method: 'cash', amountPaise: preview.body.lineTotalPaise }],
    };
    const key = 'cashier-bill-0001';
    const first = await request(app).post('/api/v1/pos/bills').set(auth).set('Idempotency-Key', key).send(body);
    const second = await request(app).post('/api/v1/pos/bills').set(auth).set('Idempotency-Key', key).send(body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.number).toBe(first.body.number);
    expect(first.body.cgstPaise + first.body.sgstPaise).toBeGreaterThan(0);
    expect(first.body.igstPaise).toBe(0);
    const { Invoice } = await import('../src/modules/sales/model');
    expect(await Invoice.countDocuments({ number: first.body.number })).toBe(1);
    const { JournalEntry } = await import('../src/modules/accounting/model');
    const journal = await JournalEntry.findOne({ sourceId: first.body.id });
    const debit = journal?.lines.reduce((sum, line) => sum + line.debitPaise, 0);
    const credit = journal?.lines.reduce((sum, line) => sum + line.creditPaise, 0);
    expect(debit).toBe(credit);
    const tooMuch = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'cashier-bill-0002')
      .send({ ...body, discountPaise: Math.floor(preview.body.lineTotalPaise / 2), payments: [{ method: 'cash', amountPaise: 1 }] });
    expect(tooMuch.status).toBe(403);
    expect(tooMuch.body.code).toBe('DISCOUNT_LIMIT');
  });

  it('charges IGST when Bhopal sells to the Maharashtra GSTIN', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ q: 'Arduino Uno' }).set(auth);
    const item = products.body.items[0].stockItems[0];
    const preview = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set(auth)
      .send({ code: item.qr, locationId: seeded.branches.BPL.locations.FLOOR });
    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'b2b-bill-0001')
      .send({
        locationId: seeded.branches.BPL.locations.FLOOR,
        lines: [{ stockItemId: item.id, qty: 1 }],
        customerPhone: '9800000001',
        payments: [{ method: 'upi', amountPaise: preview.body.lineTotalPaise }],
      });
    expect(bill.status).toBe(201);
    expect(bill.body.igstPaise).toBeGreaterThan(0);
    expect(bill.body.cgstPaise).toBe(0);
    expect(bill.body.placeOfSupplyState).toBe('27');
    const { JournalEntry } = await import('../src/modules/accounting/model');
    const { Account } = await import('../src/modules/accounting/model');
    const journal = await JournalEntry.findOne({ sourceId: bill.body.id });
    const upi = await Account.findOne({ companyId: seeded.companyId, code: 'UPI' });
    const cash = await Account.findOne({ companyId: seeded.companyId, code: 'CASH_BPL' });
    const upiDebit = journal?.lines.find((line) => String(line.accountId) === String(upi?._id))?.debitPaise ?? 0;
    const cashDebit = journal?.lines.find((line) => String(line.accountId) === String(cash?._id))?.debitPaise ?? 0;
    expect(upiDebit).toBe(preview.body.lineTotalPaise);
    expect(cashDebit).toBe(0);
  });

  it('blocks cashier pay-later when the customer has no credit limit', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('bpl.cashier@dsm.test', 'Cashier@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const item = products.body.items[0].stockItems[0];
    const preview = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set(auth)
      .send({ code: item.qr, locationId: seeded.branches.BPL.locations.FLOOR });
    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'credit-block-0001')
      .send({
        locationId: seeded.branches.BPL.locations.FLOOR,
        lines: [{ stockItemId: item.id, qty: 1 }],
        customerPhone: '9876500011',
        payments: [],
      });
    expect(bill.status).toBe(403);
    expect(bill.body.code).toBe('CREDIT_LIMIT');
    expect(preview.status).toBe(200);
  });

  it('prices a dealer from the quote and saves the bill for that exact total', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const stockItemId = products.body.items[0].stockItems[0].id as string;
    const floor = seeded.branches.BPL.locations.FLOOR;
    const { Customer } = await import('../src/modules/customers/model');
    await Customer.updateOne({ companyId: seeded.companyId, phone: '9800000001' }, { $set: { customerGroupId: 'dealer' } });
    const lines = [{ stockItemId, qty: 1 }];
    const walkIn = await request(app).post('/api/v1/pos/quote').set(auth).send({ locationId: floor, lines, payments: [] });
    const dealer = await request(app).post('/api/v1/pos/quote').set(auth).send({
      locationId: floor,
      lines,
      payments: [],
      customerPhone: '9800000001',
    });
    expect(walkIn.status).toBe(200);
    expect(dealer.status).toBe(200);
    expect(dealer.body.totalPaise).not.toBe(walkIn.body.totalPaise);
    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'dealer-quote-1')
      .send({
        locationId: floor,
        lines,
        customerPhone: '9800000001',
        payments: [{ method: 'cash', amountPaise: dealer.body.totalPaise }],
      });
    expect(bill.status).toBe(201);
    expect(bill.body.totalPaise).toBe(dealer.body.totalPaise);
  });

  it('receives a serial unit and sells that label once', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ q: 'Multimeter' }).set(auth);
    const stockItemId = products.body.items[0].stockItems[0].id as string;
    const floor = seeded.branches.BPL.locations.FLOOR;
    const supplier = await request(app).post('/api/v1/ops/suppliers').set(auth).send({ name: 'Meter Supplier' });
    expect(supplier.status).toBe(201);
    const receipt = await request(app).post('/api/v1/ops/receipts').set(auth).send({
      locationId: floor,
      supplierId: supplier.body.id,
      lines: [{ stockItemId, qty: 1, unitCostPaise: 50000 }],
    });
    expect(receipt.status).toBe(201);
    expect(receipt.body.serialCodes).toHaveLength(1);
    const code = receipt.body.serialCodes[0] as string;
    const sku = await request(app).post('/api/v1/identifiers/resolve').set(auth).send({ code: 'DSM-DMM-001', locationId: floor });
    expect(sku.status).toBe(409);
    expect(sku.body.code).toBe('SERIAL_REQUIRED');
    const unit = await request(app).post('/api/v1/identifiers/resolve').set(auth).send({ code, locationId: floor });
    expect(unit.status).toBe(200);
    const quote = await request(app).post('/api/v1/pos/quote').set(auth).send({
      locationId: floor,
      lines: [{ stockItemId, qty: 1, serialUnitId: unit.body.serialUnitId }],
      payments: [],
    });
    expect(quote.status).toBe(200);
    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'serial-unit-1')
      .send({
        locationId: floor,
        lines: [{ stockItemId, qty: 1, serialUnitId: unit.body.serialUnitId }],
        payments: [{ method: 'cash', amountPaise: quote.body.totalPaise }],
      });
    expect(bill.status).toBe(201);
    const again = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'serial-unit-2')
      .send({
        locationId: floor,
        lines: [{ stockItemId, qty: 1, serialUnitId: unit.body.serialUnitId }],
        payments: [{ method: 'cash', amountPaise: quote.body.totalPaise }],
      });
    expect(again.status).toBe(409);
    const balances = await request(app).get('/api/v1/inventory/balances').query({ branchId: seeded.branches.BPL.id }).set(auth);
    const row = (balances.body.items as Array<{ stockItemId: string; locationId: string; onHand: number }>).find(
      (item) => item.stockItemId === stockItemId && item.locationId === floor,
    );
    expect(row?.onHand).toBe(0);
  });

  it('refuses to scan a serial-tracked item at the counter', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('bpl.cashier@dsm.test', 'Cashier@123');
    const resolved = await request(app)
      .post('/api/v1/identifiers/resolve')
      .set({ Authorization: `Bearer ${token}` })
      .send({ code: 'DSM-KIT-001', locationId: seeded.branches.BPL.locations.FLOOR });
    expect(resolved.status).toBe(409);
    expect(resolved.body.code).toBe('SERIAL_REQUIRED');
  });

  it('uses a changed POS price, keeps the trial balance, and builds an e-invoice file', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const item = products.body.items[0].stockItems[0];
    const floor = seeded.branches.BPL.locations.FLOOR;
    const tooHigh = await request(app)
      .patch(`/api/v1/products/stock-items/${item.id}/price`)
      .set(auth)
      .send({ sellingPricePaise: item.mrpPaise + 100, reason: 'Above MRP' });
    expect(tooHigh.status).toBe(400);
    const changed = await request(app)
      .patch(`/api/v1/products/stock-items/${item.id}/price`)
      .set(auth)
      .send({ sellingPricePaise: 20000, reason: 'Counter price' });
    expect(changed.status).toBe(200);
    const quote = await request(app).post('/api/v1/pos/quote').set(auth).send({
      locationId: floor,
      lines: [{ stockItemId: item.id, qty: 1 }],
      payments: [],
    });
    expect(quote.status).toBe(200);
    expect(quote.body.totalPaise).toBe(20000);
    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'price-change-bill')
      .send({
        locationId: floor,
        lines: [{ stockItemId: item.id, qty: 1 }],
        payments: [{ method: 'cash', amountPaise: 20000 }],
      });
    expect(bill.status).toBe(201);
    const books = await request(app).get('/api/v1/desk/books').set(auth);
    expect(books.status).toBe(200);
    expect(books.body.trialDebitPaise).toBe(books.body.trialCreditPaise);
    expect(books.body.profitPaise).toBeGreaterThan(0);
    const file = await request(app).get(`/api/v1/sales/invoices/${bill.body.id}/einvoice`).set(auth);
    expect(file.status).toBe(200);
    expect(file.body.DocDtls.No).toBe(bill.body.number);
    expect(file.body.ValDtls.TotInvVal).toBe(200);
  });
});
