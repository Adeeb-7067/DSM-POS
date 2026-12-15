import { AppError } from './errors';
import type { Actor } from './types';

export function assertBranch(actor: Actor, branchId: string): void {
  if (actor.branchIds === 'all') return;
  if (!actor.branchIds.includes(branchId)) {
    throw new AppError(
      'FORBIDDEN_SCOPE',
      'You do not have access to this branch. Use a branch you work in, or ask an administrator.',
      403,
    );
  }
}

export function assertLocation(actor: Actor, locationId: string, branchId: string): void {
  assertBranch(actor, branchId);
  if (actor.scopeType === 'locations') {
    const allowed = actor.locationIds === 'all' ? [] : actor.locationIds;
    if (!allowed.includes(locationId)) {
      throw new AppError(
        'FORBIDDEN_SCOPE',
        'You do not have access to this stock location. Ask a manager if you need it.',
        403,
      );
    }
  }
}

export function branchListFilter(actor: Actor): Record<string, unknown> {
  if (actor.branchIds === 'all') return {};
  return { _id: { $in: actor.branchIds } };
}
