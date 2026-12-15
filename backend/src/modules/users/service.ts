import mongoose, { type ClientSession } from 'mongoose';
import { AppError, duplicateField } from '../../core/errors';
import { lastEditorName, writeAudit } from '../../core/audit';
import { hashPassword, hashPin, pinDigest, signAccessToken } from '../../core/auth';
import { ACCESS_TOKEN_SECONDS } from '../../core/auth';
import { pageResult, withCursor } from '../../core/page';
import { P } from '../../core/permissions';
import { withTxn } from '../../core/txn';
import type { Actor, StoredScope } from '../../core/types';
import { assertBranchesExist, assertLocationsExist } from '../organization/service';
import { StockLocation } from '../organization/model';
import { toActor } from './actor';
import { DEFAULT_ROLES } from './defaultRoles';
import { Role, User, type UserDoc } from './model';
import { presentUser, type PublicUser } from './present';
import { revokeOtherSessions } from './sessions';

interface RequestMeta {
  ip: string | null;
}

export interface CreateUserInput {
  name: string;
  email: string;
  phone?: string;
  password: string;
  pin?: string;
  roleIds: string[];
  scope: StoredScope;
}

export interface UpdateUserInput {
  version: number;
  name?: string;
  phone?: string | null;
  password?: string;
  pin?: string | null;
  roleIds?: string[];
  scope?: StoredScope;
  status?: 'active' | 'suspended';
}

function scopeDoc(scope: StoredScope) {
  if (scope.type === 'all') return { type: 'all' as const, branchIds: [], locationIds: [] };
  if (scope.type === 'branches') return { type: 'branches' as const, branchIds: scope.branchIds ?? [], locationIds: [] };
  return { type: 'locations' as const, branchIds: [], locationIds: scope.locationIds ?? [] };
}

async function assertScope(companyId: string, scope: StoredScope): Promise<void> {
  if (scope.type === 'branches') await assertBranchesExist(companyId, scope.branchIds ?? []);
  if (scope.type === 'locations') await assertLocationsExist(companyId, scope.locationIds ?? []);
}

async function assertRoles(companyId: string, roleIds: string[]): Promise<void> {
  const count = await Role.countDocuments({ companyId, _id: { $in: roleIds } });
  if (count !== roleIds.length) {
    throw new AppError('VALIDATION', 'One of the roles does not exist. Refresh and choose again.', 400);
  }
}

function duplicateUser(err: unknown): never {
  const field = duplicateField(err);
  if (field === 'email') throw new AppError('DUPLICATE', 'A user with this email already exists. Open that user instead.', 409);
  if (field === 'phone') throw new AppError('DUPLICATE', 'A user with this phone already exists.', 409);
  if (field === 'pinDigest') throw new AppError('DUPLICATE', 'This PIN is already used. Choose a different PIN.', 409);
  throw err;
}

async function isVisible(actor: Actor, user: UserDoc): Promise<boolean> {
  if (String(user.companyId) !== actor.companyId) return false;
  if (actor.branchIds === 'all') return true;
  if (String(user._id) === actor.id) return true;
  if (user.scope.type === 'all') return false;
  if (actor.scopeType === 'locations' && actor.locationIds !== 'all') {
    if (user.scope.type !== 'locations') return false;
    return user.scope.locationIds.some((id) => actor.locationIds !== 'all' && actor.locationIds.includes(String(id)));
  }
  if (user.scope.type === 'branches') {
    return user.scope.branchIds.some((id) => actor.branchIds !== 'all' && actor.branchIds.includes(String(id)));
  }
  const locs = await StockLocation.find({ _id: { $in: user.scope.locationIds }, companyId: actor.companyId }).select('branchId');
  return locs.some((loc) => actor.branchIds !== 'all' && actor.branchIds.includes(String(loc.branchId)));
}

