import { AppError } from './errors';
import { isPaise, parseInrToPaise, formatInrFromPaise } from '../../../source-of-truth/src/money';

export { formatInrFromPaise, isPaise };

export function assertPaise(value: number, field: string): number {
  if (!isPaise(value)) {
    throw new AppError('VALIDATION', `${field} must be a whole number of paise (₹1 = 100).`, 400);
  }
  return value;
}

export function parseInrToPaiseOrThrow(input: string): number {
  const paise = parseInrToPaise(input);
  if (paise === null) {
    throw new AppError('VALIDATION', 'Enter an amount in rupees with at most 2 decimal places.', 400);
  }
  return paise;
}
