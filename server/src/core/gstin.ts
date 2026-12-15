import { AppError } from './errors';

/**
 * GST state codes used on GSTIN (first two digits) and place of supply.
 * Andhra Pradesh's current code is 37. 28 is still accepted because some GSTINs were issued with it.
 */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '28': 'Andhra Pradesh',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

const CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Check digit for the first 14 characters of a GSTIN. */
export function gstinCheckDigit(first14: string): string {
  let factor = 2;
  let sum = 0;
  for (let i = first14.length - 1; i >= 0; i -= 1) {
    const codePoint = CHARSET.indexOf(first14[i] ?? '');
    let digit = factor * codePoint;
    factor = factor === 2 ? 1 : 2;
    digit = Math.floor(digit / 36) + (digit % 36);
    sum += digit;
  }
  const check = (36 - (sum % 36)) % 36;
  return CHARSET[check] ?? '0';
}

export function buildGstin(stateCode: string, pan: string, entity = '1'): string {
  const body = `${stateCode}${pan}${entity}Z`;
  if (body.length !== 14) {
    throw new AppError('VALIDATION', 'Could not build a GSTIN from that state and PAN.', 400);
  }
  return body + gstinCheckDigit(body);
}

export function validateGstin(gstin: string, expectedStateCode?: string): string {
  const value = gstin.trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(value)) {
    throw new AppError(
      'VALIDATION',
      'GSTIN must be 15 characters: state code, PAN, entity, Z, and a check character.',
      400,
    );
  }
  const stateCode = value.slice(0, 2);
  if (!GST_STATES[stateCode]) {
    throw new AppError('VALIDATION', `GSTIN state code ${stateCode} is not a known Indian state code.`, 400);
  }
  const expected = gstinCheckDigit(value.slice(0, 14));
  if (value[14] !== expected) {
    throw new AppError('VALIDATION', 'GSTIN check digit is wrong. Re-enter the GSTIN from the registration certificate.', 400);
  }
  if (expectedStateCode && stateCode !== expectedStateCode) {
    throw new AppError(
      'VALIDATION',
      `GSTIN starts with ${stateCode} (${GST_STATES[stateCode]}) but this branch is in ${GST_STATES[expectedStateCode] ?? expectedStateCode}. They must match.`,
      400,
    );
  }
  return value;
}

export function stateCodeForName(name: string): string | null {
  const target = name.trim().toLowerCase();
  if (/^\d{2}$/.test(name.trim()) && GST_STATES[name.trim()]) return name.trim();
  for (const [code, state] of Object.entries(GST_STATES)) {
    if (state.toLowerCase() === target && code !== '28') return code;
  }
  return null;
}
