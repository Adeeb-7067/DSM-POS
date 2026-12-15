import type { ReactNode } from 'react';

export type KpiTone = 'orange' | 'navy' | 'sky' | 'emerald' | 'rose' | 'amber' | 'violet';

const kpiTone: Record<KpiTone, { icon: string; ring: string; wash: string }> = {
  orange: {
    icon: 'bg-orange/12 text-orange',
    ring: 'border-orange/20',
    wash: 'from-orange/[0.07]',
  },
  navy: {
    icon: 'bg-slate-100 text-navy',
    ring: 'border-slate-200',
    wash: 'from-slate-100/80',
  },
  sky: {
    icon: 'bg-sky-50 text-sky-600',
    ring: 'border-sky-100',
    wash: 'from-sky-50/90',
  },
  emerald: {
    icon: 'bg-emerald-50 text-emerald-700',
    ring: 'border-emerald-100',
    wash: 'from-emerald-50/90',
  },
  rose: {
    icon: 'bg-rose-50 text-rose-600',
    ring: 'border-rose-100',
    wash: 'from-rose-50/90',
  },
  amber: {
    icon: 'bg-amber-50 text-amber-700',
    ring: 'border-amber-100',
    wash: 'from-amber-50/90',
  },
  violet: {
    icon: 'bg-violet-50 text-violet-600',
    ring: 'border-violet-100',
    wash: 'from-violet-50/90',
  },
};

export function Surface({
  children,
  className = '',
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return <section className={`surface ${padded ? 'p-4' : ''} ${className}`}>{children}</section>;
}

/** Farm-X operate KPI: quiet card, icon chip, label, big value, hint. */
export function KpiCard({
  label,
  value,
  hint,
  icon,
  tone = 'orange',
  image,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
  tone?: KpiTone;
  image?: string;
}) {
  const colors = kpiTone[tone];
  return (
    <div className={`surface relative overflow-hidden bg-gradient-to-br ${colors.wash} via-white to-white ${colors.ring}`}>
      {image ? (
        <div className="absolute inset-y-0 right-0 w-[34%] opacity-[0.14]">
          <img src={image} alt="" className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-l from-transparent to-white" />
        </div>
      ) : null}
      <div className="relative flex gap-3 p-4">
        {icon ? (
          <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${colors.icon}`}>{icon}</span>
        ) : null}
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-mute">{label}</p>
          <p className="mt-1.5 text-[26px] font-bold leading-none tracking-tight tabular-nums text-ink">{value}</p>
          {hint ? <p className="mt-1.5 text-xs text-mute">{hint}</p> : null}
        </div>
      </div>
    </div>
  );
}

/** Same rhythm as the dashboard KPI row. */
export function KpiGrid({ children, cols = 4 }: { children: ReactNode; cols?: 2 | 3 | 4 | 6 }) {
  const grid =
    cols === 2
      ? 'sm:grid-cols-2'
      : cols === 3
        ? 'sm:grid-cols-2 xl:grid-cols-3'
        : cols === 6
          ? 'sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6'
          : 'sm:grid-cols-2 xl:grid-cols-4';
  return <div className={`mb-4 grid gap-3 ${grid}`}>{children}</div>;
}

export function FilterBar({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-3 shadow-sm ${className}`}>
      {children}
    </div>
  );
}

export function FilterChip({
  active,
  onClick,
  children,
  tone = 'navy',
}: {
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
  tone?: 'navy' | 'orange';
}) {
  const activeClass = tone === 'orange' ? 'bg-orange text-white' : 'bg-navyMid text-white';
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
        active ? activeClass : 'border border-line bg-white text-mute hover:border-orange/40 hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

export function SectionTitle({
  title,
  action,
  subtitle,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <p className="text-base font-semibold text-ink">{title}</p>
        {subtitle ? <p className="text-xs text-mute">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}
