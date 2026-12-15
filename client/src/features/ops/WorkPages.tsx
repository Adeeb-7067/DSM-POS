import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CircleDot,
  FileText,
  Package,
  Receipt,
  Search,
  Shield,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { useDesk } from '../../app/Layout';
import { Button } from '../../components/Button';
import { DataTable, Td } from '../../components/DataTable';
import { Modal } from '../../components/Modal';
import { MoneyText } from '../../components/MoneyText';
import { ModuleTabs } from '../../components/ModuleTabs';
import { PageHeader } from '../../components/PageHeader';
import { FilterBar, FilterChip, KpiCard, KpiGrid, Surface } from '../../components/Surface';
import { ApiError, api } from '../../lib/api';
import { can } from '../../lib/permissions';
import { parseInrToPaise } from '@shared';

interface ProductRow {
  name: string;
  stockItems: Array<{ id: string; sku: string; sellingPricePaise: number }>;
}

function useCatalog() {
  return useQuery({
    queryKey: ['products', 'all'],
    queryFn: () => api<{ items: ProductRow[] }>('/api/v1/products?limit=100'),
  });
}

function itemOptions(products: ProductRow[] | undefined) {
  return (products ?? []).flatMap((product) => product.stockItems.map((item) => ({ id: item.id, label: `${product.name} · ${item.sku}` })));
}

