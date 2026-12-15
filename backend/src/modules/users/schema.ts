import { z } from 'zod';
import { loginBodySchema } from '../../../../source-of-truth/src/index';
import { ALL_PERMISSIONS } from '../../core/permissions';
import { objectIdSchema, pageQuerySchema } from '../organization/schema';

export { loginBodySchema };

const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .regex(/[A-Za-z]/, 'Include at least one letter.')
  .regex(/[0-9]/, 'Include at least one number.');

const pinSchema = z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits.');

export const scopeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('all') }),
  z.object({ type: z.literal('branches'), branchIds: z.array(objectIdSchema).min(1, 'Choose at least one branch.') }),
  z.object({
    type: z.literal('locations'),
    locationIds: z.array(objectIdSchema).min(1, 'Choose at least one stock location.'),
  }),
]);

export const pinLoginSchema = z
  .object({
    pin: pinSchema,
    deviceId: z.string().trim().min(1).optional(),
    registerId: objectIdSchema.optional(),
  })
  .refine((value) => Boolean(value.deviceId || value.registerId), {
    message: 'This register is not identified. Sign in from a shop counter.',
  });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.'),
  newPassword: passwordSchema,
});

export const createUserSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email('Enter a valid email.').transform((value) => value.toLowerCase()),
  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, 'Phone must be a 10-digit Indian mobile number.')
    .optional(),
  password: passwordSchema,
  pin: pinSchema.optional(),
  roleIds: z.array(objectIdSchema).min(1, 'Choose a role.'),
  scope: scopeSchema,
});

export const updateUserSchema = z.object({
  version: z.number().int(),
  name: z.string().trim().min(1).max(120).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, 'Phone must be a 10-digit Indian mobile number.')
    .nullable()
    .optional(),
  password: passwordSchema.optional(),
  pin: pinSchema.nullable().optional(),
  roleIds: z.array(objectIdSchema).min(1).optional(),
  scope: scopeSchema.optional(),
  status: z.enum(['active', 'suspended']).optional(),
});

export const updateRoleSchema = z.object({
  version: z.number().int(),
  permissions: z.array(z.enum(ALL_PERMISSIONS)).min(1, 'A role needs at least one permission.'),
  maxDiscountPercent: z.number().min(0).max(100).nullable(),
  maxRefundPaise: z.number().int().min(0).nullable(),
  canSellBelowCost: z.boolean(),
  maxAdjustmentValuePaise: z.number().int().min(0).nullable(),
});

export { pageQuerySchema };
