import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Eye, MapPin, Store, XCircle } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { StatusChip } from '../../components/StatusChip';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { EmptyState } from '../../components/EmptyState';
import { FilterBar, FilterChip, KpiCard, KpiGrid } from '../../components/Surface';
import { ApiError, api, type BranchCard } from '../../lib/api';
import { can } from '../../lib/permissions';
import { useAuth } from '../../app/AuthContext';
import { ImagePicker } from '../../components/ImagePicker';

interface BranchDetail extends BranchCard {
  addressLine1: string;
  addressLine2: string;
  pincode: string;
  phone: string;
  imageUrl?: string;
}

const empty = { code: '', name: '', addressLine1: '', city: '', state: 'Madhya Pradesh', pincode: '', gstin: '', phone: '', imageUrl: '' };

export function BranchesPage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const manage = can(user, 'organization.branch.manage');
  const branches = useQuery({
    queryKey: ['branches'],
    queryFn: () => api<{ items: BranchDetail[] }>('/api/v1/branches?limit=100'),
  });
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'closed'>('all');
  const items = branches.data?.items ?? [];
  const shown = useMemo(
    () =>
      items.filter((branch) => {
        if (status !== 'all' && branch.status !== status) return false;
        const hay = `${branch.name} ${branch.code} ${branch.city}`.toLowerCase();
        return !find || hay.includes(find.toLowerCase());
      }),
    [items, find, status],
  );
  const activeCount = items.filter((branch) => branch.status === 'active').length;
  const closedCount = items.filter((branch) => branch.status === 'closed').length;

  const save = useMutation({
    mutationFn: () =>
      editing
        ? api(`/api/v1/branches/${editing}`, { method: 'PATCH', body: JSON.stringify(form) })
        : api('/api/v1/branches', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: async () => {
      setOpen(false);
      setError(null);
      await client.invalidateQueries({ queryKey: ['branches'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'The branch was not saved.'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/v1/branches/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setError(null);
      await client.invalidateQueries({ queryKey: ['branches'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'The branch was not deleted.'),
  });

  function startCreate() {
    setEditing(null);
    setForm(empty);
    setError(null);
    setOpen(true);
  }

  function startEdit(branch: BranchDetail) {
    setEditing(branch.id);
    setForm({
      code: branch.code,
      name: branch.name,
      addressLine1: branch.addressLine1,
      city: branch.city,
      state: branch.state,
      pincode: branch.pincode,
      gstin: branch.gstin,
      phone: branch.phone ?? '',
      imageUrl: branch.imageUrl ?? '',
    });
    setError(null);
    setOpen(true);
  }

  return (
    <div>
      <PageHeader
        title="Branches"
        subtitle="Add a shop, change its details, or delete it. A branch with stock or bills is closed and removed from this list."
        image="/dsm-hero-retail.jpg"
        action={manage ? <Button variant="orange" onClick={startCreate}>Add branch</Button> : null}
      />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Store size={18} />} label="Branches" value={String(items.length)} hint="Shops on file" />
        <KpiCard tone="emerald" icon={<MapPin size={18} />} label="Active" value={String(activeCount)} hint="Open for billing" />
        <KpiCard tone="rose" icon={<XCircle size={18} />} label="Closed" value={String(closedCount)} hint="Hidden from billing" />
        <KpiCard tone="sky" icon={<Eye size={18} />} label="Showing" value={String(shown.length)} hint={find || status !== 'all' ? 'Filtered list' : 'All branches'} />
      </KpiGrid>
      <FilterBar>
        <input className="min-w-[220px] flex-1 px-3 text-sm" placeholder="Filter by name, code, or city" value={find} onChange={(event) => setFind(event.target.value)} />
        <FilterChip active={status === 'all'} onClick={() => setStatus('all')}>All</FilterChip>
        <FilterChip active={status === 'active'} onClick={() => setStatus('active')} tone="orange">Active</FilterChip>
        <FilterChip active={status === 'closed'} onClick={() => setStatus('closed')}>Closed</FilterChip>
      </FilterBar>
      {error && !open ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      <div className="grid gap-3 md:grid-cols-2">
        {shown.map((branch) => (
          <article key={branch.id} className="surface overflow-hidden p-0">
            {branch.imageUrl ? (
              <img src={branch.imageUrl} alt="" className="h-28 w-full object-cover" />
            ) : (
              <div className="flex h-28 items-end bg-gradient-to-br from-navy to-navyMid p-4">
                <p className="text-sm font-bold text-orange">{branch.code}</p>
              </div>
            )}
            <div className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold tracking-[0.16em] text-mute">{branch.code}</p>
                <h2 className="text-xl font-semibold">{branch.name}</h2>
              </div>
              <StatusChip status={branch.status} />
            </div>
            <p className="mt-3 text-sm text-ink/70">
              {branch.addressLine1 ? `${branch.addressLine1}, ` : ''}
              {branch.city}, {branch.state}
              {branch.pincode ? ` ${branch.pincode}` : ''}
            </p>
            <p className="mt-1 font-mono text-xs text-ink/45">{branch.gstin}</p>
            {manage ? (
              <div className="mt-4 flex gap-2">
                <Button variant="ghost" onClick={() => startEdit(branch)}>Edit</Button>
                <Button
                  variant="danger"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm(`Delete ${branch.name}?`)) remove.mutate(branch.id);
                  }}
                >
                  Delete
                </Button>
              </div>
            ) : null}
            </div>
          </article>
        ))}
        {branches.data && shown.length === 0 ? (
          <div className="md:col-span-2">
            <EmptyState title="No branches match" body="Try another filter, or add a shop." />
          </div>
        ) : null}
      </div>
      {open ? (
        <Modal title={editing ? 'Edit branch' : 'Add branch'} onClose={() => setOpen(false)}>
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate();
            }}
          >
            {(
              [
                ['code', 'Code'],
                ['name', 'Name'],
                ['addressLine1', 'Address'],
                ['city', 'City'],
                ['state', 'State'],
                ['pincode', 'PIN code'],
                ['gstin', 'GSTIN'],
                ['phone', 'Phone'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="text-sm font-semibold">
                {label}
                <input
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-normal"
                  value={form[key]}
                  onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
                  required={key !== 'phone'}
                />
              </label>
            ))}
            <ImagePicker value={form.imageUrl} onChange={(imageUrl) => setForm((current) => ({ ...current, imageUrl }))} label="Branch image" />
            {error ? <p className="text-sm text-red-700">{error}</p> : null}
            <Button type="submit" variant="orange" disabled={save.isPending}>{editing ? 'Save changes' : 'Create branch'}</Button>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
