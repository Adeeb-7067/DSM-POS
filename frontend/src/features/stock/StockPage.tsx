import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AlertTriangle, Boxes, PackageCheck, Truck } from 'lucide-react';
import { useDesk } from '../../app/Layout';
import { Button } from '../../components/Button';
import { DataTable, Td } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { ModuleTabs } from '../../components/ModuleTabs';
import { PageHeader } from '../../components/PageHeader';
import { FilterBar, FilterChip, KpiCard, KpiGrid } from '../../components/Surface';
import { ApiError, api, type BranchCard } from '../../lib/api';
import { can } from '../../lib/permissions';
import { labelOf } from '../../lib/format';
import { useAuth } from '../../app/AuthContext';

interface Balance {
  id: string;
  stockItemId: string;
  locationId: string;
  branchId: string;
  onHand: number;
  available: number;
  reserved: number;
  inTransit: number;
  damaged: number;
}

interface ProductRow {
  name: string;
  stockItems: Array<{ id: string; sku: string; variantName: string; minStock?: number }>;
}

interface Movement {
  id: string;
  stockItemId: string;
  qtyChange: number;
  movementType: string;
  refNumber: string;
  createdAt: string | null;
}

export function StockPage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const desk = useDesk();
  const [locationId, setLocationId] = useState('');
  const [stockItemId, setStockItemId] = useState('');
  const [qtyChange, setQtyChange] = useState('');
  const [reason, setReason] = useState('Stock count correction');
  const [markDamaged, setMarkDamaged] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [takeMode, setTakeMode] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [takeError, setTakeError] = useState<string | null>(null);
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<{ items: BranchCard[] }>('/api/v1/branches?limit=100') });
  const chosen = desk.activeBranchId || desk.branchId || branches.data?.items[0]?.id || '';
  const stock = useQuery({
    queryKey: ['stock', chosen],
    enabled: Boolean(chosen),
    queryFn: () => api<{ items: Balance[] }>(`/api/v1/inventory/balances?branchId=${chosen}`),
  });
  const products = useQuery({
    queryKey: ['products', 'all'],
    queryFn: () => api<{ items: ProductRow[] }>('/api/v1/products?limit=100'),
  });
  const locations = useQuery({
    queryKey: ['locations', chosen],
    enabled: Boolean(chosen),
    queryFn: () => api<{ items: Array<{ id: string; name: string }> }>(`/api/v1/locations?branchId=${chosen}&limit=100`),
  });
  const movements = useQuery({
    queryKey: ['movements', chosen],
    enabled: Boolean(chosen),
    queryFn: () => api<{ items: Movement[] }>(`/api/v1/inventory/movements?branchId=${chosen}`),
  });
  const names = new Map<string, { name: string; sku: string }>();
  for (const product of products.data?.items ?? []) {
    for (const item of product.stockItems) names.set(item.id, { name: product.name, sku: item.sku });
  }
  const locationName = new Map((locations.data?.items ?? []).map((location) => [location.id, location.name]));
  const rows = (stock.data?.items ?? []).filter((row) => {
    const label = `${names.get(row.stockItemId)?.name ?? ''} ${names.get(row.stockItemId)?.sku ?? ''}`.toLowerCase();
    if (find && !label.includes(find.toLowerCase())) return false;
    if (onlyLow && row.available > 5) return false;
    return true;
  });
  const onHand = rows.reduce((sum, row) => sum + row.onHand, 0);
  const available = rows.reduce((sum, row) => sum + row.available, 0);
  const transit = rows.reduce((sum, row) => sum + row.inTransit, 0);
  const damaged = rows.reduce((sum, row) => sum + row.damaged, 0);
  const low = rows.filter((row) => row.available <= 5).slice(0, 6);
  const locationOptions = locations.data?.items ?? [];

  useEffect(() => {
    if (!locationId && locationOptions.length === 1) setLocationId(locationOptions[0]!.id);
    if (!stockItemId && rows.length === 1) setStockItemId(rows[0]!.stockItemId);
  }, [locationOptions, locationId, rows, stockItemId]);

  const adjust = useMutation({
    mutationFn: () => api('/api/v1/ops/adjustments', {
      method: 'POST',
      body: JSON.stringify({
        locationId: locationId || rows[0]?.locationId,
        stockItemId: stockItemId || rows[0]?.stockItemId,
        qtyChange: Number(qtyChange),
        reason,
        damaged: markDamaged,
      }),
    }),
    onSuccess: async () => {
      setAdjustError(null);
      setQtyChange('');
      await client.invalidateQueries();
    },
    onError: (err) => setAdjustError(err instanceof ApiError ? err.message : 'The adjustment was not saved.'),
  });

  const stockTake = useMutation({
    mutationFn: () => {
      const takeLocation = locationId || rows[0]?.locationId;
      if (!takeLocation) throw new ApiError('VALIDATION', 'Choose a location for the stock take.', 400);
      const lines = rows
        .filter((row) => row.locationId === takeLocation && counts[row.stockItemId] !== undefined && counts[row.stockItemId] !== '')
        .map((row) => ({ stockItemId: row.stockItemId, countedQty: Number(counts[row.stockItemId]) }));
      if (lines.length === 0) throw new ApiError('VALIDATION', 'Enter at least one counted quantity.', 400);
      return api('/api/v1/ops/stock-take', {
        method: 'POST',
        body: JSON.stringify({ locationId: takeLocation, reason: 'Stock take', lines }),
      });
    },
    onSuccess: async () => {
      setTakeError(null);
      setCounts({});
      setTakeMode(false);
      await client.invalidateQueries();
    },
    onError: (err) => setTakeError(err instanceof ApiError ? err.message : 'Stock take failed.'),
  });

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle="On hand, available, transit and damaged — from the stock ledger."
        image="/dsm-hero-stock.jpg"
        action={
          <select
            className="rounded-[10px] border border-line bg-white px-3 py-2 text-sm font-semibold text-ink"
            value={chosen}
            onChange={(event) => desk.setBranchId(event.target.value)}
          >
            {branches.data?.items.map((branch) => (
              <option key={branch.id} value={branch.id}>{branch.name}</option>
            ))}
          </select>
        }
        tabs={<ModuleTabs set="catalog" />}
      />
      {can(user, 'inventory.adjustment.create') ? (
        <div className="surface mb-4 flex flex-wrap items-end gap-2 p-3">
          <label className="text-sm">Item
            <select className="mt-1 block rounded-lg border border-line px-2 py-2" value={stockItemId} onChange={(event) => setStockItemId(event.target.value)}>
              <option value="">Choose</option>
              {rows.map((row) => <option key={row.id} value={row.stockItemId}>{names.get(row.stockItemId)?.sku ?? row.stockItemId}</option>)}
            </select>
          </label>
          <label className="text-sm">Location
            <select className="mt-1 block rounded-lg border border-line px-2 py-2" value={locationId} onChange={(event) => setLocationId(event.target.value)}>
              <option value="">Choose</option>
              {locationOptions.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </select>
          </label>
          <label className="text-sm">Qty {markDamaged ? 'damaged' : '+ or −'}
            <input className="mt-1 block w-24 rounded-lg border border-line px-2 py-2" value={qtyChange} onChange={(event) => setQtyChange(event.target.value)} />
          </label>
          <label className="text-sm">Reason
            <input className="mt-1 block rounded-lg border border-line px-2 py-2" value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={markDamaged} onChange={(event) => setMarkDamaged(event.target.checked)} /> Mark damaged</label>
          <Button variant="orange" onClick={() => adjust.mutate()} disabled={adjust.isPending || !qtyChange}>Save adjustment</Button>
          {can(user, 'inventory.count.manage') ? (
            <Button variant="ghost" onClick={() => { setTakeMode(!takeMode); setTakeError(null); }}>
              {takeMode ? 'Close stock take' : 'Stock take'}
            </Button>
          ) : null}
          {adjustError ? <p className="w-full text-sm text-red-700">{adjustError}</p> : null}
        </div>
      ) : null}
      {takeMode ? (
        <div className="surface mb-4 space-y-3 p-4">
          <p className="font-semibold">Stock take — enter counted qty for the selected location, then post adjustments.</p>
          <select className="rounded-lg border border-line px-2 py-2 text-sm" value={locationId} onChange={(event) => setLocationId(event.target.value)}>
            <option value="">Choose location</option>
            {locationOptions.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
          </select>
          <div className="max-h-64 space-y-2 overflow-auto">
            {rows.filter((row) => !locationId || row.locationId === locationId).map((row) => (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-sm">
                <span>{names.get(row.stockItemId)?.sku ?? row.stockItemId} · on hand {row.onHand}</span>
                <input
                  className="w-24 rounded-lg border border-line px-2 py-1"
                  placeholder="Counted"
                  value={counts[row.stockItemId] ?? ''}
                  onChange={(event) => setCounts({ ...counts, [row.stockItemId]: event.target.value })}
                />
              </div>
            ))}
          </div>
          <Button variant="orange" onClick={() => stockTake.mutate()} disabled={stockTake.isPending}>Post stock take</Button>
          {takeError ? <p className="text-sm text-red-700">{takeError}</p> : null}
        </div>
      ) : null}
      <KpiGrid>
        <KpiCard tone="navy" icon={<Boxes size={18} />} label="On hand" value={String(onHand)} hint="Physical units" />
        <KpiCard tone="emerald" icon={<PackageCheck size={18} />} label="Available" value={String(available)} hint="Can be sold" />
        <KpiCard tone="sky" icon={<Truck size={18} />} label="In transit" value={String(transit)} hint="Between locations" />
        <KpiCard tone="rose" icon={<AlertTriangle size={18} />} label="Damaged" value={String(damaged)} hint="Not for sale" />
      </KpiGrid>
      <FilterBar>
        <input className="min-w-[220px] flex-1 px-3 text-sm" placeholder="Filter by product or SKU" value={find} onChange={(event) => setFind(event.target.value)} />
        <FilterChip active={!onlyLow} onClick={() => setOnlyLow(false)}>All stock</FilterChip>
        <FilterChip active={onlyLow} onClick={() => setOnlyLow(true)} tone="orange">Low only</FilterChip>
      </FilterBar>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <DataTable
          columns={['Product', 'SKU', 'Location', { label: 'On hand', align: 'right' }, { label: 'Available', align: 'right' }, 'Status']}
          toolbar={<p className="font-semibold">Stock list · {rows.length} rows</p>}
          empty={stock.data && rows.length === 0 ? <EmptyState title="No stock rows" body="Receive goods or clear the filter to see balances." /> : null}
        >
          {rows.map((row) => {
            const meta = names.get(row.stockItemId);
            const status = row.available <= 0 ? 'Out' : row.available <= 5 ? 'Low' : 'In stock';
            const tone = status === 'Out' ? 'bg-rose-50 text-rose-700' : status === 'Low' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700';
            return (
              <tr key={row.id}>
                <Td className="font-semibold">{meta?.name ?? 'Item'}</Td>
                <Td mono>{meta?.sku}</Td>
                <Td>{locationName.get(row.locationId) ?? '—'}</Td>
                <Td align="right" className="tabular-nums">{row.onHand}</Td>
                <Td align="right" className="font-semibold tabular-nums">{row.available}</Td>
                <Td><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{status}</span></Td>
              </tr>
            );
          })}
        </DataTable>
        <div className="space-y-4">
          <aside className="surface overflow-hidden">
            <div className="border-b border-line bg-rose-50 px-4 py-3">
              <p className="font-semibold text-rose-900">Low stock</p>
            </div>
            <ul className="space-y-0 p-2">
              {low.map((row) => (
                <li key={row.id} className="flex items-center justify-between rounded-lg px-2 py-2 text-sm hover:bg-rose-50/60">
                  <span>{names.get(row.stockItemId)?.name ?? 'Item'}</span>
                  <span className="font-bold text-rose-600">{row.available}</span>
                </li>
              ))}
              {low.length === 0 ? <li className="px-2 py-4 text-sm text-mute">No location is at 5 or below.</li> : null}
            </ul>
          </aside>
          <aside className="surface p-4">
            <p className="font-semibold">Recent movements</p>
            <ul className="mt-2 space-y-2">
              {(movements.data?.items ?? []).map((move) => (
                <li key={move.id} className="text-sm">
                  <p className="font-medium">{names.get(move.stockItemId)?.sku ?? 'SKU'} · {move.qtyChange > 0 ? '+' : ''}{move.qtyChange}</p>
                  <p className="text-xs text-mute">{labelOf(move.movementType)} {move.refNumber}</p>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      </div>
    </div>
  );
}