async function visibilityFilter(actor: Actor): Promise<Record<string, unknown>> {
  if (actor.branchIds === 'all') return { companyId: actor.companyId };
  if (actor.scopeType === 'locations' && actor.locationIds !== 'all') {
    return {
      companyId: actor.companyId,
      $or: [{ _id: actor.id }, { 'scope.type': 'locations', 'scope.locationIds': { $in: actor.locationIds } }],
    };
  }
  const branchIds = actor.branchIds.map((id) => new mongoose.Types.ObjectId(id));
  const locs = await StockLocation.find({ companyId: actor.companyId, branchId: { $in: branchIds } }).select('_id');
  return {
    companyId: actor.companyId,
    $or: [
      { 'scope.type': 'branches', 'scope.branchIds': { $in: branchIds } },
      { 'scope.type': 'locations', 'scope.locationIds': { $in: locs.map((loc) => loc._id) } },
    ],
  };
}

async function conflict(entity: string, id: string): Promise<never> {
  const name = await lastEditorName(entity, id);
  throw new AppError(
    'CONFLICT_VERSION',
    name ? `This was changed by ${name}. Reload and try again.` : 'This was changed by someone else. Reload and try again.',
    409,
  );
}

async function assertAdminRemains(companyId: string, session: ClientSession): Promise<void> {
  const roles = await Role.find({ companyId, permissions: P.roleManage }).select('_id').session(session);
  const count = await User.countDocuments({
    companyId,
    status: 'active',
    roleIds: { $in: roles.map((role) => role._id) },
  }).session(session);
  if (count < 1) {
    throw new AppError(
      'LAST_ADMIN',
      'This would remove the last person who can manage roles. Assign another owner first.',
      409,
    );
  }
}

export async function seedRoles(companyId: string): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const role of DEFAULT_ROLES) {
    const doc = await Role.findOneAndUpdate(
      { companyId, name: role.name },
      {
        $set: {
          system: true,
          permissions: role.permissions,
          maxDiscountPercent: role.maxDiscountPercent,
          maxRefundPaise: role.maxRefundPaise,
          canSellBelowCost: role.canSellBelowCost,
          maxAdjustmentValuePaise: role.maxAdjustmentValuePaise,
        },
        $setOnInsert: { companyId, name: role.name, version: 1 },
      },
      { upsert: true, new: true },
    );
    if (doc) ids.set(role.name, String(doc._id));
  }
  return ids;
}

export async function createInitialOwner(input: CreateUserInput & { companyId: string }): Promise<UserDoc> {
  await assertRoles(input.companyId, input.roleIds);
  const passwordHash = await hashPassword(input.password);
  try {
    const doc = await withTxn(async (session) => {
      const [created] = await User.create(
        [
          {
            companyId: input.companyId,
            name: input.name,
            email: input.email,
            ...(input.phone ? { phone: input.phone } : {}),
            passwordHash,
            roleIds: input.roleIds,
            scope: scopeDoc(input.scope),
            status: 'active',
            createdBy: null,
          },
        ],
        { session },
      );
      if (!created) throw new AppError('INTERNAL', 'Could not create the owner.', 500);
      await writeAudit(
        {
          companyId: input.companyId,
          userId: String(created._id),
          actorName: created.name,
          action: 'create',
          entity: 'user',
          entityId: String(created._id),
          after: { email: created.email, name: created.name },
        },
        session,
      );
      return created;
    });
    return doc;
  } catch (err) {
    return duplicateUser(err);
  }
}

export async function createUser(actor: Actor, input: CreateUserInput, meta: RequestMeta): Promise<PublicUser> {
  await assertRoles(actor.companyId, input.roleIds);
  await assertScope(actor.companyId, input.scope);
  const passwordHash = await hashPassword(input.password);
  const pinHash = input.pin ? await hashPin(input.pin) : undefined;
  const digest = input.pin ? pinDigest(input.pin) : undefined;
  try {
    const doc = await withTxn(async (session) => {
      const [created] = await User.create(
        [
          {
            companyId: actor.companyId,
            name: input.name,
            email: input.email,
            ...(input.phone ? { phone: input.phone } : {}),
            passwordHash,
            ...(pinHash && digest ? { pinHash, pinDigest: digest } : {}),
            roleIds: input.roleIds,
            scope: scopeDoc(input.scope),
            status: 'active',
            createdBy: actor.id,
          },
        ],
        { session },
      );
      if (!created) throw new AppError('INTERNAL', 'Could not create the user.', 500);
      await writeAudit(
        {
          companyId: actor.companyId,
          userId: actor.id,
          actorName: actor.name,
          role: actor.roleNames.join(', '),
          ip: meta.ip,
          action: 'create',
          entity: 'user',
          entityId: String(created._id),
          after: { email: created.email, name: created.name },
        },
        session,
      );
      return created;
    });
    return presentUser(doc);
  } catch (err) {
    return duplicateUser(err);
  }
}

