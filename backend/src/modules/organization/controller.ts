import type { Request, Response } from 'express';
import { requireActor } from '../../core/http';
import * as organization from './service';

function meta(req: Request) {
  return { ip: req.ip ?? null };
}

export async function listBranches(req: Request, res: Response): Promise<void> {
  const result = await organization.listBranches(requireActor(req), {
    cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
    limit: Number(req.query.limit ?? 50),
  });
  res.json(result);
}

export async function getBranch(req: Request, res: Response): Promise<void> {
  const branch = await organization.getBranch(requireActor(req), String(req.params.id));
  res.json(branch);
}

export async function createBranch(req: Request, res: Response): Promise<void> {
  const branch = await organization.createBranch(requireActor(req), req.body, meta(req));
  res.status(201).json(branch);
}

export async function updateBranch(req: Request, res: Response): Promise<void> {
  const branch = await organization.updateBranch(requireActor(req), String(req.params.id), req.body, meta(req));
  res.json(branch);
}

export async function deleteBranch(req: Request, res: Response): Promise<void> {
  const result = await organization.deleteBranch(requireActor(req), String(req.params.id), meta(req));
  res.json(result);
}

export async function closeBranch(req: Request, res: Response): Promise<void> {
  const branch = await organization.closeBranch(requireActor(req), String(req.params.id), req.body.reason, meta(req));
  res.json(branch);
}

export async function listLocations(req: Request, res: Response): Promise<void> {
  const result = await organization.listLocations(requireActor(req), {
    cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
    limit: Number(req.query.limit ?? 50),
    branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
  });
  res.json(result);
}

export async function getLocation(req: Request, res: Response): Promise<void> {
  const location = await organization.getLocation(requireActor(req), String(req.params.id));
  res.json(location);
}

export async function createLocation(req: Request, res: Response): Promise<void> {
  const location = await organization.createLocation(requireActor(req), req.body, meta(req));
  res.status(201).json(location);
}
