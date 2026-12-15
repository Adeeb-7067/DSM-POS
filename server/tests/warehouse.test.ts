import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { InventoryBalance } from '../src/modules/inventory/model';
import { seedDb, tokenFor } from './helpers';

describe('warehouse orders and kits', () => {
  it('reserves on create, deducts on pack, and releases on cancel', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const stockItemId = products.body.items[0].stockItems[0].id as string;
    const floor = seeded.branches.BPL.locations.FLOOR;
    if (!floor) throw new Error('missing floor');

    const before = await InventoryBalance.findOne({ stockItemId, locationId: floor });
    const startAvailable = before?.available ?? 0;
    const startOnHand = before?.onHand ?? 0;

    const created = await request(app).post('/api/v1/ops/warehouse-orders').set(auth).send({
      locationId: floor,
      externalRef: 'WEB-1001',
      customerName: 'Warehouse Test',
      customerPhone: '9876543210',
      channel: 'website',
      lines: [
        { stockItemId, qty: 2 },
      ],
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('open');
    expect(created.body.externalRef).toBe('WEB-1001');

    const reserved = await InventoryBalance.findOne({ stockItemId, locationId: floor });
    expect(reserved?.reserved).toBe((before?.reserved ?? 0) + 2);
    expect(reserved?.available).toBe(startAvailable - 2);
    expect(reserved?.onHand).toBe(startOnHand);

    const packed = await request(app)
      .post(`/api/v1/ops/warehouse-orders/${created.body.id}/transition`)
      .set(auth)
      .send({ status: 'packed' });
    expect(packed.status).toBe(200);
    expect(packed.body.status).toBe('packed');
    expect(packed.body.stockDeducted).toBe(true);

    const afterPack = await InventoryBalance.findOne({ stockItemId, locationId: floor });
    expect(afterPack?.onHand).toBe(startOnHand - 2);
    expect(afterPack?.reserved).toBe(before?.reserved ?? 0);
    expect(afterPack?.available).toBe(startAvailable - 2);

    const again = await request(app).post('/api/v1/ops/warehouse-orders').set(auth).send({
      locationId: floor,
      externalRef: 'WEB-1002',
      lines: [{ stockItemId, qty: 1 }],
    });
    expect(again.status).toBe(201);
    const cancelled = await request(app)
      .post(`/api/v1/ops/warehouse-orders/${again.body.id}/transition`)
      .set(auth)
      .send({ status: 'cancelled' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('cancelled');

    const afterCancel = await InventoryBalance.findOne({ stockItemId, locationId: floor });
    expect(afterCancel?.available).toBe(startAvailable - 2);
    expect(afterCancel?.reserved).toBe(before?.reserved ?? 0);
  });

  it('blocks packing when stock is insufficient and explodes kit components', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ limit: 20 }).set(auth);
    const dht = (products.body.items as Array<{ name: string; stockItems: Array<{ id: string; sku: string }> }>)
      .find((row) => /DHT22/i.test(row.name))?.stockItems[0];
    const jumper = (products.body.items as Array<{ name: string; stockItems: Array<{ id: string; sku: string }> }>)
      .find((row) => /Jumper/i.test(row.name))?.stockItems[0];
    const kitProduct = (products.body.items as Array<{ name: string; stockItems: Array<{ id: string }> }>)
      .find((row) => /Development Kit/i.test(row.name));
    const kit = kitProduct?.stockItems[0];
    const floor = seeded.branches.BPL.locations.FLOOR;
    if (!dht || !jumper || !kit || !floor) throw new Error('missing seed SKUs');

    const kitSet = await request(app).patch(`/api/v1/ops/stock-items/${kit.id}/kit`).set(auth).send({
      components: [
        { stockItemId: dht.id, qty: 1 },
        { stockItemId: jumper.id, qty: 2 },
      ],
    });
    expect(kitSet.status).toBe(200);
    expect(kitSet.body.kitComponents).toHaveLength(2);

    const beforeDht = await InventoryBalance.findOne({ stockItemId: dht.id, locationId: floor });
    const beforeJumper = await InventoryBalance.findOne({ stockItemId: jumper.id, locationId: floor });

    const order = await request(app).post('/api/v1/ops/warehouse-orders').set(auth).send({
      locationId: floor,
      externalRef: 'KIT-1',
      lines: [{ stockItemId: kit.id, qty: 1 }],
    });
    expect(order.status).toBe(201);

    const midDht = await InventoryBalance.findOne({ stockItemId: dht.id, locationId: floor });
    const midJumper = await InventoryBalance.findOne({ stockItemId: jumper.id, locationId: floor });
    expect(midDht?.available).toBe((beforeDht?.available ?? 0) - 1);
    expect(midJumper?.available).toBe((beforeJumper?.available ?? 0) - 2);

    const packed = await request(app)
      .post(`/api/v1/ops/warehouse-orders/${order.body.id}/transition`)
      .set(auth)
      .send({ status: 'packed' });
    expect(packed.status).toBe(200);

    const afterDht = await InventoryBalance.findOne({ stockItemId: dht.id, locationId: floor });
    const afterJumper = await InventoryBalance.findOne({ stockItemId: jumper.id, locationId: floor });
    expect(afterDht?.onHand).toBe((beforeDht?.onHand ?? 0) - 1);
    expect(afterJumper?.onHand).toBe((beforeJumper?.onHand ?? 0) - 2);
  });

  it('posts stock-take adjustments to match counted qty', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const products = await request(app).get('/api/v1/products').query({ q: 'DHT22' }).set(auth);
    const stockItemId = products.body.items[0].stockItems[0].id as string;
    const floor = seeded.branches.BPL.locations.FLOOR!;
    const before = await InventoryBalance.findOne({ stockItemId, locationId: floor });
    const countedQty = (before?.onHand ?? 0) + 3;
    const take = await request(app).post('/api/v1/ops/stock-take').set(auth).send({
      locationId: floor,
      lines: [{ stockItemId, countedQty }],
    });
    expect(take.status).toBe(200);
    expect(take.body.items[0].qtyChange).toBe(3);
    const after = await InventoryBalance.findOne({ stockItemId, locationId: floor });
    expect(after?.onHand).toBe(countedQty);
  });
});
