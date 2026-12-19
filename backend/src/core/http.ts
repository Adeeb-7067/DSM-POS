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

const FIELD_LABELS: Record<string, string> = { hsn: 'HSN', gstin: 'GSTIN', mrp: 'MRP', qty: 'quantity', sku: 'SKU' };

function fieldLabel(path: (string | number)[]): string {
  const parts = path.map((part) => typeof part === 'number'
    ? `line ${part + 1}`
    : FIELD_LABELS[part.toLowerCase()] ?? part.replace(/Paise$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
  const text = parts.join(' ').trim() || 'a field';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function issueText(message: string): string {
  const rules: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
    [/^String must contain at least (\d+) character/, (m) => m[1] === '1' ? 'is required' : `needs at least ${m[1]} characters`],
    [/^String must contain at most (\d+) character/, (m) => `can be at most ${m[1]} characters`],
    [/^Number must be greater than 0$/, () => 'must be more than 0'],
    [/^Number must be greater than or equal to 0$/, () => 'cannot be negative'],
    [/^Number must be greater than or equal to (-?\d+)/, (m) => `must be at least ${m[1]}`],
    [/^Number must be less than or equal to (-?\d+)/, (m) => `must be ${m[1]} or less`],
    [/^Expected integer, received float$/, () => 'must be a whole number'],
    [/^Array must contain at least 1 element/, () => 'needs at least one item'],
    [/^(Invalid|Required)$/, (m) => m[1] === 'Required' ? 'is required' : 'is not valid'],
  ];
  for (const [pattern, render] of rules) {
    const match = message.match(pattern);
    if (match) return render(match);
  }
  return '';
}

/** First Zod issue as one sentence that names the field, e.g. "Phone is not valid." */
export function validationMessage(err: ZodError): string {
  const issue = err.issues[0];
  if (!issue) return 'Some fields need correcting. Check the details and try again.';
  const text = issueText(issue.message);
  if (!text) return /[.!?]$/.test(issue.message) ? issue.message : `${fieldLabel(issue.path)}: ${issue.message}.`;
  return `${fieldLabel(issue.path)} ${text}.`;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;

  if (err instanceof ZodError) {
    res.status(400).json({
      code: 'VALIDATION',
      message: validationMessage(err),
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  const bodyError = typeof err === 'object' && err !== null && 'type' in err ? (err as { type: unknown }).type : null;
  if (bodyError === 'entity.parse.failed') {
    res.status(400).json({ code: 'VALIDATION', message: 'The request body is not valid JSON.' });
    return;
  }
  if (bodyError === 'entity.too.large') {
    res.status(413).json({ code: 'TOO_LARGE', message: 'The request is too large. Send less data at a time.' });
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