export async function listUsers(actor: Actor, query: { cursor?: string; limit: number }) {
  const filter = withCursor(await visibilityFilter(actor), query.cursor);
  const docs = await User.find(filter).sort({ _id: -1 }).limit(query.limit + 1);
  const page = pageResult(docs, query.limit);
  const items = await Promise.all(page.rows.map((doc) => presentUser(doc)));
  return { items, nextCursor: page.nextCursor };
}

export async function getUser(actor: Actor, id: string): Promise<PublicUser> {
  const user = await User.findOne({ _id: id, companyId: actor.companyId });
  if (!user) throw new AppError('NOT_FOUND', 'That user does not exist.', 404);
  if (!(await isVisible(actor, user))) {
    throw new AppError('FORBIDDEN_SCOPE', 'You do not have access to this user.', 403);
  }
  return presentUser(user);
}

export async function updateUser(
  actor: Actor,
  id: string,
  input: UpdateUserInput,
  meta: RequestMeta,
): Promise<{ user: PublicUser; accessToken?: string; expiresIn?: number }> {
  const existing = await User.findOne({ _id: id, companyId: actor.companyId });
  if (!existing) throw new AppError('NOT_FOUND', 'That user does not exist.', 404);
  if (!(await isVisible(actor, existing))) {
    throw new AppError('FORBIDDEN_SCOPE', 'You do not have access to this user.', 403);
  }
  if (input.status === 'suspended' && id === actor.id) {
    throw new AppError('VALIDATION', 'You cannot suspend your own account.', 400);
  }
  if (input.roleIds) await assertRoles(actor.companyId, input.roleIds);
  if (input.scope) await assertScope(actor.companyId, input.scope);

  const sensitive = Boolean(input.password || input.pin !== undefined || input.roleIds || input.scope || input.status);
  const passwordHash = input.password ? await hashPassword(input.password) : undefined;
  const pinHash = typeof input.pin === 'string' ? await hashPin(input.pin) : undefined;
  const digest = typeof input.pin === 'string' ? pinDigest(input.pin) : undefined;

  try {
    const updated = await withTxn(async (session) => {
      const $set: Record<string, unknown> = {};
      const $unset: Record<string, 1> = {};
      if (input.name) $set.name = input.name;
      if (input.phone) $set.phone = input.phone;
      if (input.phone === null) $unset.phone = 1;
      if (passwordHash) $set.passwordHash = passwordHash;
      if (pinHash && digest) {
        $set.pinHash = pinHash;
        $set.pinDigest = digest;
      }
      if (input.pin === null) {
        $unset.pinHash = 1;
        $unset.pinDigest = 1;
      }
      if (input.roleIds) $set.roleIds = input.roleIds;
      if (input.scope) $set.scope = scopeDoc(input.scope);
      if (input.status) $set.status = input.status;

      const doc = await User.findOneAndUpdate(
        { _id: existing._id, version: input.version },
        {
          ...(Object.keys($set).length ? { $set } : {}),
          ...(Object.keys($unset).length ? { $unset } : {}),
          $inc: sensitive ? { version: 1, tokenVersion: 1 } : { version: 1 },
        },
        { new: true, session },
      );
      if (!doc) return null;
      if (sensitive) {
        await revokeOtherSessions(String(doc._id), actor.id === id ? actor.sessionId : null, session);
      }
      await assertAdminRemains(actor.companyId, session);
      await writeAudit(
        {
          companyId: actor.companyId,
          userId: actor.id,
          actorName: actor.name,
          role: actor.roleNames.join(', '),
          ip: meta.ip,
          action: 'update',
          entity: 'user',
          entityId: String(doc._id),
          before: { name: existing.name, status: existing.status, version: existing.version },
          after: { name: doc.name, status: doc.status, passwordChanged: Boolean(passwordHash), version: doc.version },
        },
        session,
      );
      return doc;
    });
    if (!updated) return conflict('user', id);
    const presented = await presentUser(updated);
    if (sensitive && actor.id === id && actor.sessionId) {
      return {
        user: presented,
        accessToken: signAccessToken({
          sub: actor.id,
          sid: actor.sessionId,
          tv: updated.tokenVersion,
          companyId: actor.companyId,
        }),
        expiresIn: ACCESS_TOKEN_SECONDS,
      };
    }
    return { user: presented };
  } catch (err) {
    return duplicateUser(err);
  }
}

