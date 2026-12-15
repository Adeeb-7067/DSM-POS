import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { Account, JournalEntry } from '../src/modules/accounting/model';
import { InventoryBalance, ItemCost } from '../src/modules/inventory/model';
import { seedDb, tokenFor } from './helpers';

describe('shop operations', () => {
  it('receives stock, moves it to another branch, and returns a sold unit', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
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
    const receipt = await request(app).post('/api/v1/ops/receipts').set(auth).send({
      locationId: floor,
      supplierId: supplier.body.id,
      lines: [{ stockItemId, qty: 4, unitCostPaise: 10000 }],
    });
    expect(receipt.status).toBe(201);

    const afterReceipt = await request(app).get('/api/v1/inventory/balances').query({ branchId: seeded.branches.BPL.id }).set(auth);
    const received = (afterReceipt.body.items as Array<{ stockItemId: string; locationId: string; onHand: number }>).find(
      (row) => row.stockItemId === stockItemId && row.locationId === floor,
    );
    expect(received?.onHand).toBe(start + 4);

    const transfer = await request(app).post('/api/v1/ops/transfers').set(auth).send({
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

    const returned = await request(app).post('/api/v1/ops/returns').set(auth).send({
      invoiceId: bill.body.id,
      reason: 'Wrong part',
      lines: [{ stockItemId, qty: 1 }],
    });
    expect(returned.status).toBe(201);
    expect(returned.body.totalPaise).toBeGreaterThan(0);

    const again = await request(app).post('/api/v1/ops/returns').set(auth).send({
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
    const collected = await request(app)
      .post(`/api/v1/ops/invoices/${bill.body.id}/collect`)
      .set(auth)
      .send({ method: 'upi', amountPaise: bill.body.balancePaise });
    expect(collected.status).toBe(200);
    const upi = await Account.findOne({ companyId: seeded.companyId, code: 'UPI' });
    const collection = await JournalEntry.findOne({ sourceType: 'collection', 'lines.narration': bill.body.number });
    const debit = collection?.lines.find((line) => line.debitPaise > 0);
    expect(String(debit?.accountId)).toBe(String(upi?._id));

    const before = await InventoryBalance.findOne({ stockItemId, locationId: floor });
    const cost = await ItemCost.findOne({ stockItemId, branchId: seeded.branches.BPL.id });
    const supplier = await request(app).post('/api/v1/ops/suppliers').set(auth).send({ name: 'Return Vendor' });
    expect(supplier.status).toBe(201);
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
    const debitPaise = entry?.lines.reduce((sum, line) => sum + line.debitPaise, 0);
    const creditPaise = entry?.lines.reduce((sum, line) => sum + line.creditPaise, 0);
    expect(debitPaise).toBe(creditPaise);
  });

  it('puts kit components back when a kit sale is cancelled', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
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
});
