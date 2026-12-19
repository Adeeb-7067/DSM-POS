import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { Account, JournalEntry } from '../src/modules/accounting/model';
import { InventoryBalance, ItemCost } from '../src/modules/inventory/model';
import { openShift, seedDb, tokenFor } from './helpers';

describe('shop operations', () => {
  it('receives stock, moves it to another branch, and returns a sold unit', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    await openShift(auth, seeded.branches.BPL.id);
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const stockItemId = products.body.items[0].stockItems[0].id as string;
    const floor = seeded.branches.BPL.locations.FLOOR;
    const indoreFloor = seeded.branches.IND.locations.FLOOR;
    if (!floor || !indoreFloor) throw new Error('missing locations');

    const before = await request(app).get('/api/v1/inventory/balances').query({ branchId: seeded.branches.BPL.id }).set(auth);
    const start = (before.body.items as Array<{ stockItemId: string; locationId: string; onHand: number }>).find(
      (row) => row.stockItemId === stockItemId && row.locationId === floor,
    )?.onHand ?? 0;

    const supplier = await request(app).post('/api/v1/ops/suppliers').set(auth).send({ name: 'Bhopal Components', gstin: '' });
    expect(supplier.status).toBe(201);
    const receiptBody = { locationId: floor, supplierId: supplier.body.id, lines: [{ stockItemId, qty: 4, unitCostPaise: 10000 }] };
    const receipt = await request(app).post('/api/v1/ops/receipts').set(auth).set('Idempotency-Key', 'ops-receipt-1').send(receiptBody);
    expect(receipt.status).toBe(201);
    const receiptAgain = await request(app).post('/api/v1/ops/receipts').set(auth).set('Idempotency-Key', 'ops-receipt-1').send(receiptBody);
    expect(receiptAgain.body.number).toBe(receipt.body.number);

    const afterReceipt = await request(app).get('/api/v1/inventory/balances').query({ branchId: seeded.branches.BPL.id }).set(auth);
    const received = (afterReceipt.body.items as Array<{ stockItemId: string; locationId: string; onHand: number }>).find(
      (row) => row.stockItemId === stockItemId && row.locationId === floor,
    );
    expect(received?.onHand).toBe(start + 4);

    const transfer = await request(app).post('/api/v1/ops/transfers').set(auth).set('Idempotency-Key', 'ops-transfer-1').send({
      fromLocationId: floor,
      toLocationId: indoreFloor,
      lines: [{ stockItemId, qty: 1 }],
    });
    expect(transfer.status).toBe(201);
    const receivedTransfer = await request(app).post(`/api/v1/ops/transfers/${transfer.body.id}/receive`).set(auth);
    expect(receivedTransfer.status).toBe(200);
    expect(receivedTransfer.body.status).toBe('received');

    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'ops-return-1')
      .send({
        locationId: floor,
        lines: [{ stockItemId, qty: 1 }],
        payments: [],
        customerPhone: '9876543210',
      });
    expect(bill.status).toBe(201);
    expect(bill.body.balancePaise).toBe(bill.body.totalPaise);

    const returned = await request(app).post('/api/v1/ops/returns').set(auth).set('Idempotency-Key', 'ops-return-a').send({
      invoiceId: bill.body.id,
      reason: 'Wrong part',
      lines: [{ stockItemId, qty: 1 }],
    });
    expect(returned.status).toBe(201);
    expect(returned.body.totalPaise).toBeGreaterThan(0);

    const again = await request(app).post('/api/v1/ops/returns').set(auth).set('Idempotency-Key', 'ops-return-b').send({
      invoiceId: bill.body.id,
      reason: 'Wrong part',
      lines: [{ stockItemId, qty: 1 }],
    });
    expect(again.status).toBe(400);
  });

  it('books a UPI collection on UPI and a supplier return against the supplier', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    await openShift(auth, seeded.branches.BPL.id);
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const stockItemId = products.body.items[0].stockItems[0].id as string;
    const floor = seeded.branches.BPL.locations.FLOOR;
    if (!floor) throw new Error('missing floor');

    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'ops-upi-collect')
      .send({ locationId: floor, lines: [{ stockItemId, qty: 1 }], payments: [], customerPhone: '9876501234' });
    expect(bill.status).toBe(201);
    const collectOnce = () => request(app)
      .post(`/api/v1/ops/invoices/${bill.body.id}/collect`)
      .set(auth)
      .set('Idempotency-Key', 'ops-upi-collect-pay')
      .send({ method: 'upi', amountPaise: bill.body.balancePaise });
    const collected = await collectOnce();
    expect(collected.status).toBe(200);
    const replayed = await collectOnce();
    expect(replayed.status).toBe(200);
    expect(replayed.body).toEqual(collected.body);
    expect(await JournalEntry.countDocuments({ sourceType: 'collection', 'lines.narration': bill.body.number })).toBe(1);
    const upi = await Account.findOne({ companyId: seeded.companyId, code: 'UPI' });
    const collection = await JournalEntry.findOne({ sourceType: 'collection', 'lines.narration': bill.body.number });
    const debit = collection?.lines.find((line) => line.debitPaise > 0);
    expect(String(debit?.accountId)).toBe(String(upi?._id));

    const supplier = await request(app).post('/api/v1/ops/suppliers').set(auth).send({ name: 'Return Vendor' });
    expect(supplier.status).toBe(201);
    const stranger = await request(app).post('/api/v1/ops/suppliers').set(auth).send({ name: 'Never Sold It' });
    const refused = await request(app).post('/api/v1/desk/supplier-returns').set(auth).send({
      supplierId: stranger.body.id,
      locationId: floor,
      stockItemId,
      qty: 1,
      reason: 'Wrong part',
    });
    expect(refused.status).toBe(400);
    const order = await request(app).post('/api/v1/desk/records').set(auth).send({
      kind: 'purchaseOrder',
      title: 'Return Vendor',
      data: { supplierId: supplier.body.id, locationId: floor, lines: [{ stockItemId, qty: 1, unitCostPaise: 15_000 }] },
    });
    expect((await request(app).post(`/api/v1/desk/orders/${order.body.id}/receive`).set(auth)).status).toBe(201);
    const before = await InventoryBalance.findOne({ stockItemId, locationId: floor });
    const cost = await ItemCost.findOne({ stockItemId, branchId: seeded.branches.BPL.id });
    const sent = await request(app).post('/api/v1/desk/supplier-returns').set(auth).send({
      supplierId: supplier.body.id,
      locationId: floor,
      stockItemId,
      qty: 1,
      reason: 'Wrong part',
    });
    expect(sent.status).toBe(201);
    const after = await InventoryBalance.findOne({ stockItemId, locationId: floor });
    expect(after?.onHand).toBe((before?.onHand ?? 0) - 1);
    const entry = await JournalEntry.findOne({ sourceType: 'supplierReturn', sourceId: sent.body.id });
    const inventory = await Account.findOne({ companyId: seeded.companyId, code: 'INVENTORY' });
    const inventoryLine = entry?.lines.find((line) => String(line.accountId) === String(inventory?._id));
    expect(inventoryLine?.creditPaise).toBe(cost?.wacPaise ?? 0);
    expect(sent.body.amountPaise).toBe(15_000);
    const again = await request(app).post('/api/v1/desk/supplier-returns').set(auth).send({
      supplierId: supplier.body.id,
      locationId: floor,
      stockItemId,
      qty: 1,
      reason: 'Wrong part',
    });
    expect(again.status).toBe(400);
    const debitPaise = entry?.lines.reduce((sum, line) => sum + line.debitPaise, 0);
    const creditPaise = entry?.lines.reduce((sum, line) => sum + line.creditPaise, 0);
    expect(debitPaise).toBe(creditPaise);
  });

  it('puts kit components back when a kit sale is cancelled', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    await openShift(auth, seeded.branches.BPL.id);
    const products = await request(app).get('/api/v1/products').query({ limit: 50 }).set(auth);
    const rows = products.body.items as Array<{ name: string; stockItems: Array<{ id: string }> }>;
    const parent = rows.find((row) => /PIR/i.test(row.name))?.stockItems[0];
    const part = rows.find((row) => /Jumper/i.test(row.name))?.stockItems[0];
    const floor = seeded.branches.BPL.locations.FLOOR;
    if (!parent || !part || !floor) throw new Error('missing seed SKUs');

    const kit = await request(app).patch(`/api/v1/ops/stock-items/${parent.id}/kit`).set(auth).send({
      components: [{ stockItemId: part.id, qty: 1 }],
    });
    expect(kit.status).toBe(200);

    const beforePart = await InventoryBalance.findOne({ stockItemId: part.id, locationId: floor });
    const beforeParent = await InventoryBalance.findOne({ stockItemId: parent.id, locationId: floor });
    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(auth)
      .set('Idempotency-Key', 'ops-kit-cancel')
      .send({ locationId: floor, lines: [{ stockItemId: parent.id, qty: 1 }], payments: [], customerPhone: '9876501235' });
    expect(bill.status).toBe(201);
    const soldPart = await InventoryBalance.findOne({ stockItemId: part.id, locationId: floor });
    const soldParent = await InventoryBalance.findOne({ stockItemId: parent.id, locationId: floor });
    expect(soldPart?.onHand).toBe((beforePart?.onHand ?? 0) - 1);
    expect(soldParent?.onHand).toBe(beforeParent?.onHand ?? 0);

    const cancelled = await request(app).post(`/api/v1/desk/invoices/${bill.body.id}/cancel`).set(auth).send({ reason: 'Customer changed mind' });
    expect(cancelled.status).toBe(200);
    const afterPart = await InventoryBalance.findOne({ stockItemId: part.id, locationId: floor });
    const afterParent = await InventoryBalance.findOne({ stockItemId: parent.id, locationId: floor });
    expect(afterPart?.onHand).toBe(beforePart?.onHand ?? 0);
    expect(afterParent?.onHand).toBe(beforeParent?.onHand ?? 0);
  });

  it('receives a two-line purchase order once', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ limit: 20 }).set(auth);
    const rows = products.body.items as Array<{ name: string; stockItems: Array<{ id: string }> }>;
    const dht = rows.find((row) => /DHT22/i.test(row.name))?.stockItems[0];
    const jumper = rows.find((row) => /Jumper/i.test(row.name))?.stockItems[0];
    const floor = seeded.branches.BPL.locations.FLOOR;
    if (!dht || !jumper || !floor) throw new Error('missing seed SKUs');
    const supplier = await request(app).post('/api/v1/ops/suppliers').set(auth).send({ name: 'Order Vendor' });
    expect(supplier.status).toBe(201);
    const beforeDht = await InventoryBalance.findOne({ stockItemId: dht.id, locationId: floor });
    const beforeJumper = await InventoryBalance.findOne({ stockItemId: jumper.id, locationId: floor });
    const order = await request(app).post('/api/v1/desk/records').set(auth).send({
      kind: 'purchaseOrder',
      title: 'Order Vendor',
      data: {
        supplierId: supplier.body.id,
        locationId: floor,
        lines: [
          { stockItemId: dht.id, qty: 2, unitCostPaise: 10000 },
          { stockItemId: jumper.id, qty: 3, unitCostPaise: 2000 },
        ],
      },
    });
    expect(order.status).toBe(201);
    const received = await request(app).post(`/api/v1/desk/orders/${order.body.id}/receive`).set(auth);
    expect(received.status).toBe(201);
    const afterDht = await InventoryBalance.findOne({ stockItemId: dht.id, locationId: floor });
    const afterJumper = await InventoryBalance.findOne({ stockItemId: jumper.id, locationId: floor });
    expect(afterDht?.onHand).toBe((beforeDht?.onHand ?? 0) + 2);
    expect(afterJumper?.onHand).toBe((beforeJumper?.onHand ?? 0) + 3);
    const twice = await request(app).post(`/api/v1/desk/orders/${order.body.id}/receive`).set(auth);
    expect(twice.status).toBe(409);
  });

  it('exchanges one item for another and collects only the difference', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    await openShift(auth, seeded.branches.BPL.id);
    const products = await request(app).get('/api/v1/products').query({ limit: 30 }).set(auth);
    const rows = products.body.items as Array<{ name: string; stockItems: Array<{ id: string; sku: string }> }>;
    const dht = rows.find((row) => /DHT22/i.test(row.name))?.stockItems[0];
    const esp = rows.flatMap((row) => row.stockItems).find((item) => item.sku === 'DSM-ESP32-38');
    const floor = seeded.branches.BPL.locations.FLOOR;
    if (!dht || !esp || !floor) throw new Error('missing seed SKUs');
    const beforeDht = await InventoryBalance.findOne({ stockItemId: dht.id, locationId: floor });
    const beforeEsp = await InventoryBalance.findOne({ stockItemId: esp.id, locationId: floor });
    const sold = await request(app).post('/api/v1/pos/bills').set(auth).set('Idempotency-Key', 'exchange-sale').send({
      locationId: floor,
      lines: [{ stockItemId: dht.id, qty: 1 }],
      payments: [{ method: 'cash', amountPaise: 24_900 }],
    });
    expect(sold.status).toBe(201);
    const quote = await request(app).post('/api/v1/pos/quote').set(auth).send({
      locationId: floor,
      lines: [{ stockItemId: esp.id, qty: 1 }],
      payments: [],
    });
    const exchanged = await request(app).post('/api/v1/ops/exchanges').set(auth).set('Idempotency-Key', 'exchange-1').send({
      invoiceId: sold.body.id,
      locationId: floor,
      reason: 'Customer wanted the 38-pin board',
      lines: [{ stockItemId: dht.id, qty: 1 }],
      newLines: [{ stockItemId: esp.id, qty: 1 }],
      method: 'cash',
    });
    expect(exchanged.status).toBe(201);
    expect(exchanged.body.collectPaise).toBe(quote.body.totalPaise - sold.body.totalPaise);
    expect(exchanged.body.refundPaise).toBe(0);
    expect(exchanged.body.creditNote.number).toBeTruthy();
    expect(exchanged.body.invoice.number).toBeTruthy();
    const afterDht = await InventoryBalance.findOne({ stockItemId: dht.id, locationId: floor });
    const afterEsp = await InventoryBalance.findOne({ stockItemId: esp.id, locationId: floor });
    expect(afterDht?.onHand).toBe(beforeDht?.onHand ?? 0);
    expect(afterEsp?.onHand).toBe((beforeEsp?.onHand ?? 0) - 1);
    const replay = await request(app).post('/api/v1/ops/exchanges').set(auth).set('Idempotency-Key', 'exchange-1').send({
      invoiceId: sold.body.id,
      locationId: floor,
      reason: 'Customer wanted the 38-pin board',
      lines: [{ stockItemId: dht.id, qty: 1 }],
      newLines: [{ stockItemId: esp.id, qty: 1 }],
      method: 'cash',
    });
    expect(replay.status).toBe(201);
    expect(replay.body.invoice.number).toBe(exchanged.body.invoice.number);
    const still = await InventoryBalance.findOne({ stockItemId: esp.id, locationId: floor });
    expect(still?.onHand).toBe(afterEsp?.onHand ?? 0);

    const again = await request(app).post('/api/v1/pos/bills').set(auth).set('Idempotency-Key', 'exchange-sale-2').send({
      locationId: floor,
      lines: [{ stockItemId: dht.id, qty: 1 }],
      payments: [{ method: 'cash', amountPaise: sold.body.totalPaise }],
    });
    const beforeFail = await InventoryBalance.findOne({ stockItemId: dht.id, locationId: floor });
    const failed = await request(app).post('/api/v1/ops/exchanges').set(auth).set('Idempotency-Key', 'exchange-fail').send({
      invoiceId: again.body.id,
      locationId: floor,
      reason: 'Not enough stock',
      lines: [{ stockItemId: dht.id, qty: 1 }],
      newLines: [{ stockItemId: esp.id, qty: 10_000 }],
      method: 'cash',
    });
    expect(failed.status).toBeGreaterThanOrEqual(400);
    const afterFail = await InventoryBalance.findOne({ stockItemId: dht.id, locationId: floor });
    expect(afterFail?.onHand).toBe(beforeFail?.onHand ?? 0);

    const unpaid = await request(app).post('/api/v1/pos/bills').set(auth).set('Idempotency-Key', 'exchange-unpaid').send({
      locationId: floor,
      lines: [{ stockItemId: dht.id, qty: 1 }],
      payments: [],
      customerPhone: '9876507777',
    });
    expect(unpaid.status).toBe(201);
    const onCredit = await request(app).post('/api/v1/ops/exchanges').set(auth).set('Idempotency-Key', 'exchange-unpaid-1').send({
      invoiceId: unpaid.body.id,
      locationId: floor,
      reason: 'Swap an unpaid item',
      lines: [{ stockItemId: dht.id, qty: 1 }],
      newLines: [{ stockItemId: esp.id, qty: 1 }],
      method: 'cash',
    });
    expect(onCredit.status).toBe(201);
    expect(onCredit.body.collectPaise).toBe(quote.body.totalPaise);
    expect(onCredit.body.refundPaise).toBe(0);
    const { Invoice } = await import('../src/modules/sales/model');
    const settled = await Invoice.findById(unpaid.body.id);
    expect(settled?.balancePaise).toBe(0);
    expect(settled?.status).toBe('paid');
    const replacement = await Invoice.findById(onCredit.body.invoice.id);
    expect(replacement?.customerPhone).toBe('9876507777');
    expect(String(replacement?.get('customerId'))).toBe(String(settled?.get('customerId')));
  });

  it('lets only one of two simultaneous returns or cancels through', async () => {
    const seeded = await seedDb();
    const auth = { Authorization: `Bearer ${await tokenFor('owner@dsm.test', 'Owner@123')}` };
    await openShift(auth, seeded.branches.BPL.id);
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const stockItemId = products.body.items[0].stockItems[0].id as string;
    const floor = seeded.branches.BPL.locations.FLOOR;
    const sell = (key: string) =>
      request(app).post('/api/v1/pos/bills').set(auth).set('Idempotency-Key', key).send({
        locationId: floor,
        lines: [{ stockItemId, qty: 1 }],
        payments: [],
        customerPhone: '9876543210',
      });
    const onHand = async () => (await InventoryBalance.findOne({ stockItemId, locationId: floor }))?.onHand ?? 0;

    const bill = await sell('race-return');
    const beforeReturn = await onHand();
    let click = 0;
    const returnOnce = () =>
      request(app).post('/api/v1/ops/returns').set(auth).set('Idempotency-Key', `double-click-${++click}`).send({ invoiceId: bill.body.id, reason: 'Double click', lines: [{ stockItemId, qty: 1 }] });
    const returns = await Promise.all([returnOnce(), returnOnce()]);
    expect(returns.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await onHand()).toBe(beforeReturn + 1);
    const { CreditNote } = await import('../src/modules/operations/model');
    expect(await CreditNote.countDocuments({ invoiceId: bill.body.id })).toBe(1);

    const second = await sell('race-cancel');
    const beforeCancel = await onHand();
    const cancelOnce = () => request(app).post(`/api/v1/desk/invoices/${second.body.id}/cancel`).set(auth).send({ reason: 'Double click' });
    const cancels = await Promise.all([cancelOnce(), cancelOnce()]);
    expect(cancels.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await onHand()).toBe(beforeCancel + 1);
    expect(await JournalEntry.countDocuments({ sourceType: 'invoice-cancel', sourceId: second.body.id })).toBe(1);
  });

  it('keeps dashboard totals, other branches, and booked amounts out of reach', async () => {
    const seeded = await seedDb();
    const owner = { Authorization: `Bearer ${await tokenFor('owner@dsm.test', 'Owner@123')}` };
    const cashier = { Authorization: `Bearer ${await tokenFor('bpl.cashier@dsm.test', 'Cashier@123')}` };
    const manager = { Authorization: `Bearer ${await tokenFor('bpl.manager@dsm.test', 'Manager@123')}` };
    expect((await request(app).get('/api/v1/reports/overview').set(cashier)).status).toBe(403);
    expect((await request(app).get('/api/v1/reports/overview').set(owner)).status).toBe(200);
    for (const path of ['/api/v1/ops/reports/sales', '/api/v1/desk/reports', '/api/v1/reports/overview', '/api/v1/ops/reports/stock']) {
      expect((await request(app).get(path).query({ branchId: 'BPL' }).set(owner)).status).toBe(400);
    }
    const sku = await request(app).get('/api/v1/ops/search').query({ q: 'DSM-UNO' }).set(owner);
    expect(sku.body.products.map((p: { name: string }) => p.name)).toContain('Arduino Uno R3');

    const ngpQuote = await request(app).post('/api/v1/desk/records').set(owner).send({ kind: 'quote', title: 'Nagpur quote', branchId: seeded.branches.NGP.id, data: {} });
    expect((await request(app).patch(`/api/v1/desk/records/${ngpQuote.body.id}`).set(manager).send({ title: 'Changed by Bhopal' })).status).toBe(403);
    const expense = await request(app).post('/api/v1/desk/records').set(owner).send({ kind: 'expense', title: 'Tea', amountPaise: 5000, branchId: seeded.branches.BPL.id });
    expect((await request(app).patch(`/api/v1/desk/records/${expense.body.id}`).set(owner).send({ amountPaise: 9000 })).status).toBe(409);
    expect((await request(app).patch(`/api/v1/desk/records/${expense.body.id}`).set(owner).send({ title: 'Tea and snacks' })).status).toBe(200);
  });

  it('refunds later collections and wallet money when an invoice is cancelled', async () => {
    const seeded = await seedDb();
    const owner = { Authorization: `Bearer ${await tokenFor('owner@dsm.test', 'Owner@123')}` };
    await openShift(owner, seeded.branches.BPL.id);
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(owner);
    const stockItemId = products.body.items[0].stockItems[0].id as string;
    const floor = seeded.branches.BPL.locations.FLOOR;
    const bill = await request(app)
      .post('/api/v1/pos/bills')
      .set(owner)
      .set('Idempotency-Key', 'cancel-collected-1')
      .send({ locationId: floor, lines: [{ stockItemId, qty: 1 }], payments: [], customerPhone: '9876505555' });
    expect(bill.status).toBe(201);
    const { Customer } = await import('../src/modules/customers/model');
    const customer = await Customer.findOne({ phone: '9876505555' });
    const topup = await request(app).post('/api/v1/desk/records').set(owner).send({
      kind: 'wallet', title: 'Advance', amountPaise: 5000, refId: String(customer?._id), branchId: seeded.branches.BPL.id, data: { method: 'cash', reason: 'Advance paid' },
    });
    expect(topup.status).toBe(201);
    const collect = (method: string, amountPaise: number) =>
      request(app).post(`/api/v1/ops/invoices/${bill.body.id}/collect`).set(owner).set('Idempotency-Key', `cancel-collect-${method}`).send({ method, amountPaise });
    expect((await collect('cash', 3000)).status).toBe(200);
    expect((await collect('wallet', 5000)).status).toBe(200);
    expect((await Customer.findById(customer?._id))?.walletPaise).toBe(0);

    const cancelled = await request(app).post(`/api/v1/desk/invoices/${bill.body.id}/cancel`).set(owner).send({ reason: 'Customer changed mind' });
    expect(cancelled.status).toBe(200);
    expect((await Customer.findById(customer?._id))?.walletPaise).toBe(5000);

    const receivable = await Account.findOne({ companyId: seeded.companyId, code: 'RECEIVABLE' });
    const journals = await JournalEntry.find({ companyId: seeded.companyId });
    let receivableNet = 0;
    let debit = 0;
    let credit = 0;
    for (const entry of journals) {
      for (const line of entry.lines) {
        debit += line.debitPaise;
        credit += line.creditPaise;
        if (String(line.accountId) === String(receivable?._id)) receivableNet += line.debitPaise - line.creditPaise;
      }
    }
    expect(receivableNet).toBe(0);
    expect(debit).toBe(credit);
  });
});
