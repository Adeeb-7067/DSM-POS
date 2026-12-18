import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { writeAudit } from '../../core/audit';
import { asyncHandler, requireActor, validate } from '../../core/http';
import { AppError } from '../../core/errors';
import { P } from '../../core/permissions';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { idParamsSchema } from '../organization/schema';
import { Branch, Company, DEFAULT_COMPANY_SETTINGS, type CompanyDoc, type CompanySettings } from '../organization/model';
import { Product } from '../products/model';
import { Media, mediaUrl } from './model';

const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const maxBytes = 1_500_000;

function sniff(bytes: Buffer): string | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 6 && bytes.subarray(0, 3).toString('ascii') === 'GIF') return 'image/gif';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

export async function sendMediaFile(id: string, res: import('express').Response): Promise<void> {
  if (!mongoose.isValidObjectId(id)) throw new AppError('NOT_FOUND', 'That image does not exist.', 404);
  const doc = await Media.findById(id);
  if (!doc) throw new AppError('NOT_FOUND', 'That image does not exist.', 404);
  res.setHeader('Content-Type', doc.mime);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(doc.bytes);
}

export const mediaRoutes = Router();
mediaRoutes.use(requireAuth);

mediaRoutes.get('/', requirePermission(P.productView), asyncHandler(async (req, res) => {
  const actor = requireActor(req);
  const rows = await Media.find({ companyId: actor.companyId }).sort({ createdAt: -1 }).limit(200).select('name mime createdAt');
  res.json({
    items: rows.map((row) => ({
      id: String(row._id),
      name: row.name,
      mime: row.mime,
      url: mediaUrl(String(row._id)),
      createdAt: row.createdAt,
    })),
  });
}));

mediaRoutes.post(
  '/',
  requirePermission(P.productManage),
  validate({
    body: z.object({
      name: z.string().trim().min(1).max(120),
      mime: z.string().trim().max(40),
      data: z.string().min(8).max(2_200_000),
    }),
  }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req);
    const raw = String(req.body.data).includes(',') ? String(req.body.data).split(',').pop() ?? '' : String(req.body.data);
    const bytes = Buffer.from(raw, 'base64');
    const mime = sniff(bytes);
    if (!mime || !allowed.has(mime)) throw new AppError('VALIDATION', 'Use a PNG, JPEG, WebP, or GIF image.', 400);
    if (bytes.length > maxBytes) throw new AppError('VALIDATION', 'Keep the image under 1.5 MB.', 400);
    const doc = await Media.create({
      companyId: actor.companyId,
      name: req.body.name,
      mime,
      bytes,
      createdBy: actor.id,
    });
    res.status(201).json({ id: String(doc._id), name: doc.name, mime: doc.mime, url: mediaUrl(String(doc._id)) });
  }),
);

mediaRoutes.delete(
  '/:id',
  requirePermission(P.productManage),
  validate({ params: idParamsSchema }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req);
    const id = String(req.params.id);
    const doc = await Media.findOne({ _id: id, companyId: actor.companyId });
    if (!doc) throw new AppError('NOT_FOUND', 'That image does not exist.', 404);
    const url = mediaUrl(id);
    const used =
      (await Product.exists({ companyId: actor.companyId, imageUrl: url })) ||
      (await Branch.exists({ companyId: actor.companyId, imageUrl: url })) ||
      (await Company.exists({ _id: actor.companyId, logoUrl: url }));
    if (used) throw new AppError('CONFLICT', 'This image is in use. Remove it from the product, branch, or logo first.', 409);
    await Media.deleteOne({ _id: doc._id });
    res.json({ id, deleted: true });
  }),
);

const companySettingsPatchSchema = z.object({
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().max(120).optional(),
  invoicePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^[A-Z0-9]{2,4}$/.test(v), 'Invoice prefix must be empty or 2–4 letters/digits.')
    .optional(),
  paymentTerms: z.string().trim().max(120).optional(),
  invoiceNotes: z.string().trim().max(500).optional(),
  bankDetails: z.string().trim().max(1000).optional(),
  termsAndConditions: z.string().trim().max(2500).optional(),
  printStyle: z.enum(['standard', 'compact']).optional(),
  allowAssignSalesperson: z.boolean().optional(),
  defaultShippingPaise: z.number().int().min(0).max(10_000_000).optional(),
});

const companyPatchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  legalName: z.string().trim().min(1).max(180).optional(),
  logoUrl: z.string().trim().max(500).optional(),
  settings: companySettingsPatchSchema.optional(),
});

function companyView(company: CompanyDoc) {
  const raw = (company.settings ?? {}) as Partial<CompanySettings>;
  const settings: CompanySettings = {
    ...DEFAULT_COMPANY_SETTINGS,
    ...Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined)),
  };
  return {
    id: String(company._id),
    name: company.name,
    legalName: company.legalName,
    pan: company.pan,
    logoUrl: company.logoUrl ?? '',
    settings,
  };
}

export const companyRoutes = Router();
companyRoutes.use(requireAuth);
companyRoutes.get('/', asyncHandler(async (req, res) => {
  const actor = requireActor(req);
  const company = await Company.findById(actor.companyId).lean();
  if (!company) throw new AppError('NOT_FOUND', 'The company record is missing.', 404);
  res.json(companyView(company));
}));
companyRoutes.patch(
  '/',
  requirePermission(P.branchManage),
  validate({ body: companyPatchSchema }),
  asyncHandler(async (req, res) => {
    const actor = requireActor(req);
    const body = req.body as z.infer<typeof companyPatchSchema>;
    const $set: Record<string, unknown> = {};
    if (body.name !== undefined) $set.name = body.name;
    if (body.legalName !== undefined) $set.legalName = body.legalName;
    if (body.logoUrl !== undefined) $set.logoUrl = body.logoUrl;
    if (body.settings) {
      for (const [key, value] of Object.entries(body.settings)) {
        if (value !== undefined) $set[`settings.${key}`] = value;
      }
    }
    const company = await Company.findByIdAndUpdate(actor.companyId, { $set }, { new: true }).lean();
    if (!company) throw new AppError('NOT_FOUND', 'The company record is missing.', 404);
    await writeAudit({
      companyId: actor.companyId,
      userId: actor.id,
      actorName: actor.name,
      role: actor.roleNames.join(', '),
      branchId: null,
      ip: req.ip ?? null,
      action: 'update',
      entity: 'company_settings',
      entityId: String(company._id),
      after: $set,
    });
    res.json(companyView(company));
  }),
);
