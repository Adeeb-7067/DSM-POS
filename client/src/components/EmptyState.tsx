export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="surface px-6 py-12 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-navy">
        <img src="/dsm-electro.png" alt="" className="h-7 w-auto object-contain" />
      </div>
      <h2 className="text-lg font-extrabold text-ink">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-mute">{body}</p>
    </div>
  );
}
