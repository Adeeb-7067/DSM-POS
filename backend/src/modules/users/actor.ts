import { StockLocation } from '../organization/model';
import type { Actor, RoleLimits } from '../../core/types';
import { Role, User, type RoleDoc, type UserDoc } from './model';

export function combineLimits(roles: RoleDoc[]): RoleLimits {
  if (roles.length === 0) {
    return {
      maxDiscountPercent: 0,
      maxRefundPaise: 0,
      canSellBelowCost: false,
      maxAdjustmentValuePaise: 0,
    };
  }
  const loosest = (values: Array<number | null>): number | null => {
    if (values.some((value) => value === null)) return null;
    return Math.max(...values.map((value) => value ?? 0));
  };
  return {
    maxDiscountPercent: loosest(roles.map((role) => role.maxDiscountPercent)),
    maxRefundPaise: loosest(roles.map((role) => role.maxRefundPaise)),
    canSellBelowCost: roles.some((role) => role.canSellBelowCost),
    maxAdjustmentValuePaise: loosest(roles.map((role) => role.maxAdjustmentValuePaise)),
  };
}

export async function loadRoles(companyId: string, roleIds: readonly unknown[]): Promise<RoleDoc[]> {
  return Role.find({ _id: { $in: roleIds }, companyId });
}

export async function toActor(user: UserDoc, sessionId: string | null): Promise<Actor> {
  const roles = await loadRoles(String(user.companyId), user.roleIds);
  const permissions = new Set<string>();
  const roleNames: string[] = [];
  for (const role of roles) {
    roleNames.push(role.name);
    for (const permission of role.permissions) permissions.add(permission);
  }
  let branchIds: 'all' | string[];
  let locationIds: 'all' | string[];
  if (user.scope.type === 'all') {
    branchIds = 'all';
    locationIds = 'all';
  } else if (user.scope.type === 'branches') {
    branchIds = user.scope.branchIds.map(String);
    locationIds = 'all';
  } else {
    locationIds = user.scope.locationIds.map(String);
    const locs = await StockLocation.find({ _id: { $in: locationIds }, companyId: user.companyId }).select('branchId');
    branchIds = [...new Set(locs.map((loc) => String(loc.branchId)))];
  }
  return {
    id: String(user._id),
    companyId: String(user.companyId),
    name: user.name,
    email: user.email,
    roleNames,
    permissions,
    limits: combineLimits(roles),
    scopeType: user.scope.type,
    branchIds,
    locationIds,
    tokenVersion: user.tokenVersion,
    sessionId,
  };
}
