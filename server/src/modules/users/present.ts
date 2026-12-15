import type { RoleLimits, ScopeType } from '../../core/types';
import { combineLimits, loadRoles } from './actor';
import type { UserDoc } from './model';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  roles: { id: string; name: string }[];
  permissions: string[];
  scope: { type: ScopeType; branchIds: string[]; locationIds: string[] };
  limits: RoleLimits;
  status: UserDoc['status'];
  version: number;
}

export async function presentUser(user: UserDoc): Promise<PublicUser> {
  const roles = await loadRoles(String(user.companyId), user.roleIds);
  const permissions = new Set<string>();
  for (const role of roles) {
    for (const permission of role.permissions) permissions.add(permission);
  }
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    roles: roles.map((role) => ({ id: String(role._id), name: role.name })),
    permissions: [...permissions],
    scope: {
      type: user.scope.type,
      branchIds: user.scope.branchIds.map(String),
      locationIds: user.scope.locationIds.map(String),
    },
    limits: combineLimits(roles),
    status: user.status,
    version: user.version,
  };
}
