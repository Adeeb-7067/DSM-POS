import type { Request, Response } from 'express';
import { requireActor } from '../../core/http';
import * as identifiers from './service';

export async function resolve(req: Request, res: Response): Promise<void> {
  const item = await identifiers.resolveCode(requireActor(req), req.body);
  res.json(item);
}

export async function replace(req: Request, res: Response): Promise<void> {
  const result = await identifiers.replaceQr(requireActor(req), String(req.params.stockItemId), { ip: req.ip ?? null });
  res.json(result);
}
