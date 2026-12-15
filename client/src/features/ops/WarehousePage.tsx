import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { CheckCircle2, CircleDot, ClipboardList, Package, Truck } from 'lucide-react';
import { useDesk } from '../../app/Layout';
import { Button } from '../../components/Button';
import { DataTable, Td } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { FilterBar, FilterChip, KpiCard, KpiGrid, Surface } from '../../components/Surface';
import { ApiError, api } from '../../lib/api';

interface CatalogProduct {
  name: string;
  stockItems: Array<{ id: string; sku: string; kitComponents?: Array<{ stockItemId: string; qty: number }> }>;
}

interface WhOrder {
  id: string;
  number: string;
  externalRef: string;
  customerName: string;
  customerPhone: string;
  channel: string;
  status: string;
  lines: Array<{ stockItemId: string; sku: string; name: string; qty: number }>;
  createdAt: string | null;
}

interface DraftLine {
  stockItemId: string;
  qty: string;
}

const STATUS_FILTERS = ['all', 'open', 'picking', 'packed', 'shipped', 'picked_up', 'cancelled'] as const;

export function WarehousePage() {
  const client = useQueryClient();
  const desk = useDesk();
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>('open');
  const [externalRef, setExternalRef] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [channel, setChannel] = useState<'website' | 'phone' | 'bulk' | 'walk_in'>('website');
  const [note, setNote] = useState('');
  const [locationId, setLocationId] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([{ stockItemId: '', qty: '1' }]);
  const [error, setError] = useState<string | null>(null);

  const branchId = desk.activeBranchId || desk.branchId || '';
  const locations = useQuery({
    queryKey: ['locations', branchId],
    enabled: Boolean(branchId),
    queryFn: () => api<{ items: Array<{ id: string; name: string; sellable: boolean; receivable: boolean }> }>(`/api/v1/locations?branchId=${branchId}&limit=20`),
  });
  const products = useQuery({
    queryKey: ['products', 'all'],
    queryFn: () => api<{ items: CatalogProduct[] }>('/api/v1/products?limit=100'),
  });
  const orders = useQuery({
    queryKey: ['warehouse-orders', status],
    queryFn: () => api<{ items: WhOrder[] }>(`/api/v1/ops/warehouse-orders?status=${status}`),
  });

  const options = useMemo(
    () => (products.data?.items ?? []).flatMap((product) => product.stockItems.map((item) => ({
      id: item.id,
      label: `${product.name} · ${item.sku}${item.kitComponents?.length ? ' (kit)' : ''}`,
    }))),
    [products.data],
  );

  const defaultLocation = locations.data?.items.find((row) => row.receivable)?.id
    ?? locations.data?.items.find((row) => row.sellable)?.id
    ?? locations.data?.items[0]?.id
    ?? '';

  const items = orders.data?.items ?? [];
  const openCount = items.filter((row) => row.status === 'open' || row.status === 'picking').length;
  const packedCount = items.filter((row) => row.status === 'packed').length;
  const doneCount = items.filter((row) => row.status === 'shipped' || row.status === 'picked_up').length;

  const create = useMutation({
    mutationFn: () => api('/api/v1/ops/warehouse-orders', {
      method: 'POST',
      body: JSON.stringify({
        locationId: locationId || defaultLocation,
        externalRef: externalRef.trim() || undefined,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        channel,
        note: note.trim() || undefined,
        lines: lines
          .filter((line) => line.stockItemId)
          .map((line) => ({ stockItemId: line.stockItemId, qty: Number(line.qty) || 1 })),
      }),
    }),
    onSuccess: async () => {
      setError(null);
      setExternalRef('');
      setCustomerName('');
      setCustomerPhone('');
      setNote('');
      setLines([{ stockItemId: '', qty: '1' }]);
      await client.invalidateQueries({ queryKey: ['warehouse-orders'] });
      await client.invalidateQueries({ queryKey: ['stock'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create the order.'),
  });

  const transition = useMutation({
    mutationFn: ({ id, next }: { id: string; next: string }) =>
      api(`/api/v1/ops/warehouse-orders/${id}/transition`, { method: 'POST', body: JSON.stringify({ status: next }) }),
    onSuccess: async () => {
      setError(null);
      await client.invalidateQueries({ queryKey: ['warehouse-orders'] });
      await client.invalidateQueries({ queryKey: ['stock'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not update the order.'),
  });

  function actionsFor(row: WhOrder) {
    const buttons: Array<{ label: string; next: string }> = [];
    if (row.status === 'open') {
      buttons.push({ label: 'Start pick', next: 'picking' }, { label: 'Pack', next: 'packed' }, { label: 'Cancel', next: 'cancelled' });
    } else if (row.status === 'picking') {
      buttons.push({ label: 'Pack', next: 'packed' }, { label: 'Cancel', next: 'cancelled' });
    } else if (row.status === 'packed') {
      buttons.push({ label: 'Ship', next: 'shipped' }, { label: 'Pickup', next: 'picked_up' });
    }
    return buttons;
  }

  return (
    <div className="page-enter">
      <PageHeader
        title="Warehouse orders"
        subtitle="Enter website or phone orders here. Stock is reserved on create and deducted when packed."
        action={<Button variant="orange" onClick={() => document.getElementById('wh-create')?.scrollIntoView({ behavior: 'smooth' })}>New order</Button>}
      />
      <KpiGrid>
        <KpiCard tone="amber" icon={<CircleDot size={18} />} label="Open / picking" value={String(openCount)} hint="Need action" />
        <KpiCard tone="sky" icon={<Package size={18} />} label="Packed" value={String(packedCount)} hint="Ready to leave" />
        <KpiCard tone="emerald" icon={<Truck size={18} />} label="Shipped / pickup" value={String(doneCount)} hint="Completed" />
        <KpiCard tone="navy" icon={<ClipboardList size={18} />} label="Shown" value={String(items.length)} hint={`Filter: ${status}`} />
      </KpiGrid>

      <form
        id="wh-create"
        className="surface mb-4 grid gap-2 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!(locationId || defaultLocation)) {
            setError('Pick a branch with a stock location first.');
            return;
          }
          if (lines.filter((line) => line.stockItemId).length < 1) {
            setError('Add at least one SKU.');
            return;
          }
          create.mutate();
        }}
      >
        <p className="font-semibold">Create fulfilment order</p>
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder="External ref (website order id)" value={externalRef} onChange={(event) => setExternalRef(event.target.value)} />
          <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder="Customer name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} />
          <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder="Phone" value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} />
          <select className="rounded-[10px] border border-line px-3 py-2 text-sm" value={channel} onChange={(event) => setChannel(event.target.value as typeof channel)}>
            <option value="website">Website</option>
            <option value="phone">Phone</option>
            <option value="bulk">Bulk</option>
            <option value="walk_in">Walk-in hold</option>
          </select>
          <select className="rounded-[10px] border border-line px-3 py-2 text-sm" value={locationId || defaultLocation} onChange={(event) => setLocationId(event.target.value)}>
            {(locations.data?.items ?? []).map((location) => (
              <option key={location.id} value={location.id}>{location.name}</option>
            ))}
          </select>
          <input className="rounded-[10px] border border-line px-3 py-2 text-sm md:col-span-2" placeholder="Note" value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
        <div className="space-y-2">
          {lines.map((line, index) => (
            <div key={index} className="grid gap-2 md:grid-cols-[1fr_100px_auto]">
              <select
                className="rounded-[10px] border border-line px-3 py-2 text-sm"
                value={line.stockItemId}
                onChange={(event) => {
                  const next = [...lines];
                  next[index] = { ...line, stockItemId: event.target.value };
                  setLines(next);
                }}
              >
                <option value="">Choose SKU</option>
                {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
              <input
                className="rounded-[10px] border border-line px-3 py-2 text-sm"
                value={line.qty}
                onChange={(event) => {
                  const next = [...lines];
                  next[index] = { ...line, qty: event.target.value };
                  setLines(next);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                onClick={() => setLines(lines.length === 1 ? [{ stockItemId: '', qty: '1' }] : lines.filter((_, i) => i !== index))}
              >
                Remove
              </Button>
            </div>
          ))}
          <Button type="button" variant="ghost" onClick={() => setLines([...lines, { stockItemId: '', qty: '1' }])}>Add line</Button>
        </div>
        <Button type="submit" variant="orange" disabled={create.isPending}>{create.isPending ? 'Saving…' : 'Create & reserve stock'}</Button>
      </form>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}

      <FilterBar>
        {STATUS_FILTERS.map((item) => (
          <FilterChip key={item} active={status === item} onClick={() => setStatus(item)} tone={item === 'open' ? 'orange' : undefined}>
            {item === 'all' ? 'All' : item.replace('_', ' ')}
          </FilterChip>
        ))}
      </FilterBar>

      <DataTable
        columns={['Order', 'Customer', 'Lines', 'Status', 'Actions']}
        empty={orders.data && items.length === 0 ? <p className="px-4 py-8 text-sm text-mute">No warehouse orders in this filter.</p> : null}
      >
        {items.map((row) => (
          <tr key={row.id}>
            <Td className="font-semibold">
              {row.number}
              {row.externalRef ? <div className="text-xs font-normal text-mute">Ref {row.externalRef}</div> : null}
            </Td>
            <Td>
              {row.customerName || '—'}
              {row.customerPhone ? <div className="text-xs text-mute">{row.customerPhone}</div> : null}
              <div className="text-xs capitalize text-mute">{row.channel.replace('_', ' ')}</div>
            </Td>
            <Td>
              {row.lines.map((line) => (
                <div key={line.stockItemId} className="text-sm">{line.qty}× {line.sku}</div>
              ))}
            </Td>
            <Td className="capitalize">{row.status.replace('_', ' ')}</Td>
            <Td>
              <div className="flex flex-wrap gap-2">
                {actionsFor(row).map((action) => (
                  <button
                    key={action.next}
                    type="button"
                    className="text-sm font-semibold text-orange"
                    disabled={transition.isPending}
                    onClick={() => transition.mutate({ id: row.id, next: action.next })}
                  >
                    {action.label}
                  </button>
                ))}
                {actionsFor(row).length === 0 ? <span className="text-sm text-mute flex items-center gap-1"><CheckCircle2 size={14} /> Done</span> : null}
              </div>
            </Td>
          </tr>
        ))}
      </DataTable>

      <Surface className="mt-4">
        <p className="text-sm text-mute">Website orders: copy the order id into External ref, add the same SKUs, then Pick → Pack → Ship. Stock is reserved immediately so walk-in POS cannot sell it.</p>
      </Surface>
    </div>
  );
}
