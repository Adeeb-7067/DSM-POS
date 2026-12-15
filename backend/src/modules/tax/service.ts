export interface TaxLineInput {
  /** Unit price in paise. Inclusive or exclusive depends on pricesIncludeTax. */
  pricePaise: number;
  qty: number;
  /** Discount for the whole line, in paise, taken off before tax. */
  discountPaise: number;
  gstRatePercent: number;
  pricesIncludeTax: boolean;
  sellerState: string;
  placeOfSupplyState: string;
}

export interface TaxLine {
  grossPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  lineTotalPaise: number;
  intraState: boolean;
}

function roundDiv(numerator: number, denominator: number): number {
  return Math.round(numerator / denominator);
}

/**
 * One line of GST. All figures are integer paise.
 * Intra-state splits tax with CGST = floor(tax/2) so CGST + SGST always equals the tax.
 */
export function calculateLine(input: TaxLineInput): TaxLine {
  const rate = input.gstRatePercent;
  const gross = input.pricePaise * input.qty - input.discountPaise;
  if (!Number.isInteger(gross) || gross < 0) {
    throw new Error('Line amount must be a whole number of paise and cannot be negative.');
  }
  const intraState = input.sellerState === input.placeOfSupplyState;
  let taxable = gross;
  let tax = 0;
  if (rate > 0 && input.pricesIncludeTax) {
    taxable = roundDiv(gross * 100, 100 + rate);
    tax = gross - taxable;
  } else if (rate > 0) {
    taxable = gross;
    tax = roundDiv(taxable * rate, 100);
  }
  const cgst = intraState ? Math.floor(tax / 2) : 0;
  const sgst = intraState ? tax - cgst : 0;
  const igst = intraState ? 0 : tax;
  const lineTotal = input.pricesIncludeTax ? gross : taxable + tax;
  return {
    grossPaise: gross,
    taxablePaise: taxable,
    cgstPaise: cgst,
    sgstPaise: sgst,
    igstPaise: igst,
    cessPaise: 0,
    lineTotalPaise: lineTotal,
    intraState,
  };
}

/** Nearest rupee. roundOff is what we add to the exact paise total to reach that rupee. */
export function roundInvoiceTotal(exactPaise: number): { totalPaise: number; roundOffPaise: number } {
  const totalPaise = Math.round(exactPaise / 100) * 100;
  return { totalPaise, roundOffPaise: totalPaise - exactPaise };
}
