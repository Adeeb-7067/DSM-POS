import mongoose from 'mongoose';
import { AppError } from '../../core/errors';
import { writeAudit } from '../../core/audit';
import {
  ACCESS_TOKEN_SECONDS,
  REFRESH_TOKEN_MS,
  hashPassword,
  hashPin,
  hashRefreshToken,
  newRefreshToken,
  pinDigest,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
  verifyPasswordOrDummy,
} from '../../core/auth';
import { assertBranch, assertLocation } from '../../core/scope';
import { formatIst } from '../../core/time';
import { withTxn } from '../../core/txn';
import type { Actor } from '../../core/types';
import { primaryCompanyId } from '../organization/service';
import { loadActiveRegister } from '../pos/service';
import { toActor } from './actor';
import { Session, User, type UserDoc } from './model';
import { presentUser, type PublicUser } from './present';
import { revokeOtherSessions } from './sessions';

interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: PublicUser;
}

function lockMessage(until: Date): string {
  return `This account is locked after 5 failed sign-in attempts. Try again after ${formatIst(until)}.`;
}

function isLockActive(user: UserDoc): boolean {
  return user.status === 'locked' && Boolean(user.lockedUntil && user.lockedUntil > new Date());
}

async function issueSession(user: UserDoc, meta: RequestMeta, action: 'login' | 'pin_login'): Promise<AuthResult> {
  const refresh = newRefreshToken();
  const familyId = new mongoose.Types.ObjectId();
  const created = await withTxn(async (session) => {
    await User.updateOne(
      { _id: user._id },
      { $set: { failedLogins: 0, lockedUntil: null, status: 'active' } },
      { session },
    );
    const [doc] = await Session.create(
      [
        {
          companyId: user.companyId,
          userId: user._id,
          familyId,
          tokenHash: refresh.hash,
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_MS),
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
      ],
      { session },
    );
    if (!doc) throw new AppError('INTERNAL', 'Could not start the session. Try again.', 500);
    await writeAudit(
      {
        companyId: String(user.companyId),
        userId: String(user._id),
        actorName: user.name,
        ip: meta.ip,
        action,
        entity: 'user',
        entityId: String(user._id),
      },
      session,
    );
    return doc;
  });
  const fresh = await User.findById(user._id);
  if (!fresh) throw new AppError('UNAUTHENTICATED', 'Sign in again.', 401);
  const accessToken = signAccessToken({
    sub: String(fresh._id),
    sid: String(created._id),
    tv: fresh.tokenVersion,
    companyId: String(fresh.companyId),
  });
  return {
    accessToken,
    refreshToken: refresh.raw,
    expiresIn: ACCESS_TOKEN_SECONDS,
    user: await presentUser(fresh),
  };
}

async function recordPasswordFailure(user: UserDoc, meta: RequestMeta): Promise<never> {
  let lockedUntil: Date | null = null;
  await withTxn(async (session) => {
    const updated = await User.findOneAndUpdate(
      { _id: user._id },
      { $inc: { failedLogins: 1 } },
      { new: true, session },
    );
    if (updated && updated.failedLogins >= 5) {
      lockedUntil = new Date(Date.now() + 15 * 60 * 1000);
      await User.updateOne(
        { _id: user._id },
        { $set: { status: 'locked', lockedUntil, failedLogins: 0 } },
        { session },
      );
    }
    await writeAudit(
      {
        companyId: String(user.companyId),
        userId: String(user._id),
        actorName: user.name,
        ip: meta.ip,
        action: 'login_failed',
        entity: 'user',
        entityId: String(user._id),
        after: { locked: Boolean(lockedUntil) },
      },
      session,
    );
  });
  if (lockedUntil) throw new AppError('LOCKED', lockMessage(lockedUntil), 423);
  throw new AppError('INVALID_CREDENTIALS', 'Email or password is not correct. Try again, or ask a manager to reset it.', 401);
}