export function PurchasesPage() {
  const client = useQueryClient();
  const desk = useDesk();
  const products = useCatalog();
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => api<{ items: Array<{ id: string; name: string; gstin: string }> }>('/api/v1/ops/suppliers') });
  const receipts = useQuery({ queryKey: ['receipts'], queryFn: () => api<{ items: Array<{ id: string; number: string; supplierName: string; totalPaise: number; serialCodes?: string[] }> }>('/api/v1/ops/receipts') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<{ items: Array<{ id: string }> }>('/api/v1/branches?limit=20') });
  const branchId = desk.activeBranchId || desk.branchId || branches.data?.items[0]?.id || '';
  const locations = useQuery({
    queryKey: ['locations', branchId],
    enabled: Boolean(branchId),
    queryFn: () => api<{ items: Array<{ id: string; name: string; receivable: boolean }> }>(`/api/v1/locations?branchId=${branchId}&limit=20`),
  });
  const [supplierName, setSupplierName] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [stockItemId, setStockItemId] = useState('');
  const [qty, setQty] = useState('1');
  const [cost, setCost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState('');
  const options = itemOptions(products.data?.items);
  const receivable = locations.data?.items.filter((location) => location.receivable) ?? [];
  const shown = (receipts.data?.items ?? []).filter((row) => `${row.number} ${row.supplierName}`.toLowerCase().includes(find.toLowerCase()));

  useEffect(() => {
    if (!locationId && receivable.length === 1) setLocationId(receivable[0]!.id);
    if (!supplierId && suppliers.data?.items.length === 1) setSupplierId(suppliers.data.items[0]!.id);
    if (!stockItemId && options.length === 1) setStockItemId(options[0]!.id);
  }, [locationId, receivable, supplierId, suppliers.data?.items, stockItemId, options]);

  const addSupplier = useMutation({
    mutationFn: () => api<{ id: string }>('/api/v1/ops/suppliers', { method: 'POST', body: JSON.stringify({ name: supplierName }) }),
    onSuccess: async (row) => {
      setSupplierId(row.id);
      setSupplierName('');
      await client.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save the supplier.'),
  });

  const receive = useMutation({
    mutationFn: async () => {
      const unitCostPaise = parseInrToPaise(cost);
      if (unitCostPaise == null) throw new ApiError('VALIDATION', 'Enter the purchase cost in rupees.', 400);
      return api('/api/v1/ops/receipts', {
        method: 'POST',
        body: JSON.stringify({
          locationId: locationId || receivable[0]?.id,
          supplierId: supplierId || suppliers.data?.items[0]?.id,
          lines: [{ stockItemId: stockItemId || options[0]?.id, qty: Number(qty), unitCostPaise }],
        }),
      });
    },
    onSuccess: async () => {
      setError(null);
      setOpen(false);
      await client.invalidateQueries();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not receive the goods.'),
  });

  const receiptItems = receipts.data?.items ?? [];
  const receiptTotal = receiptItems.reduce((sum, row) => sum + row.totalPaise, 0);
  return (
    <div>
      <PageHeader title="Purchases" subtitle="Receive goods into stock. Cost updates the weighted average, and the supplier is credited." action={<Button variant="orange" onClick={() => setOpen(true)}>Receive goods</Button>} tabs={<ModuleTabs set="purchase" />} />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Receipt size={18} />} label="Receipts" value={String(receiptItems.length)} hint="Goods received" />
        <KpiCard tone="orange" icon={<Banknote size={18} />} label="Spend" value={<MoneyText paise={receiptTotal} />} hint="Listed totals" />
        <KpiCard tone="sky" icon={<Users size={18} />} label="Suppliers" value={String(suppliers.data?.items.length ?? 0)} hint="On file" />
        <KpiCard tone="emerald" icon={<Package size={18} />} label="Showing" value={String(shown.length)} hint={find ? 'Filtered receipts' : 'All receipts'} />
      </KpiGrid>
      <FilterBar>
        <input className="min-w-[240px] flex-1 px-3 text-sm" placeholder="Filter receipts by number or supplier" value={find} onChange={(event) => setFind(event.target.value)} />
        <span className="rounded-full bg-orange/10 px-3 py-1 text-xs font-bold text-orangeDark">{shown.length} receipts</span>
      </FilterBar>
      {open ? (
      <Modal title="Receive goods" onClose={() => setOpen(false)}>
      <div className="grid gap-3">
        <label className="text-sm font-medium">
          New supplier
          <div className="mt-1 flex gap-2">
            <input className="w-full rounded-lg border border-line px-3 py-2" value={supplierName} onChange={(event) => setSupplierName(event.target.value)} />
            <Button type="button" onClick={() => addSupplier.mutate()} disabled={supplierName.trim().length < 2}>Add</Button>
          </div>
        </label>
        <label className="text-sm font-medium">
          Supplier
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
            <option value="">Choose</option>
            {suppliers.data?.items.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">
          Receive into
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={locationId} onChange={(event) => setLocationId(event.target.value)}>
            <option value="">Choose</option>
            {receivable.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">
          Item
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={stockItemId} onChange={(event) => setStockItemId(event.target.value)}>
            <option value="">Choose</option>
            {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Quantity<input className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={qty} onChange={(event) => setQty(event.target.value)} /></label>
        <label className="text-sm font-medium">Cost per unit, before GST (₹)<input className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={cost} onChange={(event) => setCost(event.target.value)} /></label>
        {error ? <p className="text-sm text-red-700 md:col-span-2">{error}</p> : null}
        <Button variant="orange" onClick={() => receive.mutate()} disabled={receive.isPending}>Receive stock</Button>
      </div>
      </Modal>
      ) : null}
      <DataTable
        columns={['Receipt', 'Supplier', { label: 'Total', align: 'right' }]}
        empty={receipts.data && shown.length === 0 ? <p className="px-4 py-6 text-sm text-mute">No goods received yet.</p> : null}
      >
        {shown.map((row) => (
          <tr key={row.id}>
            <Td className="font-semibold">{row.number}{row.serialCodes?.length ? <span className="mt-1 block font-mono text-xs font-normal text-ink/60">{row.serialCodes.join(', ')}</span> : null}</Td>
            <Td>{row.supplierName}</Td>
            <Td align="right"><MoneyText paise={row.totalPaise} /></Td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}

export function TransfersPage() {
  const client = useQueryClient();
  const products = useCatalog();
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<{ items: Array<{ id: string; name: string }> }>('/api/v1/branches?limit=20') });
  const [fromBranch, setFromBranch] = useState('');
  const [toBranch, setToBranch] = useState('');
  const fromId = fromBranch || branches.data?.items[0]?.id || '';
  const toId = toBranch || branches.data?.items[1]?.id || branches.data?.items[0]?.id || '';
  const fromLocs = useQuery({ queryKey: ['locations', fromId], enabled: Boolean(fromId), queryFn: () => api<{ items: Array<{ id: string; name: string }> }>(`/api/v1/locations?branchId=${fromId}&limit=20`) });
  const toLocs = useQuery({ queryKey: ['locations', toId], enabled: Boolean(toId), queryFn: () => api<{ items: Array<{ id: string; name: string }> }>(`/api/v1/locations?branchId=${toId}&limit=20`) });
  const transfers = useQuery({ queryKey: ['transfers'], queryFn: () => api<{ items: Array<{ id: string; number: string; fromName: string; toName: string; status: string; lines: Array<{ sku: string; qty: number }> }> }>('/api/v1/ops/transfers') });
  const [fromLocationId, setFromLocationId] = useState('');
  const [toLocationId, setToLocationId] = useState('');
  const [stockItemId, setStockItemId] = useState('');
  const [qty, setQty] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('all');
  const options = itemOptions(products.data?.items);
  const shownTransfers = (transfers.data?.items ?? []).filter((row) => status === 'all' || row.status === status);

  const send = useMutation({
    mutationFn: () => api('/api/v1/ops/transfers', {
      method: 'POST',
      body: JSON.stringify({
        fromLocationId: fromLocationId || fromLocs.data?.items[0]?.id,
        toLocationId: toLocationId || toLocs.data?.items[0]?.id,
        lines: [{ stockItemId: stockItemId || options[0]?.id, qty: Number(qty) }],
      }),
    }),
    onSuccess: async () => { setError(null); setOpen(false); await client.invalidateQueries({ queryKey: ['transfers'] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not send the transfer.'),
  });
  const receive = useMutation({
    mutationFn: (id: string) => api(`/api/v1/ops/transfers/${id}/receive`, { method: 'POST' }),
    onSuccess: async () => { setError(null); await client.invalidateQueries(); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not receive the transfer.'),
  });

  const transferItems = transfers.data?.items ?? [];
  const inTransit = transferItems.filter((row) => row.status === 'in_transit').length;
  const receivedCount = transferItems.filter((row) => row.status === 'received').length;
  return (
    <div>
      <PageHeader title="Stock transfers" subtitle="Send stock to another counter or branch. It stays in transit until the destination receives it." action={<Button variant="orange" onClick={() => setOpen(true)}>New transfer</Button>} tabs={<ModuleTabs set="purchase" />} />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Truck size={18} />} label="Transfers" value={String(transferItems.length)} hint="All movements" />
        <KpiCard tone="amber" icon={<CircleDot size={18} />} label="In transit" value={String(inTransit)} hint="Awaiting receive" />
        <KpiCard tone="emerald" icon={<CheckCircle2 size={18} />} label="Received" value={String(receivedCount)} hint="Completed" />
        <KpiCard tone="sky" icon={<Package size={18} />} label="Showing" value={String(shownTransfers.length)} hint={status === 'all' ? 'Full list' : 'Filtered'} />
      </KpiGrid>
      <FilterBar>
        <FilterChip active={status === 'all'} onClick={() => setStatus('all')}>All</FilterChip>
        <FilterChip active={status === 'in_transit'} onClick={() => setStatus('in_transit')} tone="orange">In transit</FilterChip>
        <FilterChip active={status === 'received'} onClick={() => setStatus('received')}>Received</FilterChip>
      </FilterBar>
      {open ? (
      <Modal title="New transfer" onClose={() => setOpen(false)}>
      <div className="grid gap-3">
        <label className="text-sm font-medium">From branch
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={fromId} onChange={(event) => setFromBranch(event.target.value)}>
            {branches.data?.items.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">From location
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={fromLocationId} onChange={(event) => setFromLocationId(event.target.value)}>
            <option value="">Choose</option>
            {fromLocs.data?.items.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">To branch
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={toId} onChange={(event) => setToBranch(event.target.value)}>
            {branches.data?.items.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">To location
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={toLocationId} onChange={(event) => setToLocationId(event.target.value)}>
            <option value="">Choose</option>
            {toLocs.data?.items.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Item
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={stockItemId} onChange={(event) => setStockItemId(event.target.value)}>
            <option value="">Choose</option>
            {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Quantity<input className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={qty} onChange={(event) => setQty(event.target.value)} /></label>
        {error ? <p className="text-sm text-red-700 md:col-span-3">{error}</p> : null}
        <Button variant="orange" onClick={() => send.mutate()} disabled={send.isPending}>Dispatch</Button>
      </div>
      </Modal>
      ) : null}
      <DataTable columns={['Number', 'Route', 'Status', { label: 'Action', align: 'right' }]}>
        {shownTransfers.map((row) => (
          <tr key={row.id}>
            <Td className="font-semibold">{row.number}</Td>
            <Td>
              {row.fromName} → {row.toName}
              <div className="text-xs text-mute">{row.lines.map((line) => `${line.sku} × ${line.qty}`).join(', ')}</div>
            </Td>
            <Td>
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${row.status === 'in_transit' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                {row.status === 'in_transit' ? 'In transit' : 'Received'}
              </span>
            </Td>
            <Td align="right">{row.status === 'in_transit' ? <Button variant="ghost" onClick={() => receive.mutate(row.id)}>Receive</Button> : null}</Td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}

export function ReportsPage() {
  const client = useQueryClient();
  const sales = useQuery({ queryKey: ['report-sales'], queryFn: () => api<{ days: Array<{ day: string; bills: number; totalPaise: number; taxPaise: number }>; gst: Array<{ rate: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number }>; dues: Array<{ id: string; number: string; customerName: string; balancePaise: number }>; returns: Array<{ number: string; invoiceNumber: string; totalPaise: number }>; salesPaise: number; returnPaise: number; duePaise: number }>('/api/v1/ops/reports/sales') });
  const stock = useQuery({ queryKey: ['report-stock'], queryFn: () => api<{ valuePaise: number; items: Array<{ sku: string; name: string; available: number; valuePaise: number; reorder: boolean; reorderQty: number }> }>('/api/v1/ops/reports/stock') });
  const [find, setFind] = useState('');
  const [tab, setTab] = useState<'sales' | 'dues' | 'stock' | 'gst'>('sales');
  function download(kind: 'sales' | 'dues' | 'reorder') {
    let rows: string[][];
    if (kind === 'sales') {
      rows = [['Day', 'Bills', 'Sales paise', 'Tax paise'], ...(sales.data?.days ?? []).map((row) => [row.day, String(row.bills), String(row.totalPaise), String(row.taxPaise)])];
    } else if (kind === 'dues') {
      rows = [['Invoice', 'Customer', 'Balance paise'], ...(sales.data?.dues ?? []).map((row) => [row.number, row.customerName, String(row.balancePaise)])];
    } else {
      rows = [['SKU', 'Name', 'Available', 'Reorder qty', 'Value paise'], ...(stock.data?.items ?? []).filter((row) => row.reorder).map((row) => [row.sku, row.name, String(row.available), String(row.reorderQty), String(row.valuePaise)])];
    }
    const blob = new Blob([rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${kind}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  const reorderItems = (stock.data?.items ?? []).filter((row) => row.reorder);
  const dues = (sales.data?.dues ?? []).filter((row) => `${row.number} ${row.customerName}`.toLowerCase().includes(find.toLowerCase()));
  const q = find.trim().toLowerCase();
  return (
    <div className="page-enter">
      <PageHeader
        title="Reports"
        subtitle="Sales, GST, dues, returns, and stock that needs a reorder — then act from the same screen."
        action={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { void sales.refetch(); void stock.refetch(); }}>Refresh</Button>
            <Button variant="orange" onClick={() => download(tab === 'dues' ? 'dues' : tab === 'stock' ? 'reorder' : 'sales')}>
              Export CSV
            </Button>
          </div>
        }
      />
      <KpiGrid>
        <KpiCard tone="orange" icon={<Banknote size={18} />} label="Sales" value={<MoneyText paise={sales.data?.salesPaise ?? 0} />} hint="Report period" />
        <KpiCard tone="rose" icon={<Receipt size={18} />} label="Returns" value={<MoneyText paise={sales.data?.returnPaise ?? 0} />} hint="Credit notes" />
        <KpiCard tone="amber" icon={<Wallet size={18} />} label="Still due" value={<MoneyText paise={sales.data?.duePaise ?? 0} />} hint={`${sales.data?.dues.length ?? 0} invoices`} />
        <KpiCard tone="sky" icon={<AlertTriangle size={18} />} label="Reorder" value={String(reorderItems.length)} hint="SKUs below min" />
      </KpiGrid>
      <nav aria-label="Report views" className="no-scrollbar mb-4 flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1.5 shadow-sm">
        {([
          { id: 'sales', label: 'Sales by day' },
          { id: 'dues', label: 'Collect dues' },
          { id: 'stock', label: 'Reorder stock' },
          { id: 'gst', label: 'GST summary' },
        ] as const).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px] font-semibold transition ${
              tab === item.id ? 'bg-orange text-white shadow-[0_6px_14px_rgba(249,115,22,0.28)]' : 'text-mute hover:bg-slate-50 hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <FilterBar>
        <input className="min-w-[240px] flex-1 px-3 text-sm" placeholder="Filter days, customers, or stock" value={find} onChange={(event) => setFind(event.target.value)} />
        {tab === 'dues' ? <Link className="rounded-full bg-orange/10 px-3 py-1 text-xs font-bold text-orangeDark" to="/customers">Open customers</Link> : null}
        {tab === 'stock' ? <Link className="rounded-full bg-orange/10 px-3 py-1 text-xs font-bold text-orangeDark" to="/purchases">Create purchase</Link> : null}
        <button type="button" className="text-xs font-bold text-mute" onClick={() => void client.invalidateQueries({ queryKey: ['report-sales'] })}>Reload sales</button>
      </FilterBar>
      {tab === 'sales' ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="Sales by day">
            {(sales.data?.days ?? []).filter((row) => !q || row.day.includes(q)).map((row) => (
              <p key={row.day} className="flex justify-between border-t border-line py-2 text-sm"><span>{row.day} · {row.bills} bills</span><MoneyText paise={row.totalPaise} /></p>
            ))}
            {sales.data && sales.data.days.length === 0 ? <p className="py-3 text-sm text-mute">No sales in this list yet.</p> : null}
          </Panel>
          <Panel title="Returns">
            {(sales.data?.returns ?? []).map((row) => (
              <p key={row.number} className="flex justify-between border-t border-line py-2 text-sm"><span>{row.number} · bill {row.invoiceNumber}</span><MoneyText paise={row.totalPaise} /></p>
            ))}
            {sales.data && (sales.data.returns?.length ?? 0) === 0 ? <p className="py-3 text-sm text-mute">No returns yet.</p> : null}
          </Panel>
        </div>
      ) : null}
      {tab === 'dues' ? (
        <Surface>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">Outstanding invoices — open one to collect</p>
            <Button variant="orange" onClick={() => download('dues')}>Export dues</Button>
          </div>
          {dues.length === 0 ? <p className="py-6 text-sm text-mute">Nothing is outstanding.</p> : null}
          {dues.map((row) => (
            <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-3 text-sm">
              <div>
                <Link className="font-semibold text-orange" to={`/invoices/${row.id}`}>{row.number}</Link>
                <p className="text-mute">{row.customerName}</p>
              </div>
              <div className="flex items-center gap-3">
                <MoneyText paise={row.balancePaise} />
                <Link className="font-semibold text-orange" to={`/invoices/${row.id}`}>Collect</Link>
              </div>
            </div>
          ))}
        </Surface>
      ) : null}
      {tab === 'stock' ? (
        <Surface>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">On-hand value <MoneyText paise={stock.data?.valuePaise ?? 0} /> · {reorderItems.length} need reorder</p>
            <Link to="/purchases"><Button variant="orange">Start purchase order</Button></Link>
          </div>
          {reorderItems.filter((row) => !q || `${row.name} ${row.sku}`.toLowerCase().includes(q)).slice(0, 40).map((row) => (
            <div key={row.sku} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-3 text-sm">
              <div>
                <p className="font-semibold">{row.name}</p>
                <p className="text-mute">{row.sku}</p>
              </div>
              <div className="text-right">
                <p className="font-bold text-orangeDark">{row.available} left · order {row.reorderQty}</p>
                <Link className="text-xs font-semibold text-orange" to="/stock">View stock</Link>
              </div>
            </div>
          ))}
          {reorderItems.length === 0 ? <p className="py-6 text-sm text-mute">No SKUs are below reorder level.</p> : null}
        </Surface>
      ) : null}
      {tab === 'gst' ? (
        <Panel title="GST by rate">
          {(sales.data?.gst ?? []).map((row) => (
            <div key={row.rate} className="border-t border-line py-2 text-sm">
              <p>{row.rate}% · taxable <MoneyText paise={row.taxablePaise} /></p>
              <p className="text-mute">CGST <MoneyText paise={row.cgstPaise} /> · SGST <MoneyText paise={row.sgstPaise} /> · IGST <MoneyText paise={row.igstPaise} /></p>
            </div>
          ))}
          {sales.data && sales.data.gst.length === 0 ? <p className="py-3 text-sm text-mute">No GST lines yet.</p> : null}
          <div className="mt-3 border-t border-line pt-3">
            <Link className="text-sm font-semibold text-orange" to="/statements">Open statements (product / customer / tax CSV)</Link>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

/** Same screen as Accounts — journals, trial balance, and money records. */
export { BooksDeskPage as BooksPage } from '../desk/DeskPages';

interface StaffUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  status: 'active' | 'suspended' | string;
  version: number;
  roles: Array<{ id: string; name: string }>;
}

export function StaffPage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const canManage = can(user, 'user.user.manage');
  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => api<{ items: StaffUser[] }>('/api/v1/users?limit=100'),
  });
  const roles = useQuery({
    queryKey: ['roles'],
    enabled: can(user, 'user.role.view') || canManage,
    queryFn: () => api<{ items: Array<{ id: string; name: string; permissions: string[] }> }>('/api/v1/roles'),
  });
  const [openRole, setOpenRole] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [find, setFind] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [roleId, setRoleId] = useState('');

  const staff = users.data?.items ?? [];
  const activeStaff = staff.filter((row) => row.status === 'active').length;
  const roleOptions = roles.data?.items ?? [];

  const create = useMutation({
    mutationFn: () =>
      api('/api/v1/users', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          password,
          ...(pin.trim() ? { pin: pin.trim() } : {}),
          roleIds: [roleId],
          scope: { type: 'all' },
        }),
      }),
    onSuccess: async () => {
      setInviteOpen(false);
      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setPin('');
      setRoleId('');
      setError(null);
      await client.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create this user.'),
  });

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      api(`/api/v1/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: async () => {
      setError(null);
      await client.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not update this user.'),
  });

  const shown = staff.filter((row) => {
    if (statusFilter !== 'all' && row.status !== statusFilter) return false;
    if (!find.trim()) return true;
    const hay = `${row.name} ${row.email} ${row.roles.map((role) => role.name).join(' ')}`.toLowerCase();
    return hay.includes(find.trim().toLowerCase());
  });

  return (
    <div className="page-enter">
      <PageHeader
        title="Staff"
        subtitle="Invite people to sign in, assign a role, and suspend access when someone leaves."
        action={
          canManage ? (
            <Button
              variant="orange"
              onClick={() => {
                setError(null);
                setRoleId(roleOptions[0]?.id ?? '');
                setInviteOpen(true);
              }}
            >
              Invite staff
            </Button>
          ) : undefined
        }
      />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Users size={18} />} label="People" value={String(staff.length)} hint="User accounts" />
        <KpiCard tone="emerald" icon={<CheckCircle2 size={18} />} label="Active" value={String(activeStaff)} hint="Can sign in" />
        <KpiCard tone="rose" icon={<Shield size={18} />} label="Suspended" value={String(staff.length - activeStaff)} hint="Blocked login" />
        <KpiCard tone="sky" icon={<FileText size={18} />} label="Roles" value={String(roleOptions.length)} hint="Permission sets" />
      </KpiGrid>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      <FilterBar>
        <input className="min-w-[220px] flex-1 px-3 text-sm" placeholder="Filter by name, email, or role" value={find} onChange={(event) => setFind(event.target.value)} />
        <FilterChip active={statusFilter === 'all'} onClick={() => setStatusFilter('all')}>All</FilterChip>
        <FilterChip active={statusFilter === 'active'} onClick={() => setStatusFilter('active')} tone="orange">Active</FilterChip>
        <FilterChip active={statusFilter === 'suspended'} onClick={() => setStatusFilter('suspended')}>Suspended</FilterChip>
      </FilterBar>
      <DataTable
        columns={['Name', 'Email', 'Role', 'Status', 'Actions']}
        empty={users.data && shown.length === 0 ? <p className="px-4 py-8 text-sm text-mute">No staff match this filter.</p> : null}
      >
        {shown.map((row) => (
          <tr key={row.id}>
            <Td className="font-semibold">{row.name}</Td>
            <Td>{row.email}</Td>
            <Td>
              {canManage && roleOptions.length > 0 ? (
                <select
                  className="max-w-[160px] rounded-[10px] border border-line px-2 py-1 text-sm"
                  value={row.roles[0]?.id ?? ''}
                  disabled={patch.isPending}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (!next || next === row.roles[0]?.id) return;
                    patch.mutate({ id: row.id, body: { version: row.version, roleIds: [next] } });
                  }}
                >
                  {roleOptions.map((role) => (
                    <option key={role.id} value={role.id}>{role.name}</option>
                  ))}
                </select>
              ) : (
                row.roles.map((role) => role.name).join(', ') || '—'
              )}
            </Td>
            <Td className="capitalize">{row.status}</Td>
            <Td>
              {canManage && row.id !== user?.id ? (
                <button
                  type="button"
                  className="text-sm font-semibold text-orange"
                  disabled={patch.isPending}
                  onClick={() =>
                    patch.mutate({
                      id: row.id,
                      body: { version: row.version, status: row.status === 'active' ? 'suspended' : 'active' },
                    })
                  }
                >
                  {row.status === 'active' ? 'Suspend' : 'Reactivate'}
                </button>
              ) : (
                <span className="text-sm text-mute">—</span>
              )}
            </Td>
          </tr>
        ))}
      </DataTable>
      {can(user, 'user.role.view') ? (
        <Surface className="mt-4" padded={false}>
          <p className="border-b border-line px-4 py-3 font-semibold">Roles and permissions</p>
          {roleOptions.map((role) => (
            <div key={role.id} className="border-t border-line px-4 py-2">
              <button type="button" className="flex w-full items-center justify-between text-left text-sm font-semibold" onClick={() => setOpenRole(openRole === role.id ? null : role.id)}>
                <span>{role.name}</span>
                <span className="font-normal text-mute">{role.permissions.length} permissions</span>
              </button>
              {openRole === role.id ? <p className="mt-1 text-xs leading-5 text-mute">{role.permissions.join(' · ')}</p> : null}
            </div>
          ))}
        </Surface>
      ) : null}
      {inviteOpen ? (
        <Modal title="Invite staff" onClose={() => setInviteOpen(false)}>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!roleId) {
                setError('Choose a role.');
                return;
              }
              create.mutate();
            }}
          >
            <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder="Full name" value={name} onChange={(event) => setName(event.target.value)} required />
            <input className="rounded-[10px] border border-line px-3 py-2 text-sm" type="email" placeholder="Email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder="Phone (optional)" value={phone} onChange={(event) => setPhone(event.target.value)} />
            <input className="rounded-[10px] border border-line px-3 py-2 text-sm" type="password" placeholder="Temporary password (8+ with a letter and number)" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} />
            <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder="POS PIN 4–6 digits (optional)" value={pin} onChange={(event) => setPin(event.target.value)} />
            <select className="rounded-[10px] border border-line px-3 py-2 text-sm" value={roleId} onChange={(event) => setRoleId(event.target.value)} required>
              <option value="">Choose role</option>
              {roleOptions.map((role) => (
                <option key={role.id} value={role.id}>{role.name}</option>
              ))}
            </select>
            {error ? <p className="text-sm text-red-700">{error}</p> : null}
            <Button type="submit" variant="orange" disabled={create.isPending}>{create.isPending ? 'Creating…' : 'Create login'}</Button>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

export function InvoiceDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const path = can(user, 'sales.invoice.view') ? `/api/v1/sales/invoices/${id}` : `/api/v1/pos/invoices/${id}`;
  const invoice = useQuery({
    queryKey: ['invoice', id],
    enabled: Boolean(id),
    queryFn: () => api<{
      id: string; number: string; branchName: string; gstin: string; customerName: string; customerPhone: string; customerGstin: string;
      lines: Array<{ stockItemId: string; name: string; sku: string; hsn: string; qty: number; returnedQty?: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; lineTotalPaise: number; gstRate: number }>;
      taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; roundOffPaise: number; totalPaise: number; balancePaise: number; status: string; createdAt?: string;
    }>(path),
  });
  const [reason, setReason] = useState('Customer return');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [collect, setCollect] = useState('');
  const [collectMethod, setCollectMethod] = useState<'cash' | 'upi' | 'card'>('cash');
  const [error, setError] = useState<string | null>(null);
  const data = invoice.data;

  const doReturn = useMutation({
    mutationFn: () => api('/api/v1/ops/returns', {
      method: 'POST',
      body: JSON.stringify({
        invoiceId: id,
        reason,
        lines: (data?.lines ?? []).flatMap((line) => {
          const count = Number(qty[line.stockItemId] || '0');
          return count > 0 ? [{ stockItemId: line.stockItemId, qty: count }] : [];
        }),
      }),
    }),
    onSuccess: async () => { setError(null); await client.invalidateQueries({ queryKey: ['invoice', id] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'The return was not saved.'),
  });
  const doCollect = useMutation({
    mutationFn: () => {
      const amountPaise = parseInrToPaise(collect);
      if (amountPaise == null) throw new ApiError('VALIDATION', 'Enter the amount received.', 400);
      return api(`/api/v1/ops/invoices/${id}/collect`, { method: 'POST', body: JSON.stringify({ method: collectMethod, amountPaise }) });
    },
    onSuccess: async () => { setError(null); setCollect(''); await client.invalidateQueries({ queryKey: ['invoice', id] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'The collection was not saved.'),
  });

  if (invoice.isLoading) return <p className="text-sm text-ink/50">Loading invoice…</p>;
  if (!data) return <p className="text-sm text-red-700">{invoice.error instanceof ApiError ? invoice.error.message : 'This invoice could not be opened.'}</p>;
  const taxPaise = data.cgstPaise + data.sgstPaise + data.igstPaise;
  return (
    <div>
      <button type="button" className="mb-3 text-sm font-semibold text-orange" onClick={() => navigate('/invoices')}>Back to invoices</button>
      <KpiGrid>
        <KpiCard tone="orange" icon={<Banknote size={18} />} label="Total" value={<MoneyText paise={data.totalPaise} />} hint={data.number} />
        <KpiCard tone="sky" icon={<Receipt size={18} />} label="Taxable" value={<MoneyText paise={data.taxablePaise} />} hint="Before GST" />
        <KpiCard tone="navy" icon={<FileText size={18} />} label="Tax" value={<MoneyText paise={taxPaise} />} hint="CGST + SGST + IGST" />
        <KpiCard tone={data.balancePaise > 0 ? 'rose' : 'emerald'} icon={<Wallet size={18} />} label="Due" value={<MoneyText paise={data.balancePaise} />} hint={data.status} />
      </KpiGrid>
      <div id="invoice-print" className="rounded-2xl border border-line bg-white p-6">
        <div className="flex justify-between gap-4">
          <div>
            <p className="text-xl font-bold">{data.branchName}</p>
            <p className="font-mono text-xs">GSTIN {data.gstin}</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold">{data.status === 'cancelled' ? 'Cancelled invoice' : 'Tax invoice'}</p>
            <p className="font-semibold">{data.number}</p>
            <p className="text-xs text-ink/50">{data.createdAt ? new Date(data.createdAt).toLocaleString('en-IN') : ''}</p>
          </div>
        </div>
        <p className="mt-4 text-sm">Bill to {data.customerName}{data.customerPhone ? ` · ${data.customerPhone}` : ''}{data.customerGstin ? ` · ${data.customerGstin}` : ''}</p>
        <table className="mt-4 w-full text-left text-sm">
          <thead className="text-[11px] uppercase text-ink/45"><tr><th className="py-2">Item</th><th>HSN</th><th>Qty</th><th>GST</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {data.lines.map((line) => (
              <tr key={line.stockItemId} className="border-t border-line">
                <td className="py-2">{line.name}<div className="text-xs text-ink/45">{line.sku}{line.returnedQty ? ` · returned ${line.returnedQty}` : ''}</div></td>
                <td>{line.hsn}</td>
                <td>{line.qty}</td>
                <td>{line.gstRate}%</td>
                <td className="text-right"><MoneyText paise={line.lineTotalPaise} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
          <p className="flex justify-between"><span>Taxable</span><MoneyText paise={data.taxablePaise} /></p>
          {data.cgstPaise ? <p className="flex justify-between"><span>CGST</span><MoneyText paise={data.cgstPaise} /></p> : null}
          {data.sgstPaise ? <p className="flex justify-between"><span>SGST</span><MoneyText paise={data.sgstPaise} /></p> : null}
          {data.igstPaise ? <p className="flex justify-between"><span>IGST</span><MoneyText paise={data.igstPaise} /></p> : null}
          <p className="flex justify-between"><span>Round off</span><MoneyText paise={data.roundOffPaise} /></p>
          <p className="flex justify-between text-base font-bold"><span>Total</span><MoneyText paise={data.totalPaise} /></p>
          <p className="flex justify-between"><span>Due</span><MoneyText paise={data.balancePaise} /></p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="orange" onClick={() => window.print()}>Print invoice</Button>
        <Button onClick={() => {
          void api<Record<string, unknown>>(`/api/v1/sales/invoices/${data.id}/einvoice`).then((body) => {
            const blob = new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `einvoice-${data.number.replace(/\//g, '-')}.json`;
            link.click();
            URL.revokeObjectURL(url);
          }).catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Could not build the e-invoice file.'));
        }}>E-invoice JSON</Button>
        <Button onClick={() => { void api('/api/v1/desk/notices', { method: 'POST', body: JSON.stringify({ channel: 'email', to: data.customerPhone || data.customerName, subject: `Invoice ${data.number}`, body: `Invoice ${data.number} for ${data.customerName}`, refId: data.id }) }).then(() => setError(null)).catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Could not queue email.')); }}>Email</Button>
        <Button onClick={() => { void api('/api/v1/desk/notices', { method: 'POST', body: JSON.stringify({ channel: 'sms', to: data.customerPhone || data.customerName, subject: `Invoice ${data.number}`, body: `Invoice ${data.number}`, refId: data.id }) }).then(() => setError(null)).catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Could not queue SMS.')); }}>SMS</Button>
        {can(user, 'sales.invoice.cancel') && data.status !== 'cancelled' ? <Button variant="danger" onClick={() => { void api(`/api/v1/desk/invoices/${data.id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: 'Cancelled from invoice' }) }).then(() => client.invalidateQueries({ queryKey: ['invoice', id] })).catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Could not cancel this invoice.')); }}>Cancel invoice</Button> : null}
      </div>
      {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
      {data.balancePaise > 0 ? (
        <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-line bg-white p-4">
          <label className="text-sm font-medium">Amount received (₹)<input className="mt-1 block rounded-lg border border-line px-3 py-2" value={collect} onChange={(event) => setCollect(event.target.value)} /></label>
          <label className="text-sm font-medium">Method
            <select className="mt-1 block rounded-lg border border-line px-3 py-2" value={collectMethod} onChange={(event) => setCollectMethod(event.target.value as 'cash' | 'upi' | 'card')}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
            </select>
          </label>
          <Button onClick={() => doCollect.mutate()}>Record payment</Button>
        </div>
      ) : null}
      {can(user, 'pos.return.create') ? (
        <div className="mt-4 rounded-xl border border-line bg-white p-4">
          <p className="font-semibold">Return items</p>
          {data.lines.map((line) => (
            <label key={line.stockItemId} className="mt-2 flex items-center justify-between gap-3 text-sm">
              <span>{line.name} · sold {line.qty}, returned {line.returnedQty ?? 0}</span>
              <input className="w-20 rounded-lg border border-line px-2 py-1" value={qty[line.stockItemId] ?? ''} onChange={(event) => setQty({ ...qty, [line.stockItemId]: event.target.value })} placeholder="0" />
            </label>
          ))}
          <input className="mt-3 w-full rounded-lg border border-line px-3 py-2 text-sm" value={reason} onChange={(event) => setReason(event.target.value)} />
          <Button className="mt-3" variant="danger" onClick={() => doReturn.mutate()}>Save return</Button>
        </div>
      ) : null}
    </div>
  );
}

export function SearchPage() {
  const q = new URLSearchParams(window.location.search).get('q') ?? '';
  const result = useQuery({
    queryKey: ['search', q],
    enabled: q.length > 1,
    queryFn: () => api<{ products: Array<{ id: string; name: string }>; invoices: Array<{ id: string; number: string; customerName: string }>; customers: Array<{ id: string; name: string; phone: string }> }>(`/api/v1/ops/search?q=${encodeURIComponent(q)}`),
  });
  const products = result.data?.products.length ?? 0;
  const invoices = result.data?.invoices.length ?? 0;
  const customers = result.data?.customers.length ?? 0;
  return (
    <div>
      <PageHeader title="Search" subtitle={q ? `Results for “${q}”` : 'Type at least two characters in the search box.'} />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Search size={18} />} label="Hits" value={String(products + invoices + customers)} hint={q.length > 1 ? 'Matched rows' : 'Enter a query'} />
        <KpiCard tone="orange" icon={<Package size={18} />} label="Products" value={String(products)} hint="Catalog matches" />
        <KpiCard tone="sky" icon={<Receipt size={18} />} label="Invoices" value={String(invoices)} hint="Bill matches" />
        <KpiCard tone="emerald" icon={<Users size={18} />} label="Customers" value={String(customers)} hint="Buyer matches" />
      </KpiGrid>
      <Panel title="Products">{(result.data?.products ?? []).map((row) => <p key={row.id} className="border-t border-line py-2 text-sm"><Link to={`/products?q=${encodeURIComponent(row.name)}`}>{row.name}</Link></p>)}</Panel>
      <div className="mt-4"><Panel title="Invoices">{(result.data?.invoices ?? []).map((row) => <p key={row.id} className="border-t border-line py-2 text-sm"><Link to={`/invoices/${row.id}`}>{row.number} · {row.customerName}</Link></p>)}</Panel></div>
      <div className="mt-4"><Panel title="Customers">{(result.data?.customers ?? []).map((row) => <p key={row.id} className="border-t border-line py-2 text-sm">{row.name} · {row.phone}</p>)}</Panel></div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="surface p-4"><p className="mb-2 font-extrabold">{title}</p>{children}</section>;
}
