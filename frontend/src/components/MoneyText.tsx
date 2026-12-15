import { formatInrFromPaise } from '@shared';

export function MoneyText({ paise, className = '' }: { paise: number; className?: string }) {
  return <span className={`tabular-nums ${className}`}>{formatInrFromPaise(paise)}</span>;
}
