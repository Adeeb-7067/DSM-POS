import type { Request } from 'express';
import { AppError } from '../core/errors';

const hits = new Map<string, number[]>();

// shortcut: in-memory login rate limit resets on restart and is not shared across processes, move to Redis when more than one server runs.
export function assertLoginRate(req: Request, identity: string): void {
  const ip = req.ip ?? 'unknown';
  const key = `${ip}:${identity.trim().toLowerCase()}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((at) => now - at < 60_000);
  if (recent.length >= 5) {
    throw new AppError('RATE_LIMIT', 'Too many sign-in attempts. Wait a minute and try again.', 429);
  }
  recent.push(now);
  hits.set(key, recent);
}

export function resetLoginRateLimits(): void {
  hits.clear();
}
