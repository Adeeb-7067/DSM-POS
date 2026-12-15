import type { SessionUser } from './api';

export function isAdmin(user: SessionUser | null): boolean {
  return Boolean(user?.roles.some((role) => role.name === 'Owner' || role.name === 'Company Admin'));
}

export function can(user: SessionUser | null, permission: string): boolean {
  if (isAdmin(user)) return true;
  return Boolean(user?.permissions.includes(permission));
}
