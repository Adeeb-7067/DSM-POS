import type { Request } from 'express';
import { AppError } from '../core/errors';

const hits = new Map<string, number[]>();
const pinFailures = new Map<string, number[]>();

const PIN_WINDOW_MS = 15 * 60_000;
const PIN_MAX_FAILURES = 5;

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

function recentPinFailures(key: string): number[] {
  const now = Date.now();
  return (pinFailures.get(key) ?? []).filter((at) => now - at < PIN_WINDOW_MS);
}

// shortcut: same single-process limit as sign-in.
export function assertPinApprovalAllowed(key: string): void {
  if (recentPinFailures(key).length >= PIN_MAX_FAILURES) {
    throw new AppError('RATE_LIMIT', 'Too many wrong manager PINs. Wait 15 minutes, or ask the manager to sign in.', 429);
  }
}

export function recordPinApproval(key: string, ok: boolean): void {
  if (ok) {
    pinFailures.delete(key);
    return;
  }
  pinFailures.set(key, [...recentPinFailures(key), Date.now()]);
}

export function resetLoginRateLimits(): void {
  hits.clear();
  pinFailures.clear();
}
