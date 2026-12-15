import { createHash, createHmac, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config';

export interface AccessPayload {
  sub: string;
  sid: string;
  tv: number;
  companyId: string;
}

let dummyHash: Promise<string> | null = null;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, config.bcryptRounds);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

/** Compare against a real hash when the user does not exist, so missing accounts are not faster to probe. */
export async function verifyPasswordOrDummy(password: string, passwordHash: string | null): Promise<boolean> {
  if (passwordHash) return verifyPassword(password, passwordHash);
  dummyHash ??= hashPassword('not-a-real-password');
  await bcrypt.compare(password, await dummyHash);
  return false;
}

export function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, config.bcryptRounds);
}

/** Lookup key so PIN login is one query. The PIN itself stays behind bcrypt. */
export function pinDigest(pin: string): string {
  return createHmac('sha256', config.pinPepper).update(pin).digest('hex');
}

export function newRefreshToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(raw).digest('hex');
  return { raw, hash };
}

export function hashRefreshToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function signAccessToken(payload: AccessPayload): string {
  return jwt.sign(payload, config.jwtAccessSecret, { expiresIn: '15m' });
}

export function verifyAccessToken(token: string): AccessPayload {
  const decoded = jwt.verify(token, config.jwtAccessSecret);
  if (typeof decoded !== 'object' || decoded === null) throw new Error('bad token');
  const sub = typeof decoded.sub === 'string' ? decoded.sub : '';
  const sid = typeof decoded.sid === 'string' ? decoded.sid : '';
  const companyId = typeof decoded.companyId === 'string' ? decoded.companyId : '';
  const tv = typeof decoded.tv === 'number' ? decoded.tv : -1;
  if (!sub || !sid || !companyId || tv < 0) throw new Error('bad token');
  return { sub, sid, tv, companyId };
}

export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const REFRESH_TOKEN_MS = 30 * 24 * 60 * 60 * 1000;