export async function login(
  input: { emailOrPhone: string; password: string },
  meta: RequestMeta,
): Promise<AuthResult> {
  const raw = input.emailOrPhone.trim();
  const email = raw.toLowerCase();
  const digits = raw.replace(/\D/g, '');
  const user = await User.findOne({
    $or: digits.length === 10 ? [{ email }, { phone: digits }] : [{ email }],
  }).select('+passwordHash');

  if (user?.status === 'suspended') {
    throw new AppError('SUSPENDED', 'This account is suspended. Ask an administrator.', 403);
  }
  if (user && isLockActive(user) && user.lockedUntil) {
    throw new AppError('LOCKED', lockMessage(user.lockedUntil), 423);
  }

  const ok = await verifyPasswordOrDummy(input.password, user?.passwordHash ?? null);
  if (!user || !ok) {
    if (user) return recordPasswordFailure(user, meta);
    const companyId = await primaryCompanyId();
    if (companyId) {
      await writeAudit({
        companyId,
        ip: meta.ip,
        action: 'login_failed',
        entity: 'user',
        after: { email },
      });
    }
    throw new AppError('INVALID_CREDENTIALS', 'Email or password is not correct. Try again, or ask a manager to reset it.', 401);
  }

  return issueSession(user, meta, 'login');
}

/** Confirm a PIN for an approval. Does not open a session. */
export async function actorForPin(pin: string, companyId: string): Promise<Actor> {
  const user = await User.findOne({ pinDigest: pinDigest(pin), companyId }).select('+pinHash');
  if (!user?.pinHash || String(user.companyId) !== companyId) {
    throw new AppError('INVALID_CREDENTIALS', 'That PIN is not recognised.', 403);
  }
  const pinOk = await verifyPassword(pin, user.pinHash);
  if (!pinOk) throw new AppError('INVALID_CREDENTIALS', 'That PIN is not recognised.', 403);
  if (user.status === 'suspended') throw new AppError('SUSPENDED', 'This account is suspended. Ask an administrator.', 403);
  return toActor(user, null);
}

export async function loginWithPin(
  input: { pin: string; deviceId?: string; registerId?: string },
  meta: RequestMeta,
): Promise<AuthResult> {
  const register = await loadActiveRegister({ deviceId: input.deviceId, registerId: input.registerId });
  const user = await User.findOne({ pinDigest: pinDigest(input.pin) }).select('+pinHash');
  if (!user || String(user.companyId) !== register.companyId || !user.pinHash) {
    throw new AppError('INVALID_CREDENTIALS', 'That PIN is not recognised on this register.', 401);
  }
  const pinOk = await verifyPassword(input.pin, user.pinHash);
  if (!pinOk) {
    throw new AppError('INVALID_CREDENTIALS', 'That PIN is not recognised on this register.', 401);
  }
  if (user.status === 'suspended') {
    throw new AppError('SUSPENDED', 'This account is suspended. Ask an administrator.', 403);
  }
  if (isLockActive(user) && user.lockedUntil) {
    throw new AppError('LOCKED', lockMessage(user.lockedUntil), 423);
  }

  const actor = await toActor(user, null);
  try {
    assertBranch(actor, register.branchId);
    assertLocation(actor, register.locationId, register.branchId);
  } catch (err) {
    await writeAudit({
      companyId: String(user.companyId),
      userId: String(user._id),
      actorName: user.name,
      branchId: register.branchId,
      ip: meta.ip,
      action: 'pin_login_failed',
      entity: 'register',
      entityId: register.id,
      reason: 'PIN is not valid on this register.',
    });
    if (err instanceof AppError) {
      throw new AppError('FORBIDDEN_SCOPE', 'This PIN is not valid on this register.', 403);
    }
    throw err;
  }

  return issueSession(user, meta, 'pin_login');
}