export async function listRoles(actor: Actor) {
  const roles = await Role.find({ companyId: actor.companyId }).sort({ name: 1 });
  return {
    items: roles.map((role) => ({
      id: String(role._id),
      name: role.name,
      system: role.system,
      permissions: role.permissions,
      maxDiscountPercent: role.maxDiscountPercent,
      maxRefundPaise: role.maxRefundPaise,
      canSellBelowCost: role.canSellBelowCost,
      maxAdjustmentValuePaise: role.maxAdjustmentValuePaise,
      version: role.version,
    })),
  };
}

export async function updateRole(
  actor: Actor,
  id: string,
  input: {
    version: number;
    permissions: string[];
    maxDiscountPercent: number | null;
    maxRefundPaise: number | null;
    canSellBelowCost: boolean;
    maxAdjustmentValuePaise: number | null;
  },
  meta: RequestMeta,
) {
  const existing = await Role.findOne({ _id: id, companyId: actor.companyId });
  if (!existing) throw new AppError('NOT_FOUND', 'That role does not exist.', 404);
  if (existing.name === 'Owner') {
    for (const required of [P.roleManage, P.userManage, P.branchManage]) {
      if (!input.permissions.includes(required)) {
        throw new AppError(
          'VALIDATION',
          'The Owner role must keep user, role and branch management so the company cannot be locked out.',
          400,
        );
      }
    }
  }
  const updated = await withTxn(async (session) => {
    const doc = await Role.findOneAndUpdate(
      { _id: existing._id, version: input.version },
      {
        $set: {
          permissions: input.permissions,
          maxDiscountPercent: input.maxDiscountPercent,
          maxRefundPaise: input.maxRefundPaise,
          canSellBelowCost: input.canSellBelowCost,
          maxAdjustmentValuePaise: input.maxAdjustmentValuePaise,
        },
        $inc: { version: 1 },
      },
      { new: true, session },
    );
    if (!doc) return null;
    await assertAdminRemains(actor.companyId, session);
    const holders = await User.find({ companyId: actor.companyId, roleIds: doc._id, status: 'active' }).session(session);
    let accessToken: string | undefined;
    for (const holder of holders) {
      const bumped = await User.findOneAndUpdate(
        { _id: holder._id },
        { $inc: { tokenVersion: 1 } },
        { new: true, session },
      );
      await revokeOtherSessions(String(holder._id), actor.id === String(holder._id) ? actor.sessionId : null, session);
      if (bumped && actor.sessionId && actor.id === String(bumped._id)) {
        accessToken = signAccessToken({
          sub: actor.id,
          sid: actor.sessionId,
          tv: bumped.tokenVersion,
          companyId: actor.companyId,
        });
      }
    }
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        ip: meta.ip,
        action: 'update',
        entity: 'role',
        entityId: String(doc._id),
        before: { permissions: existing.permissions, version: existing.version },
        after: { permissions: doc.permissions, version: doc.version },
      },
      session,
    );
    return { doc, accessToken };
  });
  if (!updated) return conflict('role', id);
  return {
    id: String(updated.doc._id),
    name: updated.doc.name,
    permissions: updated.doc.permissions,
    version: updated.doc.version,
    ...(updated.accessToken ? { accessToken: updated.accessToken, expiresIn: ACCESS_TOKEN_SECONDS } : {}),
  };
}

export async function actorForUser(user: UserDoc): Promise<Actor> {
  return toActor(user, null);
}
