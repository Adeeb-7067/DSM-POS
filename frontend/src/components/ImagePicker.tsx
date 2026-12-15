import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, api } from '../lib/api';
import { Button } from './Button';

export interface MediaItem {
  id: string;
  name: string;
  mime: string;
  url: string;
}

export async function uploadImage(file: File): Promise<MediaItem> {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? '').split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return api<MediaItem>('/api/v1/media', { method: 'POST', body: JSON.stringify({ name: file.name, mime: file.type || 'image/png', data }) });
}

export function ImagePicker({ value, onChange, label = 'Image' }: { value: string; onChange: (url: string) => void; label?: string }) {
  const client = useQueryClient();
  const library = useQuery({ queryKey: ['media'], queryFn: () => api<{ items: MediaItem[] }>('/api/v1/media') });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await uploadImage(file);
      onChange(saved.url);
      await client.invalidateQueries({ queryKey: ['media'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The image was not saved.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-[10px] border border-line bg-paper p-3">
      <p className="text-sm font-medium">{label}</p>
      <div className="mt-2 flex items-center gap-3">
        {value ? <img src={value} alt="" className="h-16 w-16 rounded-lg border border-line object-cover" /> : <span className="flex h-16 w-16 items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-400">None</span>}
        <label className="cursor-pointer rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold">
          {busy ? 'Uploading…' : 'Add image'}
          <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy} onChange={(event) => void onFile(event.target.files?.[0])} />
        </label>
        {value ? <Button type="button" variant="ghost" onClick={() => onChange('')}>Remove</Button> : null}
      </div>
      {(library.data?.items.length ?? 0) > 0 ? (
        <div className="mt-2 flex max-h-24 flex-wrap gap-2 overflow-auto">
          {library.data?.items.map((item) => (
            <button key={item.id} type="button" title={item.name} onClick={() => onChange(item.url)} className={`h-12 w-12 overflow-hidden rounded-md border ${value === item.url ? 'border-orange' : 'border-line'}`}>
              <img src={item.url} alt={item.name} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
      {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
