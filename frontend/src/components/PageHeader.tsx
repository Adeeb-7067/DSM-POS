import type { ReactNode } from 'react';
import { RefreshCw, Sun } from 'lucide-react';
import { useAuth } from '../app/AuthContext';
import { formatIst, greeting } from '../lib/format';

function firstName(name?: string | null) {
  return (name ?? 'there').trim().split(/\s+/)[0] || 'there';
}

/** Farm-X-style operate hero: greeting chip, live meta, title, filters, optional media. */
export function PageHeader({
  title,
  subtitle,
  action,
  filters,
  image,
  live,
  updatedAt,
  onRefresh,
  tabs,
  showGreeting = true,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  /** Inline scope/date controls, matching Farm-X header filters. */
  filters?: ReactNode;
  image?: string | null;
  live?: boolean;
  updatedAt?: number | Date | null;
  onRefresh?: () => void;
  tabs?: ReactNode;
  showGreeting?: boolean;
}) {
  const { user } = useAuth();
  const stamp =
    updatedAt == null
      ? formatIst()
      : typeof updatedAt === 'number'
        ? formatIst(new Date(updatedAt))
        : formatIst(updatedAt);

  return (
    <div className="mb-4 page-enter">
      <section
        className={`surface relative overflow-hidden rounded-[22px] ${
          image ? 'grid md:grid-cols-[1.4fr_0.85fr]' : ''
        }`}
      >
        <div className="relative z-[1] flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            {showGreeting ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-ink shadow-sm">
                <Sun size={13} className="text-orange" />
                {greeting(firstName(user?.name))}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-2 text-xs text-mute">
              {live ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  Live
                </span>
              ) : (
                <span className="font-semibold text-mute">Desk</span>
              )}
              <span className="opacity-40">·</span>
              <span>Updated {stamp}</span>
              {onRefresh ? (
                <button
                  type="button"
                  onClick={onRefresh}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-line bg-white text-mute hover:text-ink"
                  aria-label="Refresh"
                >
                  <RefreshCw size={13} />
                </button>
              ) : null}
            </span>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0 max-w-2xl">
              <h1 className="text-[28px] font-bold leading-tight tracking-tight text-ink sm:text-[32px]">{title}</h1>
              {subtitle ? <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-mute">{subtitle}</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {filters}
              {action}
            </div>
          </div>
        </div>

        {image ? (
          <div className="relative min-h-[160px] bg-navy">
            <img src={image} alt="" className="absolute inset-0 h-full w-full object-cover opacity-90" />
            <div className="absolute inset-0 bg-gradient-to-l from-transparent via-navy/20 to-navy/70" />
            <div className="absolute bottom-3 left-3 rounded-lg bg-white/92 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-navy shadow-sm">
              DSM Electro
            </div>
          </div>
        ) : (
          <div className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-orange/10 blur-2xl" />
        )}
      </section>
      {tabs ? <div className="mt-3">{tabs}</div> : null}
    </div>
  );
}
