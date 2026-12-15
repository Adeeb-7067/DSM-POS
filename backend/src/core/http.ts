import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import mongoose from 'mongoose';
import { AppError, isDuplicateKey } from './errors';
import { logger } from './logger';
import { config } from '../config';
import type { Actor } from './types';

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

export function validate(schema: { body?: ZodTypeAny; query?: ZodTypeAny; params?: ZodTypeAny }): RequestHandler {
  return (req, _res, next) => {
    try {
      if (schema.body) req.body = schema.body.parse(req.body);
      if (schema.query) req.query = schema.query.parse(req.query) as typeof req.query;
      if (schema.params) req.params = schema.params.parse(req.params) as typeof req.params;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireActor(req: Request): Actor {
  if (!req.actor) throw new AppError('UNAUTHENTICATED', 'Sign in again.', 401);
  return req.actor;
}

export function notFound(req: Request, res: Response): void {
  res.status(404).json({
    code: 'NOT_FOUND',
    message: `There is nothing at ${req.method} ${req.path}. Check the address and try again.`,
  });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;

  if (err instanceof ZodError) {
    res.status(400).json({
      code: 'VALIDATION',
      message: 'Some fields need correcting. Check the details and try again.',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.status).json({
      code: err.code,
      message: err.message,
      details: err.details ?? null,
    });
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({
      code: 'VALIDATION',
      message: 'One of the ids is not valid. Reload the page and try again.',
    });
    return;
  }

  if (isDuplicateKey(err)) {
    res.status(409).json({
      code: 'DUPLICATE',
      message: 'This record already exists. Refresh and open the existing one instead of creating it again.',
    });
    return;
  }

  logger.error({ err, path: req.path, method: req.method }, 'unhandled error');
  res.status(500).json({
    code: 'INTERNAL',
    message: 'Something went wrong on the server. Try again. If it keeps happening, tell an administrator the time it failed.',
    details: config.isProd ? null : { message: err instanceof Error ? err.message : 'unknown' },
  });
}
