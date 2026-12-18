import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { validationMessage } from '../src/core/http';

function messageFor(schema: z.ZodTypeAny, value: unknown): string {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('expected a validation error');
  return validationMessage(result.error);
}

describe('validationMessage', () => {
  it('names the field instead of a generic message', () => {
    expect(messageFor(z.object({ sellingPricePaise: z.number().nonnegative() }), { sellingPricePaise: -5 })).toBe('Selling price cannot be negative.');
    expect(messageFor(z.object({ lines: z.array(z.object({ qty: z.number().int() })) }), { lines: [{ qty: 1.5 }] })).toBe('Lines line 1 quantity must be a whole number.');
    expect(messageFor(z.object({ name: z.string().max(5) }), { name: 'toolong' })).toBe('Name can be at most 5 characters.');
    expect(messageFor(z.object({ hsn: z.string() }), {})).toBe('HSN is required.');
  });

  it('keeps a custom sentence as written', () => {
    expect(messageFor(z.object({ phone: z.string().regex(/^\d{10}$/, 'Phone must be a 10-digit mobile number.') }), { phone: '123' })).toBe('Phone must be a 10-digit mobile number.');
  });
});
