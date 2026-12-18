import { z } from 'zod';
import { pageQuerySchema, objectIdSchema } from '../organization/schema';

const paise = z.number().int().nonnegative();

export const variantSchema = z.object({
  sku: z.string().trim().min(1).max(40),
  variantName: z.string().trim().max(80).default(''),
  attributes: z.record(z.string()).optional(),
  mrpPaise: paise,
  sellingPricePaise: paise,
  barcode: z.string().trim().optional(),
});

export const createProductSchema = z.object({
  name: z.string().trim().min(2).max(160),
  categoryId: objectIdSchema.optional(),
  brandId: objectIdSchema.optional(),
  manufacturer: z.string().trim().max(80).optional(),
  mpn: z.string().trim().max(80).optional(),
  description: z.string().trim().max(2000).optional(),
  hsn: z.string().trim().regex(/^\d{4,8}$/, 'HSN is 4 to 8 digits.'),
  gstRatePercent: z.union([z.literal(0), z.literal(5), z.literal(12), z.literal(18), z.literal(28)]),
  trackingMode: z.enum(['none', 'batch', 'serial']).optional(),
  sku: z.string().trim().max(40).optional(),
  mrpPaise: paise.optional(),
  sellingPricePaise: paise.optional(),
  uom: z.string().trim().max(12).optional(),
  variants: z.array(variantSchema).optional(),
  minStock: z.number().int().nonnegative().optional(),
  reorderQty: z.number().int().nonnegative().optional(),
  imageUrl: z.string().trim().max(500).optional(),
});

export const productListQuery = pageQuerySchema.extend({
  q: z.string().optional(),
});

export const pricePatchSchema = z.object({
  sellingPricePaise: paise.optional(),
  mrpPaise: paise.optional(),
  reason: z.string().trim().min(3, 'Say why the price is changing.').max(200),
});

export const namedSchema = z.object({
  name: z.string().trim().min(2).max(80),
  parentId: objectIdSchema.optional(),
});

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    hsn: z.string().trim().regex(/^\d{4,8}$/, 'HSN is 4 to 8 digits.').optional(),
    gstRatePercent: z.union([z.literal(0), z.literal(5), z.literal(12), z.literal(18), z.literal(28)]).optional(),
    manufacturer: z.string().trim().max(80).optional(),
    mpn: z.string().trim().max(80).optional(),
    description: z.string().trim().max(2000).optional(),
    imageUrl: z.string().trim().max(500).optional(),
    wholesalePaise: z.number().int().nonnegative().optional(),
    discountPercent: z.number().min(0).max(100).optional(),
    barcodeType: z.enum(['EAN13', 'UPC', 'EAN8', 'C128', 'C39', 'SKU']).optional(),
    validUntil: z.string().trim().max(20).optional(),
    status: z.enum(['active', 'inactive', 'archived']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Change at least one product field.');
