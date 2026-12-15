import { AppError } from '../core/errors';
import { asyncHandler } from '../core/http';
import type { RequestHandler } from 'express';
import { authenticateAccessToken } from '../modules/users/authService';

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new AppError('UNAUTHENTICATED', 'Sign in again.', 401);
  req.actor = await authenticateAccessToken(token);
  next();
});

export function requirePermission(...permissions: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.actor) {
      next(new AppError('UNAUTHENTICATED', 'Sign in again.', 401));
      return;
    }
    const missing = permissions.filter((permission) => !req.actor?.permissions.has(permission));
    if (missing.length > 0) {
      next(
        new AppError('FORBIDDEN', 'You do not have permission for this. Ask a manager if you need access.', 403, {
          missing,
        }),
      );
      return;
    }
    next();
  };
}
