import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { buildGstin } from '../src/core/gstin';
import { seedDb, tokenFor } from './helpers';

describe('branches', () => {
  it('opens a branch with Store Floor, Warehouse and Damaged', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const res = await request(app)
      .get('/api/v1/locations')
      .query({ branchId: seeded.branches.BPL.id })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const names = res.body.items.map((item: { name: string }) => item.name).sort();
    expect(names).toEqual(['Damaged', 'Store Floor', 'Warehouse']);
    const floor = res.body.items.find((item: { name: string }) => item.name === 'Store Floor');
    expect(floor.sellable).toBe(true);
    expect(seeded.branches.IND.id).not.toBe(seeded.branches.NGP.id);
  });

  it('rejects a GSTIN from a different state than the branch', async () => {
    await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const res = await request(app)
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${token}`)
      .send({
        code: 'PUN',
        name: 'Wrong state',
        addressLine1: '1 Road',
        city: 'Bhopal',
        state: 'Madhya Pradesh',
        pincode: '462001',
        gstin: buildGstin('27', 'AADSM1234E'),
      });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION');
    expect(res.body.message).toMatch(/must match/i);
  });

  it('lets the owner edit and delete an unused branch', async () => {
    await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const created = await request(app)
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${token}`)
      .send({
        code: 'TST',
        name: 'DSM Test',
        addressLine1: '9 Test Road',
        city: 'Bhopal',
        state: 'Madhya Pradesh',
        pincode: '462001',
        gstin: buildGstin('23', 'AADSM1234E'),
      });
    expect(created.status).toBe(201);
    const edited = await request(app)
      .patch(`/api/v1/branches/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'DSM Test Shop' });
    expect(edited.status).toBe(200);
    expect(edited.body.name).toBe('DSM Test Shop');
    const removed = await request(app).delete(`/api/v1/branches/${created.body.id}`).set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(200);
    expect(removed.body.deleted).toBe(true);
    const list = await request(app).get('/api/v1/branches').query({ limit: 100 }).set('Authorization', `Bearer ${token}`);
    expect(list.body.items.some((item: { id: string }) => item.id === created.body.id)).toBe(false);
  });
});
