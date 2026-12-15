import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { cookiePair, login, seedDb, tokenFor } from './helpers';

describe('login', () => {
  it('signs in with email and sets a refresh cookie', async () => {
    await seedDb();
    const res = await login('owner@dsm.test', 'Owner@123');
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.email).toBe('owner@dsm.test');
    expect(res.body.user.permissions).toContain('organization.branch.manage');
    expect(cookiePair(res.headers['set-cookie'])).toContain('dsm_refresh=');
  });

  it('signs in with the phone number', async () => {
    await seedDb();
    const res = await login('9000000003', 'Cashier@123');
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('bpl.cashier@dsm.test');
    expect(res.body.user.limits.maxDiscountPercent).toBe(5);
  });

  it('does not say whether the email exists', async () => {
    await seedDb();
    const res = await login('nobody@dsm.test', 'Wrong@123');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('locks the account for 15 minutes after 5 failed passwords', async () => {
    await seedDb();
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await login('bpl.cashier@dsm.test', 'wrong-password');
      expect(res.status).toBe(401);
    }
    const locked = await login('bpl.cashier@dsm.test', 'wrong-password');
    expect(locked.status).toBe(423);
    expect(locked.body.code).toBe('LOCKED');
    const again = await login('owner@dsm.test', 'Owner@123');
    expect(again.status).toBe(200);
  });

  it('refuses a correct password while the lock is active', async () => {
    await seedDb();
    const { User } = await import('../src/modules/users/model');
    await User.updateOne(
      { email: 'bpl.cashier@dsm.test' },
      { $set: { status: 'locked', lockedUntil: new Date(Date.now() + 10 * 60 * 1000) } },
    );
    const res = await login('bpl.cashier@dsm.test', 'Cashier@123');
    expect(res.status).toBe(423);
    expect(res.body.message).toMatch(/locked/i);
  });

  it('signs a cashier in with the register PIN and rejects that PIN on another branch', async () => {
    const seeded = await seedDb();
    const ok = await request(app).post('/api/v1/auth/pin').send({ deviceId: 'bpl-counter-1', pin: '1234' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe('bpl.cashier@dsm.test');

    const wrongRegister = await request(app)
      .post('/api/v1/auth/pin')
      .send({ deviceId: seeded.registers.NGP.deviceId, pin: '1234' });
    expect(wrongRegister.status).toBe(403);
    expect(wrongRegister.body.code).toBe('FORBIDDEN_SCOPE');

    const wrongPin = await request(app).post('/api/v1/auth/pin').send({ deviceId: 'bpl-counter-1', pin: '9999' });
    expect(wrongPin.status).toBe(401);
  });

  it('rotates the refresh token and rejects the old one', async () => {
    await seedDb();
    const first = await login('owner@dsm.test', 'Owner@123');
    const oldCookie = cookiePair(first.headers['set-cookie']);
    const refreshed = await request(app).post('/api/v1/auth/refresh').set('Cookie', oldCookie);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).toBeTruthy();
    const reuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', oldCookie);
    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe('SESSION_REUSED');
    const newest = cookiePair(refreshed.headers['set-cookie']);
    const afterReuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', newest);
    expect(afterReuse.status).toBe(401);
  });

  it('ends other sessions when the password changes', async () => {
    await seedDb();
    const first = await login('owner@dsm.test', 'Owner@123');
    const second = await login('owner@dsm.test', 'Owner@123');
    const changed = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${first.body.accessToken}`)
      .send({ currentPassword: 'Owner@123', newPassword: 'Owner@456' });
    expect(changed.status).toBe(200);
    const oldAccess = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${first.body.accessToken}`);
    expect(oldAccess.status).toBe(401);
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${changed.body.accessToken}`);
    expect(me.status).toBe(200);
    const other = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookiePair(second.headers['set-cookie']));
    expect(other.status).toBe(401);
    expect(other.body.code).toBe('SESSION_ENDED');
  });
});

describe('user edits', () => {
  it('rejects a stale version and names who changed it', async () => {
    const seeded = await seedDb();
    const token = await tokenFor('owner@dsm.test', 'Owner@123');
    const auth = { Authorization: `Bearer ${token}` };
    const roles = await request(app).get('/api/v1/roles').set(auth);
    const cashier = roles.body.items.find((role: { name: string }) => role.name === 'Cashier');
    const created = await request(app)
      .post('/api/v1/users')
      .set(auth)
      .send({
        name: 'Floor Staff',
        email: 'floor@dsm.test',
        phone: '9000000099',
        password: 'Floor@123',
        roleIds: [cashier.id],
        scope: { type: 'branches', branchIds: [seeded.branches.BPL.id] },
      });
    expect(created.status).toBe(201);
    const first = await request(app)
      .patch(`/api/v1/users/${created.body.id}`)
      .set(auth)
      .send({ version: created.body.version, name: 'Floor Staff Updated' });
    expect(first.status).toBe(200);
    const stale = await request(app)
      .patch(`/api/v1/users/${created.body.id}`)
      .set(auth)
      .send({ version: created.body.version, name: 'Too Late' });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('CONFLICT_VERSION');
    expect(stale.body.message).toContain('DSM Owner');
  });
});
