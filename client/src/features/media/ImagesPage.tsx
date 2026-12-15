import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Filter, Image as ImageIcon, Images, Percent } from 'lucide-react';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ModuleTabs } from '../../components/ModuleTabs';
import { PageHeader } from '../../components/PageHeader';
import { FilterBar, KpiCard, KpiGrid } from '../../components/Surface';
import { uploadImage, type MediaItem } from '../../components/ImagePicker';
import { ApiError, api } from '../../lib/api';
import { can } from '../../lib/permissions';
import { useAuth } from '../../app/AuthContext';

export function ImagesPage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const manage = can(user, 'product.product.manage');
  const library = useQuery({ queryKey: ['media'], queryFn: () => api<{ items: MediaItem[] }>('/api/v1/media') });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [find, setFind] = useState('');

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files)) await uploadImage(file);
      await client.invalidateQueries({ queryKey: ['media'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The image was not saved.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      await api(`/api/v1/media/${id}`, { method: 'DELETE' });
      await client.invalidateQueries({ queryKey: ['media'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The image was not deleted.');
    }
  }

  const items = library.data?.items ?? [];
  const shown = useMemo(
    () => items.filter((item) => !find || item.name.toLowerCase().includes(find.toLowerCase())),
    [items, find],
  );

  return (
    <div>
      <PageHeader
        title="Images"
        subtitle="Upload a picture once, then choose it on a product, a branch, or the company logo."
        image="/dsm-hero-stock.jpg"
        action={
          manage ? (
            <label className="inline-flex min-h-10 cursor-pointer items-center rounded-[10px] bg-orange px-4 text-sm font-bold text-white shadow-[0_8px_18px_rgba(249,115,22,0.25)]">
              {busy ? 'Uploading…' : 'Add image'}
              <input
                className="sr-only"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                disabled={busy}
                onChange={(event) => void onFiles(event.target.files)}
              />
            </label>
          ) : null
        }
        tabs={<ModuleTabs set="catalog" />}
      />
      <KpiGrid>
        <KpiCard tone="violet" icon={<Images size={18} />} label="Library" value={String(items.length)} hint="Saved media files" />
        <KpiCard tone="orange" icon={<ImageIcon size={18} />} label="Showing" value={String(shown.length)} hint={find ? 'Filtered by name' : 'All images'} />
        <KpiCard tone="sky" icon={<Filter size={18} />} label="Hidden" value={String(Math.max(items.length - shown.length, 0))} hint="Not in current filter" />
        <KpiCard tone="emerald" icon={<Percent size={18} />} label="Match" value={items.length ? `${Math.round((shown.length / items.length) * 100)}%` : '—'} hint="Of library in view" />
      </KpiGrid>
      <FilterBar>
        <input
          className="min-w-[220px] flex-1 px-3 text-sm"
          placeholder="Filter images by name"
          value={find}
          onChange={(event) => setFind(event.target.value)}
        />
      </FilterBar>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {shown.map((item) => (
          <article key={item.id} className="surface overflow-hidden p-0 transition hover:-translate-y-0.5 hover:shadow-md">
            <img src={item.url} alt={item.name} className="h-32 w-full object-cover" />
            <div className="p-3">
              <p className="truncate text-sm font-semibold">{item.name}</p>
              <button
                type="button"
                className="mt-1 text-xs font-semibold text-orange"
                onClick={() => void navigator.clipboard.writeText(item.url)}
              >
                Copy path
              </button>
              {manage ? (
                <Button variant="danger" className="mt-2 w-full" onClick={() => void remove(item.id)}>
                  Delete
                </Button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
      {library.data && shown.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="No images yet" body="Add a PNG, JPEG, WebP, or GIF to reuse across products and branches." />
        </div>
      ) : null}
    </div>
  );
}
