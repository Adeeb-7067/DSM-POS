import { describe, expect, it } from 'vitest';
import { calculateLine, roundInvoiceTotal } from '../src/modules/tax/service';

describe('GST lines', () => {
  it('splits inclusive intra-state tax into CGST and SGST', () => {
    const line = calculateLine({
      pricePaise: 11800,
      qty: 1,
      discountPaise: 0,
      gstRatePercent: 18,
      pricesIncludeTax: true,
      sellerState: '23',
      placeOfSupplyState: '23',
    });
    expect(line.intraState).toBe(true);
    expect(line.taxablePaise + line.cgstPaise + line.sgstPaise).toBe(11800);
    expect(line.igstPaise).toBe(0);
    expect(line.cgstPaise + line.sgstPaise).toBe(line.lineTotalPaise - line.taxablePaise);
    expect(line.lineTotalPaise).toBe(11800);
  });

  it('charges IGST when the buyer is in another state', () => {
    const line = calculateLine({
      pricePaise: 11800,
      qty: 1,
      discountPaise: 0,
      gstRatePercent: 18,
      pricesIncludeTax: true,
      sellerState: '23',
      placeOfSupplyState: '27',
    });
    expect(line.intraState).toBe(false);
    expect(line.cgstPaise).toBe(0);
    expect(line.sgstPaise).toBe(0);
    expect(line.taxablePaise + line.igstPaise).toBe(11800);
  });

  it('adds tax on an exclusive B2B price', () => {
    const line = calculateLine({
      pricePaise: 10000,
      qty: 2,
      discountPaise: 0,
      gstRatePercent: 18,
      pricesIncludeTax: false,
      sellerState: '23',
      placeOfSupplyState: '27',
    });
    expect(line.taxablePaise).toBe(20000);
    expect(line.igstPaise).toBe(3600);
    expect(line.lineTotalPaise).toBe(23600);
  });

  it('reduces taxable value by the discount before tax', () => {
    const line = calculateLine({
      pricePaise: 10000,
      qty: 1,
      discountPaise: 1000,
      gstRatePercent: 18,
      pricesIncludeTax: false,
      sellerState: '23',
      placeOfSupplyState: '23',
    });
    expect(line.taxablePaise).toBe(9000);
    expect(line.cgstPaise + line.sgstPaise).toBe(1620);
    expect(line.lineTotalPaise).toBe(10620);
  });

  it('keeps a zero-rated line free of tax', () => {
    const line = calculateLine({
      pricePaise: 5000,
      qty: 1,
      discountPaise: 0,
      gstRatePercent: 0,
      pricesIncludeTax: true,
      sellerState: '23',
      placeOfSupplyState: '23',
    });
    expect(line.taxablePaise).toBe(5000);
    expect(line.cgstPaise + line.sgstPaise + line.igstPaise).toBe(0);
  });

  it('gives the odd paisa to SGST so the split still adds up', () => {
    const line = calculateLine({
      pricePaise: 100,
      qty: 1,
      discountPaise: 0,
      gstRatePercent: 18,
      pricesIncludeTax: true,
      sellerState: '23',
      placeOfSupplyState: '23',
    });
    expect(line.cgstPaise + line.sgstPaise).toBe(line.lineTotalPaise - line.taxablePaise);
    expect(Math.abs(line.cgstPaise - line.sgstPaise)).toBe(1);
  });

  it('rounds the invoice to the nearest rupee', () => {
    const rounded = roundInvoiceTotal(10050);
    expect(rounded.totalPaise).toBe(10100);
    expect(rounded.roundOffPaise).toBe(50);
  });
});
