import { IST_TIMEZONE } from '@shared';

export function formatIst(date = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

const LABELS: Record<string, string> = {
  upi: 'UPI',
  partially_paid: 'Partly paid',
  in_transit: 'In transit',
  sale_return: 'Customer return',
  supplier_return: 'Supplier return',
  supplierReturn: 'Supplier return',
  creditNote: 'Credit note',
  grn: 'Goods received',
  'invoice-cancel': 'Invoice cancelled',
  transfer_out: 'Transfer out',
  transfer_in: 'Transfer in',
  transfer_received: 'Transfer received',
  purchaseOrder: 'Purchase order',
};

/** Human text for a stored status or source code, e.g. "partially_paid" becomes "Partly paid". */
export function labelOf(code: string): string {
  if (!code) return '';
  const known = LABELS[code];
  if (known) return known;
  const words = code.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** dd/mm/yyyy in IST for a yyyy-mm-dd day key or a date. */
export function formatDay(value: string | Date): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-');
    return `${d}/${m}/${y}`;
  }
  return new Intl.DateTimeFormat('en-GB', { timeZone: IST_TIMEZONE, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value));
}

export function greeting(name: string, date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: IST_TIMEZONE, hour: '2-digit', hourCycle: 'h23' }).format(date),
  );
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return `${hello}, ${name}`;
}
