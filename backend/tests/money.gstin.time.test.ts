import { describe, expect, it } from 'vitest';
import { formatInrFromPaise, parseInrToPaise } from '../../source-of-truth/src/money';
import { buildGstin, validateGstin } from '../src/core/gstin';
import { financialYearLabel, istDate } from '../src/core/time';
import { formatDocNumber, formatGstNumber } from '../src/core/counters';

describe('money', () => {
  it('formats paise in Indian grouping', () => {
    expect(formatInrFromPaise(12345600)).toBe('₹1,23,456.00');
    expect(formatInrFromPaise(10000000)).toBe('₹1,00,000.00');
    expect(formatInrFromPaise(50)).toBe('₹0.50');
    expect(formatInrFromPaise(-50)).toBe('-₹0.50');
  });

  it('parses rupees to paise without floats', () => {
    expect(parseInrToPaise('1,23,456.50')).toBe(12345650);
    expect(parseInrToPaise('₹10.5')).toBe(1050);
    expect(parseInrToPaise('10.501')).toBeNull();
    expect(() => formatInrFromPaise(1.5)).toThrow(/paise/);
  });
});

describe('financial year in IST', () => {
  it('treats the April boundary in India, not UTC', () => {
    const stillMarch = new Date('2026-03-31T18:29:00.000Z');
    const april = new Date('2026-03-31T18:30:00.000Z');
    expect(istDate(stillMarch)).toMatchObject({ year: 2026, month: 3, day: 31 });
    expect(financialYearLabel(stillMarch)).toBe('25-26');
    expect(istDate(april)).toMatchObject({ year: 2026, month: 4, day: 1 });
    expect(financialYearLabel(april)).toBe('26-27');
    expect(financialYearLabel(new Date('2026-12-11T05:00:00.000Z'))).toBe('26-27');
  });
});

describe('GSTIN', () => {
  it('builds a checksum that validates and rejects a tampered one', () => {
    const mp = buildGstin('23', 'AADSM1234E');
    const mh = buildGstin('27', 'AADSM1234E');
    expect(validateGstin(mp, '23')).toBe(mp);
    expect(validateGstin(mh, '27')).toBe(mh);
    expect(mp).not.toBe(mh);
    const tampered = `${mp.slice(0, 14)}${mp.endsWith('A') ? 'B' : 'A'}`;
    expect(() => validateGstin(tampered)).toThrow(/check digit/i);
    expect(() => validateGstin(mh, '23')).toThrow(/must match/i);
  });
});

describe('document numbers', () => {
  it('stays within 16 characters', () => {
    expect(formatGstNumber('BPL', '26-27', 123)).toBe('BPL/26-27/000123');
    expect(formatGstNumber('BPL', '26-27', 123).length).toBe(16);
    expect(formatGstNumber('ABCD', '26-27', 12).length).toBeLessThanOrEqual(16);
    expect(formatDocNumber('CN', 'BPL', '26-27', 7)).toBe('CN-BPL/2627/0007');
    expect(formatDocNumber('GRN', 'BPL', '26-27', 7)).toBe('GRN-BPL/2627/0007');
  });
});
