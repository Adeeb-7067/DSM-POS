import request from 'supertest';
import { app } from '../src/app';
import { seed, type SeedResult } from '../src/seed/run';

export async function seedDb(): Promise<SeedResult> {
  return seed();
}

export async function login(emailOrPhone: string, password: string) {
  return request(app).post('/api/v1/auth/login').send({ emailOrPhone, password });
}

export function cookiePair(setCookie: string | string[] | undefined): string {
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (!first) throw new Error('The response did not set a cookie.');
  return first.split(';')[0] ?? '';
}

export async function tokenFor(email: string, password: string): Promise<string> {
  const res = await login(email, password);
  if (res.status !== 200) {
    throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.accessToken as string;
}

export async function openShift(auth: { Authorization: string }, branchId?: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/desk/records')
    .set(auth)
    .send({ kind: 'shift', title: 'Test register', amountPaise: 50_000, branchId });
  if (res.status !== 201 && res.status !== 409) {
    throw new Error(`Open shift failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return (res.body.id as string) ?? '';
}
