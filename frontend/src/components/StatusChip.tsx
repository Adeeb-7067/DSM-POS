const tone: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-800 ring-emerald-100',
  paid: 'bg-emerald-50 text-emerald-800 ring-emerald-100',
  posted: 'bg-sky-50 text-sky-800 ring-sky-100',
  partially_paid: 'bg-amber-50 text-amber-900 ring-amber-100',
  due: 'bg-amber-50 text-amber-900 ring-amber-100',
  open: 'bg-sky-50 text-sky-800 ring-sky-100',
  in_transit: 'bg-violet-50 text-violet-800 ring-violet-100',
  suspended: 'bg-amber-50 text-amber-900 ring-amber-100',
  closed: 'bg-slate-100 text-slate-600 ring-slate-200',
  locked: 'bg-rose-50 text-rose-800 ring-rose-100',
  damaged: 'bg-rose-50 text-rose-800 ring-rose-100',
};

export function StatusChip({ status }: { status: string }) {
  const label = status.replaceAll('_', ' ');
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize ring-1 ring-inset ${
        tone[status] ?? 'bg-slate-100 text-slate-700 ring-slate-200'
      }`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {label}
    </span>
  );
}
