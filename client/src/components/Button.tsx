import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'ghost' | 'danger' | 'quiet' | 'orange';

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const look = {
    primary: 'bg-navyMid text-white hover:bg-navy shadow-card',
    ghost: 'bg-white text-ink border border-line hover:border-orange/40 hover:bg-orange/[0.04]',
    danger: 'bg-danger text-white hover:bg-red-800',
    quiet: 'bg-transparent text-mute hover:bg-slate-100 hover:text-ink',
    orange: 'bg-orange text-white hover:bg-orangeDark shadow-[0_8px_18px_rgba(249,115,22,0.25)]',
  }[variant];
  return (
    <button
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-[13px] font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${look} ${className}`}
      {...props}
    />
  );
}
