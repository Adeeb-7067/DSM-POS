import type { Request, Response } from 'express';
import { requireActor } from '../../core/http';
import * as products from './service';

function meta(req: Request) {
  return { ip: req.ip ?? null };
}

export async function list(req: Request, res: Response): Promise<void> {
  const result = await products.listProducts(requireActor(req), {
    q: typeof req.query.q === 'string' ? req.query.q : undefined,
    cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
    limit: Number(req.query.limit ?? 50),
  });
  res.json(result);
}

export async function get(req: Request, res: Response): Promise<void> {
  res.json(await products.getProduct(requireActor(req), String(req.params.id)));
}

export async function create(req: Request, res: Response): Promise<void> {
  const product = await products.createProduct(requireActor(req), req.body, meta(req));
  res.status(201).json(product);
}

export async function update(req: Request, res: Response): Promise<void> {
  res.json(await products.updateProduct(requireActor(req), String(req.params.id), req.body, meta(req)));
}

export async function addVariant(req: Request, res: Response): Promise<void> {
  res.status(201).json(await products.addVariant(requireActor(req), String(req.params.id), req.body, meta(req)));
}

export async function updatePrice(req: Request, res: Response): Promise<void> {
  res.json(await products.updatePrice(requireActor(req), String(req.params.id), req.body, meta(req)));
}

export async function categories(req: Request, res: Response): Promise<void> {
  res.json(await products.listCategories(requireActor(req)));
}

export async function createCategory(req: Request, res: Response): Promise<void> {
  res.status(201).json(await products.createCategory(requireActor(req), req.body.name, req.body.parentId));
}

export async function brands(req: Request, res: Response): Promise<void> {
  res.json(await products.listBrands(requireActor(req)));
}

export async function createBrand(req: Request, res: Response): Promise<void> {
  res.status(201).json(await products.createBrand(requireActor(req), req.body.name));
}
