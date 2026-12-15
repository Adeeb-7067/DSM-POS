import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { seedDb, tokenFor } from './helpers';

// Requirement test 5: a Bhopal cashier is refused Indore and Nagpur data, including direct ids.
describe('branch scope', () => {
  it('gives the Bhopal cashier 403 on Indore and Nagpur, and only lists Bhopal', async () => {
    const seeded = await seedDb();
    const cashier = await tokenFor('bpl.cashier@dsm.test', 'Cashier@123');
    const owner = await tokenFor('owner@dsm.test', 'Owner@123');
    const cashierAuth = { Authorization: `Bearer ${cashier}` };
    const ownerAuth = { Authorization: `Bearer ${owner}` };

    const indBranch = await request(app).get(`/api/v1/branches/${seeded.branches.IND.id}`).set(cashierAuth);
    expect(indBranch.status).toBe(403);
    expect(indBranch.body.code).toBe('FORBIDDEN_SCOPE');

    const ngpBranch = await request(app).get(`/api/v1/branches/${seeded.branches.NGP.id}`).set(cashierAuth);
    expect(ngpBranch.status).toBe(403);
    expect(ngpBranch.body.code).toBe('FORBIDDEN_SCOPE');

    const ngpLocation = await request(app)
      .get(`/api/v1/locations/${seeded.branches.NGP.locations.FLOOR}`)
      .set(cashierAuth);
    expect(ngpLocation.status).toBe(403);
    expect(ngpLocation.body.code).toBe('FORBIDDEN_SCOPE');

    const ngpQuery = await request(app)
      .get('/api/v1/locations')
      .query({ branchId: seeded.branches.NGP.id })
      .set(cashierAuth);
    expect(ngpQuery.status).toBe(403);
    expect(ngpQuery.body.code).toBe('FORBIDDEN_SCOPE');

    const own = await request(app).get(`/api/v1/branches/${seeded.branches.BPL.id}`).set(cashierAuth);
    expect(own.status).toBe(200);
    expect(own.body.code).toBe('BPL');

    const list = await request(app).get('/api/v1/branches').set(cashierAuth);
    expect(list.status).toBe(200);
    expect(list.body.items.map((branch: { code: string }) => branch.code)).toEqual(['BPL']);

    const ownerNgp = await request(app).get(`/api/v1/branches/${seeded.branches.NGP.id}`).set(ownerAuth);
    expect(ownerNgp.status).toBe(200);
    expect(ownerNgp.body.code).toBe('NGP');

    const create = await request(app).post('/api/v1/branches').set(cashierAuth).send({ code: 'XXX' });
    expect(create.status).toBe(403);
    expect(create.body.code).toBe('FORBIDDEN');

    const anon = await request(app).get(`/api/v1/branches/${seeded.branches.BPL.id}`);
    expect(anon.status).toBe(401);

    const foreignInvoices = await request(app)
      .get('/api/v1/pos/invoices')
      .query({ branchId: seeded.branches.IND.id })
      .set(cashierAuth);
    expect(foreignInvoices.status).toBe(403);
    expect(foreignInvoices.body.code).toBe('FORBIDDEN_SCOPE');

    const expense = await request(app)
      .post('/api/v1/desk/records')
      .set(cashierAuth)
      .send({ kind: 'expense', title: 'Tea', amountPaise: 5000 });
    expect(expense.status).toBe(403);
    expect(expense.body.code).toBe('FORBIDDEN');
  });

  it('hides company-wide users from a branch manager', async () => {
    await seedDb();
    const token = await tokenFor('bpl.manager@dsm.test', 'Manager@123');
    const list = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    const emails = list.body.items.map((user: { email: string }) => user.email);
    expect(emails).toContain('bpl.cashier@dsm.test');
    expect(emails).not.toContain('owner@dsm.test');
    expect(emails).not.toContain('accounts@dsm.test');
  });
});