export async function refresh(rawToken: string | undefined, meta: RequestMeta): Promise<AuthResult> {
  if (!rawToken) throw new AppError('UNAUTHENTICATED', 'Sign in again.', 401);
  const existing = await Session.findOne({ tokenHash: hashRefreshToken(rawToken) });
  if (!existing || existing.expiresAt.getTime() <= Date.now()) {
    throw new AppError('UNAUTHENTICATED', 'Your sign-in expired. Sign in again.', 401);
  }
  if (existing.revokedAt) {
    if (existing.revokedReason === 'rotated') {
      await Session.updateMany(
        { familyId: existing.familyId, revokedAt: null },
        { $set: { revokedAt: new Date(), revokedReason: 'revoked' } },
      );
      throw new AppError('SESSION_REUSED', 'This sign-in was used twice, so that session was signed out. Sign in again.', 401);
    }
    throw new AppError('SESSION_ENDED', 'Your session ended. Sign in again.', 401);
  }

  const user = await User.findById(existing.userId);
  if (!user || user.status === 'suspended') {
    throw new AppError('UNAUTHENTICATED', 'Sign in again.', 401);
  }
  if (isLockActive(user) && user.lockedUntil) {
    throw new AppError('LOCKED', lockMessage(user.lockedUntil), 423);
  }

  const next = newRefreshToken();
  const created = await withTxn(async (session) => {
    const [doc] = await Session.create(
      [
        {
          companyId: existing.companyId,
          userId: existing.userId,
          familyId: existing.familyId,
          tokenHash: next.hash,
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_MS),
          ip: meta.ip,
          userAgent: meta.userAgent,
        },
      ],
      { session },
    );
    if (!doc) throw new AppError('INTERNAL', 'Could not refresh the session. Sign in again.', 500);
    const updated = await Session.updateOne(
      { _id: existing._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'rotated', replacedById: doc._id } },
      { session },
    );
    if (updated.modifiedCount !== 1) {
      throw new AppError('SESSION_REUSED', 'This sign-in was used twice, so that session was signed out. Sign in again.', 401);
    }
    return doc;
  });

  return {
    accessToken: signAccessToken({
      sub: String(user._id),
      sid: String(created._id),
      tv: user.tokenVersion,
      companyId: String(user.companyId),
    }),
    refreshToken: next.raw,
    expiresIn: ACCESS_TOKEN_SECONDS,
    user: await presentUser(user),
  };
}

export async function logout(rawToken: string | undefined, meta: RequestMeta): Promise<void> {
  if (!rawToken) return;
  const existing = await Session.findOne({ tokenHash: hashRefreshToken(rawToken), revokedAt: null });
  if (!existing) return;
  const user = await User.findById(existing.userId);
  await withTxn(async (session) => {
    await Session.updateOne(
      { _id: existing._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
      { session },
    );
    if (user) {
      await writeAudit(
        {
          companyId: String(user.companyId),
          userId: String(user._id),
          actorName: user.name,
          ip: meta.ip,
          action: 'logout',
          entity: 'user',
          entityId: String(user._id),
        },
        session,
      );
    }
  });
}

export async function authenticateAccessToken(token: string): Promise<Actor> {
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw new AppError('UNAUTHENTICATED', 'Your sign-in expired. Sign in again.', 401);
  }
  const user = await User.findById(payload.sub);
  if (!user || String(user.companyId) !== payload.companyId || user.status === 'suspended') {
    throw new AppError('UNAUTHENTICATED', 'Sign in again.', 401);
  }
  if (user.tokenVersion !== payload.tv) {
    throw new AppError('UNAUTHENTICATED', 'Your access changed. Sign in again.', 401);
  }
  if (isLockActive(user) && user.lockedUntil) {
    throw new AppError('LOCKED', lockMessage(user.lockedUntil), 423);
  }
  return toActor(user, payload.sid);
}

export async function changePassword(
  actor: Actor,
  input: { currentPassword: string; newPassword: string },
  meta: RequestMeta,
): Promise<{ accessToken: string; expiresIn: number }> {
  const user = await User.findById(actor.id).select('+passwordHash');
  if (!user?.passwordHash) throw new AppError('UNAUTHENTICATED', 'Sign in again.', 401);
  const ok = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!ok) throw new AppError('INVALID_CREDENTIALS', 'The current password is not correct.', 401);
  const passwordHash = await hashPassword(input.newPassword);
  const updated = await withTxn(async (session) => {
    const doc = await User.findOneAndUpdate(
      { _id: user._id },
      { $set: { passwordHash }, $inc: { tokenVersion: 1 } },
      { new: true, session },
    );
    if (!doc) throw new AppError('NOT_FOUND', 'That user does not exist.', 404);
    await revokeOtherSessions(String(user._id), actor.sessionId, session);
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        ip: meta.ip,
        action: 'update',
        entity: 'user',
        entityId: String(user._id),
        after: { passwordChanged: true },
      },
      session,
    );
    return doc;
  });
  if (!actor.sessionId) throw new AppError('UNAUTHENTICATED', 'Sign in again.', 401);
  return {
    accessToken: signAccessToken({
      sub: String(updated._id),
      sid: actor.sessionId,
      tv: updated.tokenVersion,
      companyId: String(updated.companyId),
    }),
    expiresIn: ACCESS_TOKEN_SECONDS,
  };
}

export { hashPin, pinDigest };
