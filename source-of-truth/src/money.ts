/** Integer paise. ₹1 = 100. Never store or send money as a float. */

export function isPaise(value: number): boolean {
  return Number.isSafeInteger(value);
}

/** Indian grouping: 12345600 paise → ₹1,23,456.00 */
export function formatInrFromPaise(paise: number): string {
  if (!isPaise(paise)) {
    throw new Error('Amount must be a whole number of paise.');
  }
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}₹${groupIndian(rupees)}.${frac}`;
}

function groupIndian(n: number): string {
  const digits = String(n);
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3);
  const tail = digits.slice(-3);
  const groupedHead = head.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedHead},${tail}`;
}

/**
 * Parse a rupee string into paise without floating point.
 * Accepts ₹, commas and at most 2 decimal places. Returns null when the text is not an amount.
 */
export function parseInrToPaise(input: string): number | null {
  const cleaned = input.trim().replace(/₹/g, '').replace(/,/g, '').replace(/\s/g, '');
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const rupees = match[2] ?? '';
  if (rupees.length > 13) return null;
  const frac = (match[3] ?? '').padEnd(2, '0');
  const paise = Number(rupees) * 100 + Number(frac);
  if (!Number.isSafeInteger(paise)) return null;
  return match[1] === '-' ? -paise : paise;
}
