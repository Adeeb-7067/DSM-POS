import { z } from 'zod';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'That id is not valid.');

export const pageQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const createBranchSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,4}$/, 'Branch code is 2 to 4 letters, such as BPL.'),
  name: z.string().trim().min(1).max(120),
  addressLine1: z.string().trim().min(1).max(200),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().min(2).max(80),
  pincode: z.string().regex(/^\d{6}$/, 'PIN code must be 6 digits.'),
  gstin: z.string().trim().min(15).max(15),
  phone: z.string().trim().max(20).optional(),
  imageUrl: z.string().trim().max(500).optional(),
  managerUserId: objectIdSchema.optional(),
});

export const closeBranchSchema = z.object({
  reason: z.string().trim().min(3, 'Say why this branch is closing.').max(500),
});

export const updateBranchSchema = createBranchSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'Change at least one field.',
});

export const createLocationSchema = z.object({
  branchId: objectIdSchema,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, 'Location code is 2 to 8 letters or numbers.'),
  name: z.string().trim().min(1).max(120),
  type: z.enum(['store', 'warehouse', 'damaged', 'quarantine', 'transit']),
  sellable: z.boolean(),
  receivable: z.boolean(),
});

export const locationQuerySchema = pageQuerySchema.extend({
  branchId: objectIdSchema.optional(),
});

export const idParamsSchema = z.object({ id: objectIdSchema });
