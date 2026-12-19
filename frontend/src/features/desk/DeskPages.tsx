import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { parseInrToPaise } from '@shared';
import {
  AlertTriangle,
  Banknote,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  ClipboardList,
  FileText,
  FolderKanban,
  FolderTree,
  Layers,
  ListTodo,
  MessageSquare,
  Package,
  Printer,
  Receipt,
  ShieldCheck,
  StickyNote,
  Tags,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { DataTable, Td } from '../../components/DataTable';
import { MoneyText } from '../../components/MoneyText';
import { ModuleTabs } from '../../components/ModuleTabs';
import { PageHeader } from '../../components/PageHeader';
import { FilterBar, FilterChip, KpiCard, KpiGrid, Surface } from '../../components/Surface';
import { ImagePicker } from '../../components/ImagePicker';
import { ApiError, api } from '../../lib/api';
import { useDesk } from '../../app/Layout';
import { useAuth } from '../../app/AuthContext';
import { can } from '../../lib/permissions';
import { formatIst, labelOf } from '../../lib/format';

interface RecordRow {
  id: string;
  kind: string;
  title: string;
  status: string;
  amountPaise: number;
  refId: string;
  data: Record<string, unknown>;
  createdAt?: string;
}

const SETTLED = new Set(['done', 'closed', 'converted', 'received', 'inactive', 'approved', 'rejected', 'posted']);

function recordKpis(items: RecordRow[]) {
  const open = items.filter((row) => !SETTLED.has(row.status)).length;
  const done = items.length - open;
  const totalPaise = items.reduce((sum, row) => sum + (row.amountPaise || 0), 0);
  return { count: items.length, open, done, totalPaise };
}

function isOpenStatus(status: string) {
  return !SETTLED.has(status);
}

function rupees(value: string): number {
  return parseInrToPaise(value || '0') ?? 0;
}

export function RecordsPage({ kind, title, subtitle, amountLabel = 'Amount ₹', extra }: { kind: string; title: string; subtitle: string; amountLabel?: string; extra?: string }) {
  const client = useQueryClient();
  const desk = useDesk();
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [counted, setCounted] = useState('');
  const [closeNote, setCloseNote] = useState('');
  const [closePin, setClosePin] = useState('');
  const [needPin, setNeedPin] = useState(false);
  const [closing, setClosing] = useState(false);
  const [moveAmount, setMoveAmount] = useState('');
  const [moveReason, setMoveReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ expectedPaise: number; openingPaise: number; cashCollectionsPaise: number; cashSalesPaise: number; cashRefundPaise: number; upiPaise: number; cardPaise: number; paidInPaise: number; paidOutPaise: number } | null>(null);
  const rows = useQuery({
    queryKey: ['desk', kind, q],
    queryFn: () => api<{ items: RecordRow[] }>(`/api/v1/desk/records?kind=${kind}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  });
  const create = useMutation({
    mutationFn: () => api('/api/v1/desk/records', {
      method: 'POST',
      body: JSON.stringify({
        kind,
        title: name,
        amountPaise: rupees(amount),
        branchId: desk.activeBranchId || desk.branchId || undefined,
        data: { note, percent: kind === 'promo' ? Number(amount || '0') : undefined },
      }),
    }),
    onSuccess: async () => {
      setName('');
      setAmount('');
      setNote('');
      setError(null);
      await client.invalidateQueries({ queryKey: ['desk', kind] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save this record.'),
  });
  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api(`/api/v1/desk/records/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['desk', kind] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not update this record.'),
  });
  const convert = useMutation({
    mutationFn: (id: string) => api(`/api/v1/desk/quotes/${id}/convert`, { method: 'POST' }),
    onSuccess: async () => { setError(null); await client.invalidateQueries({ queryKey: ['desk', kind] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not convert this quote.'),
  });
  const receive = useMutation({
    mutationFn: (id: string) => api(`/api/v1/desk/orders/${id}/receive`, { method: 'POST' }),
    onSuccess: async () => { setError(null); await client.invalidateQueries({ queryKey: ['desk', kind] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not receive this order.'),
  });
  const sellKinds = kind === 'promo' || kind === 'shift' || kind === 'register';
  const items = rows.data?.items ?? [];
  const kpis = recordKpis(items);

  return (
    <div className="page-enter">
      <PageHeader title={title} subtitle={subtitle} tabs={sellKinds ? <ModuleTabs set="sell" /> : undefined} />
      <KpiGrid>
        <KpiCard tone="navy" icon={<ClipboardList size={18} />} label="Records" value={String(kpis.count)} hint="On this desk" />
        <KpiCard tone="amber" icon={<CircleDot size={18} />} label="Open" value={String(kpis.open)} hint="Still in progress" />
        <KpiCard tone="emerald" icon={<CheckCircle2 size={18} />} label="Settled" value={String(kpis.done)} hint="Done or closed" />
        <KpiCard tone="orange" icon={<Banknote size={18} />} label={kind === 'promo' ? 'Avg %' : 'Listed'} value={kind === 'promo' ? `${items.length ? Math.round(items.reduce((s, r) => s + Number(r.data?.percent ?? 0), 0) / items.length) : 0}%` : <MoneyText paise={kpis.totalPaise} />} hint={kind === 'promo' ? 'Average promo' : 'Sum of amounts'} />
      </KpiGrid>
      <form className="surface mb-4 grid gap-2 p-4 md:grid-cols-[1.4fr_0.6fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={kind === 'promo' ? 'Promo code' : 'Name'} value={name} onChange={(event) => setName(event.target.value)} />
        <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={kind === 'promo' ? 'Percent off' : amountLabel} value={amount} onChange={(event) => setAmount(event.target.value)} />
        <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={extra ?? 'Note'} value={note} onChange={(event) => setNote(event.target.value)} />
        <Button type="submit" variant="orange" disabled={create.isPending}>Save</Button>
      </form>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      <FilterBar>
        <input className="min-w-[220px] flex-1 px-3 text-sm" placeholder="Filter by name" value={q} onChange={(event) => setQ(event.target.value)} />
      </FilterBar>
      <DataTable
        columns={['Name', 'Status', { label: 'Amount', align: 'right' }, 'Actions']}
        empty={rows.data && rows.data.items.length === 0 ? <p className="px-4 py-8 text-sm text-mute">Nothing saved here yet.</p> : null}
      >
        {(rows.data?.items ?? []).map((row) => (
          <tr key={row.id}>
            <Td className="font-semibold">
              {row.title}
              <div className="text-xs font-normal text-mute">{String(row.data?.note ?? '')}</div>
              {kind === 'shift' && row.data?.close ? (() => {
                const close = row.data.close as { countedPaise: number; expectedPaise: number; differencePaise: number; note?: string; approvedBy?: string | null };
                return (
                  <div className={`text-xs font-normal ${close.differencePaise === 0 ? 'text-mute' : 'text-red-700'}`}>
                    Counted <MoneyText paise={close.countedPaise} /> · expected <MoneyText paise={close.expectedPaise} /> · {close.differencePaise === 0 ? 'no difference' : <>{close.differencePaise < 0 ? 'short' : 'over'} <MoneyText paise={Math.abs(close.differencePaise)} /></>}
                    {close.note ? ` · ${close.note}` : ''}{close.approvedBy ? ` · approved by ${close.approvedBy}` : ''}
                  </div>
                );
              })() : null}
            </Td>
            <Td className="text-mute">{labelOf(row.status)}</Td>
            <Td align="right">{kind === 'promo' ? `${Number(row.data?.percent ?? 0)}%` : <MoneyText paise={row.amountPaise} />}</Td>
            <Td>
              <div className="flex flex-wrap gap-2">
                {kind === 'quote' && row.status !== 'converted' ? <button type="button" className="text-sm font-semibold text-orange" onClick={() => convert.mutate(row.id)}>Convert to bill</button> : null}
                {kind === 'purchaseOrder' && row.status !== 'received' ? <button type="button" className="text-sm font-semibold text-orange" onClick={() => receive.mutate(row.id)}>Receive stock</button> : null}
                {kind === 'shift' && row.status === 'open' ? (
                  <button
                    type="button"
                    className="text-sm font-semibold text-orange"
                    onClick={() => {
                      setClosingId(row.id);
                      setPreview(null);
                      setCounted('');
                      setCloseNote('');
                      setClosePin('');
                      setNeedPin(false);
                      void api<typeof preview & object>(`/api/v1/desk/shifts/${row.id}`)
                        .then((body) => { setPreview(body); setError(null); })
                        .catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Could not load this register.'));
                    }}
                  >
                    Count cash
                  </button>
                ) : null}
                {kind !== 'shift' && row.status !== 'closed' && row.status !== 'done' ? <button type="button" className="text-sm font-semibold text-ink/60" onClick={() => update.mutate({ id: row.id, status: 'done' })}>Mark done</button> : null}
                {kind === 'promo' ? <button type="button" className="text-sm font-semibold text-ink/60" onClick={() => update.mutate({ id: row.id, status: row.status === 'inactive' ? 'open' : 'inactive' })}>{row.status === 'inactive' ? 'Activate' : 'Pause'}</button> : null}
              </div>
            </Td>
          </tr>
        ))}
      </DataTable>
      {notice ? <p className="mt-3 text-sm text-emerald-700" role="status">{notice}</p> : null}
      {kind === 'shift' && closingId && preview ? (() => {
        const countedPaise = parseInrToPaise(counted || '');
        const differencePaise = countedPaise == null ? null : countedPaise - preview.expectedPaise;
        const moveCash = (direction: 'in' | 'out') => {
          const amountPaise = parseInrToPaise(moveAmount || '');
          if (amountPaise == null || amountPaise < 1) { setError('Enter a cash amount above ₹0 to pay in or out.'); return; }
          if (moveReason.trim().length < 3) { setError('Say why cash is being paid in or out.'); return; }
          void api(`/api/v1/desk/shifts/${closingId}/cash`, { method: 'POST', body: JSON.stringify({ direction, amountPaise, reason: moveReason.trim() }) })
            .then((body) => {
              setPreview(body as typeof preview);
              setMoveAmount('');
              setMoveReason('');
              setError(null);
              setNotice(`${direction === 'out' ? 'Paid out' : 'Paid in'} ₹${(amountPaise / 100).toFixed(2)}.`);
            })
            .catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Could not record this cash movement.'));
        };
        return (
          <form
            className="mt-4 grid gap-3 surface p-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (countedPaise == null || countedPaise < 0) { setError('Enter the cash you counted in the drawer.'); return; }
              if (closing) return;
              setClosing(true);
              void api<{ differencePaise: number }>(`/api/v1/desk/shifts/${closingId}/close`, {
                method: 'POST',
                body: JSON.stringify({ countedPaise, note: closeNote || undefined, approval: closePin ? { pin: closePin } : undefined }),
              })
                .then(async (body) => {
                  setClosingId(null);
                  setPreview(null);
                  setCounted('');
                  setCloseNote('');
                  setClosePin('');
                  setNeedPin(false);
                  setError(null);
                  setNotice(body.differencePaise === 0 ? 'Register closed. Cash matched.' : `Register closed ${body.differencePaise < 0 ? 'short' : 'over'} by ₹${(Math.abs(body.differencePaise) / 100).toFixed(2)}.`);
                  await client.invalidateQueries({ queryKey: ['desk', kind] });
                })
                .catch((err: unknown) => {
                  if (err instanceof ApiError && err.code === 'APPROVAL_REQUIRED') setNeedPin(true);
                  if (err instanceof ApiError && err.code === 'CONFLICT') {
                    void api<typeof preview & object>(`/api/v1/desk/shifts/${closingId}`).then((body) => setPreview(body)).catch(() => undefined);
                  }
                  setError(err instanceof ApiError ? err.message : 'Could not close this register.');
                })
                .finally(() => setClosing(false));
            }}
          >
            <p className="text-sm">
              Opening <MoneyText paise={preview.openingPaise} /> + cash sales <MoneyText paise={preview.cashSalesPaise} /> + dues and wallet cash collected <MoneyText paise={preview.cashCollectionsPaise} /> − refunds <MoneyText paise={preview.cashRefundPaise} /> + paid in <MoneyText paise={preview.paidInPaise} /> − paid out <MoneyText paise={preview.paidOutPaise} /> = <strong>expected cash <MoneyText paise={preview.expectedPaise} /></strong>
              <span className="block text-xs text-mute">Not in the drawer: UPI <MoneyText paise={preview.upiPaise} /> · card <MoneyText paise={preview.cardPaise} /></span>
            </p>
            <div className="grid gap-2 md:grid-cols-[1fr_1.4fr_auto_auto]">
              <input className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Pay in or out amount" placeholder="Pay in / out ₹" value={moveAmount} onChange={(event) => setMoveAmount(event.target.value)} />
              <input className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Reason for cash movement" placeholder="Reason, e.g. tea for staff" value={moveReason} onChange={(event) => setMoveReason(event.target.value)} />
              <Button type="button" onClick={() => moveCash('in')}>Pay in</Button>
              <Button type="button" onClick={() => moveCash('out')}>Pay out</Button>
            </div>
            <div className="grid gap-2 md:grid-cols-[1fr_1.4fr_auto]">
              <input className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Counted cash" placeholder="Counted cash ₹" value={counted} onChange={(event) => setCounted(event.target.value)} />
              <input className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Close note" placeholder="Note if the cash differs" value={closeNote} onChange={(event) => setCloseNote(event.target.value)} />
              <Button type="submit" variant="orange" disabled={closing}>{closing ? 'Closing…' : 'Close register'}</Button>
            </div>
            {differencePaise != null ? (
              <p className={`text-sm font-semibold ${differencePaise === 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                {differencePaise === 0 ? 'Counted cash matches.' : <>Drawer is {differencePaise < 0 ? 'short' : 'over'} by <MoneyText paise={Math.abs(differencePaise)} />.</>}
              </p>
            ) : null}
            {needPin ? (
              <input className="max-w-xs rounded-lg border border-line px-3 py-2 text-sm" type="password" inputMode="numeric" aria-label="Manager PIN" placeholder="Manager PIN" value={closePin} onChange={(event) => setClosePin(event.target.value)} />
            ) : null}
          </form>
        );
      })() : null}
    </div>
  );
}

export function QuotePage() {
  const client = useQueryClient();
  const desk = useDesk();
  const products = useQuery({ queryKey: ['products', 'all'], queryFn: () => api<{ items: Array<{ name: string; stockItems: Array<{ id: string; sku: string; sellingPricePaise?: number }> }> }>('/api/v1/products?limit=100') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<{ items: Array<{ id: string }> }>('/api/v1/branches?limit=20') });
  const branchId = desk.activeBranchId || desk.branchId || branches.data?.items[0]?.id || '';
  const locations = useQuery({
    queryKey: ['locations', branchId],
    enabled: Boolean(branchId),
    queryFn: () => api<{ items: Array<{ id: string; name: string; sellable: boolean }> }>(`/api/v1/locations?branchId=${branchId}&limit=20`),
  });
  const options = useMemo(() => (products.data?.items ?? []).flatMap((product) => product.stockItems.map((item) => ({ id: item.id, label: `${product.name} · ${item.sku}`, pricePaise: item.sellingPricePaise ?? 0 }))), [products.data]);
  const priceById = useMemo(() => new Map(options.map((o) => [o.id, o.pricePaise])), [options]);
  const defaultItem = options.find((item) => item.label.includes('DSM-DHT22'))?.id ?? options[0]?.id ?? '';
  const [title, setTitle] = useState('');
  const [phone, setPhone] = useState('');
  const [stockItemId, setStockItemId] = useState('');
  const [qty, setQty] = useState('1');
  const [draft, setDraft] = useState<Array<{ stockItemId: string; qty: number }>>([]);
  const [error, setError] = useState<string | null>(null);
  const rows = useQuery({ queryKey: ['desk', 'quote'], queryFn: () => api<{ items: RecordRow[] }>('/api/v1/desk/records?kind=quote') });
  const create = useMutation({
    mutationFn: () => {
      const lines = draft.length ? draft : [{ stockItemId: stockItemId || defaultItem, qty: Number(qty) }];
      const amountPaise = lines.reduce((sum, line) => sum + (priceById.get(line.stockItemId) ?? 0) * line.qty, 0);
      return api('/api/v1/desk/records', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'quote',
          title,
          amountPaise,
          data: {
            phone,
            customerName: title,
            locationId: locations.data?.items.find((item) => item.sellable)?.id ?? locations.data?.items[0]?.id,
            lines,
          },
        }),
      });
    },
    onSuccess: async () => { setError(null); setTitle(''); setDraft([]); await client.invalidateQueries({ queryKey: ['desk', 'quote'] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save the quote.'),
  });
  const convert = useMutation({
    mutationFn: (id: string) => api<{ invoice: { number: string } }>(`/api/v1/desk/quotes/${id}/convert`, { method: 'POST' }),
    onSuccess: async () => { setError(null); await client.invalidateQueries({ queryKey: ['desk', 'quote'] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not convert this quote.'),
  });
  const quoteItems = rows.data?.items ?? [];
  const quoteKpis = recordKpis(quoteItems);
  const converted = quoteItems.filter((row) => row.status === 'converted').length;
  return (
    <div>
      <PageHeader title="Quotes" subtitle="Price a sale before stock leaves the counter. Converting a quote creates an unpaid bill for that customer." tabs={<ModuleTabs set="sell" />} />
      <KpiGrid>
        <KpiCard tone="sky" icon={<FileText size={18} />} label="Quotes" value={String(quoteKpis.count)} hint="Saved estimates" />
        <KpiCard tone="amber" icon={<CircleDot size={18} />} label="Open" value={String(quoteKpis.open)} hint="Ready to convert" />
        <KpiCard tone="emerald" icon={<CheckCircle2 size={18} />} label="Converted" value={String(converted)} hint="Became bills" />
        <KpiCard tone="orange" icon={<Package size={18} />} label="SKUs ready" value={String(options.length)} hint="Sellable catalog" />
      </KpiGrid>
      <form className="mb-4 grid gap-2 surface p-4 md:grid-cols-5" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Customer name" value={title} onChange={(event) => setTitle(event.target.value)} />
        <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Customer phone" value={phone} onChange={(event) => setPhone(event.target.value)} />
        <select className="rounded-lg border border-line px-3 py-2 text-sm" value={stockItemId || defaultItem} onChange={(event) => setStockItemId(event.target.value)}>
          {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <input aria-label="Quantity" className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Qty" value={qty} onChange={(event) => setQty(event.target.value)} />
        <div className="flex gap-2">
          <Button type="button" onClick={() => {
            const id = stockItemId || defaultItem;
            const count = Number(qty);
            if (!id || !Number.isInteger(count) || count < 1) { setError('Enter a whole quantity of at least 1.'); return; }
            setDraft((rows) => [...rows, { stockItemId: id, qty: count }]);
            setError(null);
          }}>Add line</Button>
          <Button type="submit" variant="orange">Save quote</Button>
        </div>
      </form>
      {draft.length ? <p className="mb-3 text-sm text-ink/70">{draft.length} line{draft.length === 1 ? '' : 's'} ready. Add more, or save the quote.</p> : null}
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      <RecordTable rows={rows.data?.items ?? []} action={(row) => row.status !== 'converted' ? <button type="button" className="text-sm font-semibold text-orange" onClick={() => convert.mutate(row.id)}>Convert to bill</button> : <span>Converted</span>} />
    </div>
  );
}

export function OrderPage() {
  const client = useQueryClient();
  const desk = useDesk();
  const products = useQuery({ queryKey: ['products', 'all'], queryFn: () => api<{ items: Array<{ name: string; stockItems: Array<{ id: string; sku: string }> }> }>('/api/v1/products?limit=100') });
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => api<{ items: Array<{ id: string; name: string }> }>('/api/v1/ops/suppliers') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<{ items: Array<{ id: string }> }>('/api/v1/branches?limit=20') });
  const branchId = desk.activeBranchId || desk.branchId || branches.data?.items[0]?.id || '';
  const locations = useQuery({
    queryKey: ['locations', branchId],
    enabled: Boolean(branchId),
    queryFn: () => api<{ items: Array<{ id: string; name: string; receivable: boolean }> }>(`/api/v1/locations?branchId=${branchId}&limit=20`),
  });
  const options = (products.data?.items ?? []).flatMap((product) => product.stockItems.map((item) => ({ id: item.id, label: `${product.name} · ${item.sku}` })));
  const [supplierId, setSupplierId] = useState('');
  const [stockItemId, setStockItemId] = useState('');
  const [qty, setQty] = useState('1');
  const [cost, setCost] = useState('');
  const [draft, setDraft] = useState<Array<{ stockItemId: string; qty: number; unitCostPaise: number }>>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.getAll('line').flatMap((line) => {
      const [stockItemId, qtyText] = line.split(':');
      const qty = Number(qtyText);
      if (!stockItemId || !Number.isInteger(qty) || qty < 1) return [];
      return [{ stockItemId, qty, unitCostPaise: 0 }];
    });
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const rows = useQuery({ queryKey: ['desk', 'purchaseOrder'], queryFn: () => api<{ items: RecordRow[] }>('/api/v1/desk/records?kind=purchaseOrder') });
  const create = useMutation({
    mutationFn: () => api('/api/v1/desk/records', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'purchaseOrder',
        title: suppliers.data?.items.find((item) => item.id === (supplierId || suppliers.data.items[0]?.id))?.name ?? 'Purchase order',
        amountPaise: draft.reduce((sum, line) => sum + line.unitCostPaise * line.qty, 0),
        data: {
          supplierId: supplierId || suppliers.data?.items[0]?.id,
          locationId: locations.data?.items.find((item) => item.receivable)?.id ?? locations.data?.items[0]?.id,
          lines: draft,
        },
      }),
    }),
    onSuccess: async () => { setError(null); setNotice(`Order saved with ${draft.length} line${draft.length === 1 ? '' : 's'}.`); setDraft([]); await client.invalidateQueries({ queryKey: ['desk', 'purchaseOrder'] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save the purchase order.'),
  });
  const receive = useMutation({
    mutationFn: (id: string) => api(`/api/v1/desk/orders/${id}/receive`, { method: 'POST' }),
    onSuccess: async () => { setError(null); setNotice('Stock received.'); await client.invalidateQueries({ queryKey: ['desk', 'purchaseOrder'] }); },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not receive this order.'),
  });
  const labelById = new Map(options.map((item) => [item.id, item.label]));
  const orderItems = rows.data?.items ?? [];
  const orderKpis = recordKpis(orderItems);
  const received = orderItems.filter((row) => row.status === 'received').length;
  return (
    <div>
      <PageHeader title="Purchase orders" subtitle="Order first. Stock is added only when the order is received." tabs={<ModuleTabs set="purchase" />} />
      <KpiGrid>
        <KpiCard tone="navy" icon={<ClipboardList size={18} />} label="Orders" value={String(orderKpis.count)} hint="Purchase orders" />
        <KpiCard tone="amber" icon={<CircleDot size={18} />} label="Open" value={String(orderKpis.open)} hint="Awaiting stock" />
        <KpiCard tone="emerald" icon={<Truck size={18} />} label="Received" value={String(received)} hint="Stock posted" />
        <KpiCard tone="orange" icon={<Banknote size={18} />} label="Order value" value={<MoneyText paise={orderKpis.totalPaise} />} hint="Listed totals" />
      </KpiGrid>
      <form
        className="mb-4 grid gap-2 surface p-4 md:grid-cols-5"
        onSubmit={(event) => {
          event.preventDefault();
          setNotice(null);
          if (draft.length === 0) { setError('Add at least one line with "Add line", then save the order.'); return; }
          create.mutate();
        }}
      >
        <select className="rounded-lg border border-line px-3 py-2 text-sm" value={supplierId || suppliers.data?.items[0]?.id || ''} onChange={(event) => setSupplierId(event.target.value)}>
          {(suppliers.data?.items ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select className="rounded-lg border border-line px-3 py-2 text-sm" value={stockItemId || options[0]?.id || ''} onChange={(event) => setStockItemId(event.target.value)}>
          {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <input aria-label="Quantity" className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Qty" value={qty} onChange={(event) => setQty(event.target.value)} />
        <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Unit cost ₹" value={cost} onChange={(event) => setCost(event.target.value)} />
        <div className="flex gap-2">
          <Button type="button" onClick={() => {
            const id = stockItemId || options[0]?.id;
            const count = Number(qty);
            const unitCostPaise = parseInrToPaise(cost);
            if (!id || !Number.isInteger(count) || count < 1 || unitCostPaise == null || unitCostPaise < 0) { setError('Enter a whole quantity of at least 1 and a unit cost in rupees.'); return; }
            setDraft((rows) => [...rows, { stockItemId: id, qty: count, unitCostPaise }]);
            setError(null);
            setNotice(null);
          }}>Add line</Button>
          <Button type="submit" variant="orange">Save order</Button>
        </div>
      </form>
      {draft.length ? (
        <div className="mb-3 surface p-3 text-sm">
          <p className="font-semibold">{draft.length} line{draft.length === 1 ? '' : 's'} on this order</p>
          {draft.map((line, index) => (
            <p key={`${line.stockItemId}-${index}`} className="flex justify-between gap-2 border-t border-line py-1">
              <span>{labelById.get(line.stockItemId) ?? line.stockItemId} × {line.qty}</span>
              <span className="flex items-center gap-3"><MoneyText paise={line.unitCostPaise * line.qty} /><button type="button" className="text-xs font-semibold text-red-600" onClick={() => setDraft((rows) => rows.filter((_, i) => i !== index))}>Remove</button></span>
            </p>
          ))}
        </div>
      ) : null}
      {notice ? <p className="mb-3 text-sm text-emerald-700" role="status">{notice}</p> : null}
      {suppliers.data?.items.length === 0 ? <p className="mb-3 text-sm text-ink/55">Add a supplier on Purchases before ordering.</p> : null}
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      <RecordTable
        rows={rows.data?.items ?? []}
        detail={(row) => {
          const lines = Array.isArray(row.data?.lines) ? (row.data.lines as Array<{ stockItemId: string; qty: number }>) : [];
          return `PO-${row.id.slice(-6).toUpperCase()} · ${row.createdAt ? formatIst(new Date(row.createdAt)) : ''} · ${lines.map((line) => `${labelById.get(line.stockItemId)?.split(' · ')[0] ?? 'Item'} × ${line.qty}`).join(', ') || 'No lines'}`;
        }}
        action={(row) => row.status !== 'received' ? <button type="button" className="text-sm font-semibold text-orange" onClick={() => receive.mutate(row.id)}>Receive stock</button> : <span>Received</span>} />
    </div>
  );
}

function RecordTable({ rows, action, detail }: { rows: RecordRow[]; action: (row: RecordRow) => React.ReactNode; detail?: (row: RecordRow) => string }) {
  return (
    <DataTable
      columns={['Name', 'Status', { label: 'Amount', align: 'right' }, 'Action']}
      empty={rows.length === 0 ? <p className="px-4 py-8 text-sm text-mute">Nothing saved here yet.</p> : null}
    >
      {rows.map((row) => (
        <tr key={row.id}>
          <Td className="font-semibold">
            {row.title}
            {detail ? <div className="text-xs font-normal text-mute">{detail(row)}</div> : null}
          </Td>
          <Td className="text-mute">{labelOf(row.status)}</Td>
          <Td align="right"><MoneyText paise={row.amountPaise} /></Td>
          <Td>{action(row)}</Td>
        </tr>
      ))}
    </DataTable>
  );
}

export function SuppliersPage() {
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => api<{ items: Array<{ id: string; name: string; phone: string; gstin: string; city: string }> }>('/api/v1/ops/suppliers') });
  const create = useMutation({
    mutationFn: () => api<{ name: string }>('/api/v1/ops/suppliers', { method: 'POST', body: JSON.stringify({ name, phone: phone || undefined, gstin: gstin || undefined }) }),
    onSuccess: async (row) => { setName(''); setPhone(''); setGstin(''); setError(null); setNotice(`Supplier ${row.name} added.`); await client.invalidateQueries({ queryKey: ['suppliers'] }); },
    onError: (err) => { setNotice(null); setError(err instanceof ApiError ? err.message : 'Could not save the supplier.'); },
  });
  const supplierItems = suppliers.data?.items ?? [];
  const withPhone = supplierItems.filter((row) => row.phone).length;
  const withGst = supplierItems.filter((row) => row.gstin).length;
  return (
    <div>
      <PageHeader title="Suppliers" subtitle="Keep supplier name, phone, and GSTIN with the purchase records." tabs={<ModuleTabs set="purchase" />} />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Users size={18} />} label="Suppliers" value={String(supplierItems.length)} hint="On file" />
        <KpiCard tone="sky" icon={<FileText size={18} />} label="With GSTIN" value={String(withGst)} hint="B2B vendors" />
        <KpiCard tone="orange" icon={<CircleDot size={18} />} label="With phone" value={String(withPhone)} hint="Reachable" />
        <KpiCard tone="emerald" icon={<CheckCircle2 size={18} />} label="Complete" value={String(supplierItems.filter((row) => row.phone && row.gstin).length)} hint="Phone + GSTIN" />
      </KpiGrid>
      <form className="mb-4 grid gap-2 surface p-4 md:grid-cols-4" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Supplier name" value={name} onChange={(event) => setName(event.target.value)} />
        <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Phone" value={phone} onChange={(event) => setPhone(event.target.value)} />
        <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="GSTIN" value={gstin} onChange={(event) => setGstin(event.target.value)} />
        <Button type="submit" variant="orange">Add supplier</Button>
      </form>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="mb-3 text-sm text-emerald-700" role="status">{notice}</p> : null}
      <RecordLike rows={(suppliers.data?.items ?? []).map((row) => [row.name, row.phone || '—', row.gstin || '—', row.city || '—'])} heads={['Name', 'Phone', 'GSTIN', 'City']} />
      {suppliers.data?.items.length === 0 ? <p className="surface mt-2 px-4 py-8 text-sm text-mute">No suppliers yet. Add the first one above.</p> : null}
    </div>
  );
}

function RecordLike({ rows, heads }: { rows: string[][]; heads: string[] }) {
  return (
    <div className="overflow-hidden surface">
      <table className="w-full text-left text-sm">
        <thead className="bg-[#f8fafc] text-[11px] uppercase text-ink/45"><tr>{heads.map((head) => <th key={head} className="px-4 py-3">{head}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index} className="border-t border-line">{row.map((cell, cellIndex) => <td key={cellIndex} className="px-4 py-3">{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function SupplierReturnPage() {
  const client = useQueryClient();
  const desk = useDesk();
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => api<{ items: Array<{ id: string; name: string }> }>('/api/v1/ops/suppliers') });
  const products = useQuery({ queryKey: ['products', 'all'], queryFn: () => api<{ items: Array<{ name: string; stockItems: Array<{ id: string; sku: string }> }> }>('/api/v1/products?limit=100') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<{ items: Array<{ id: string }> }>('/api/v1/branches?limit=20') });
  const branchId = desk.activeBranchId || desk.branchId || branches.data?.items[0]?.id || '';
  const locations = useQuery({
    queryKey: ['locations', branchId],
    enabled: Boolean(branchId),
    queryFn: () => api<{ items: Array<{ id: string; name: string; receivable: boolean }> }>(`/api/v1/locations?branchId=${branchId}&limit=20`),
  });
  const options = (products.data?.items ?? []).flatMap((product) => product.stockItems.map((item) => ({ id: item.id, label: `${product.name} · ${item.sku}` })));
  const [supplierId, setSupplierId] = useState('');
  const [stockItemId, setStockItemId] = useState('');
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState('Damaged on arrival');
  const [locationId, setLocationId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pickedLocation = locationId || locations.data?.items.find((item) => item.receivable)?.id || locations.data?.items[0]?.id || '';
  const rows = useQuery({ queryKey: ['desk', 'supplierReturn'], queryFn: () => api<{ items: RecordRow[] }>('/api/v1/desk/records?kind=supplierReturn') });
  const save = useMutation({
    mutationFn: () => api<RecordRow>('/api/v1/desk/supplier-returns', {
      method: 'POST',
      body: JSON.stringify({
        supplierId: supplierId || suppliers.data?.items[0]?.id,
        locationId: pickedLocation,
        stockItemId: stockItemId || options[0]?.id,
        qty: Number(qty),
        reason,
      }),
    }),
    onSuccess: async (row) => { setError(null); setNotice(`Returned ${qty} × ${row.title}.`); await client.invalidateQueries({ queryKey: ['desk', 'supplierReturn'] }); },
    onError: (err) => { setNotice(null); setError(err instanceof ApiError ? err.message : 'Could not save the supplier return.'); },
  });
  const returnItems = rows.data?.items ?? [];
  const returnKpis = recordKpis(returnItems);
  return (
    <div>
      <PageHeader title="Supplier returns" subtitle="Send stock back to a supplier. The quantity leaves the selected location." tabs={<ModuleTabs set="purchase" />} />
      <KpiGrid>
        <KpiCard tone="rose" icon={<Truck size={18} />} label="Returns" value={String(returnKpis.count)} hint="Sent back" />
        <KpiCard tone="amber" icon={<Banknote size={18} />} label="Value" value={<MoneyText paise={returnKpis.totalPaise} />} hint="At purchase price" />
        <KpiCard tone="navy" icon={<Users size={18} />} label="Suppliers" value={String(suppliers.data?.items.length ?? 0)} hint="Available vendors" />
        <KpiCard tone="sky" icon={<Package size={18} />} label="SKUs" value={String(options.length)} hint="Items on file" />
      </KpiGrid>
      <form className="mb-4 grid gap-2 surface p-4 md:grid-cols-6" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
        <select aria-label="Take stock from" className="rounded-lg border border-line px-3 py-2 text-sm" value={pickedLocation} onChange={(event) => setLocationId(event.target.value)}>
          {(locations.data?.items ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select className="rounded-lg border border-line px-3 py-2 text-sm" value={supplierId || suppliers.data?.items[0]?.id || ''} onChange={(event) => setSupplierId(event.target.value)}>{(suppliers.data?.items ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <select className="rounded-lg border border-line px-3 py-2 text-sm" value={stockItemId || options[0]?.id || ''} onChange={(event) => setStockItemId(event.target.value)}>{options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
        <input aria-label="Quantity" className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Qty" value={qty} onChange={(event) => setQty(event.target.value)} />
        <input aria-label="Reason" className="rounded-lg border border-line px-3 py-2 text-sm" value={reason} onChange={(event) => setReason(event.target.value)} />
        <Button type="submit" variant="orange" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Return stock'}</Button>
      </form>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="mb-3 text-sm text-emerald-700" role="status">{notice}</p> : null}
      <RecordTable rows={rows.data?.items ?? []} detail={(row) => `${Number(row.data?.qty ?? 0)} unit(s) · ${String(row.data?.reason ?? '')}${row.createdAt ? ` · ${formatIst(new Date(row.createdAt))}` : ''}`} action={(row) => labelOf(row.status)} />
    </div>
  );
}

export function LabelsPage() {
  const products = useQuery({ queryKey: ['products', 'all'], queryFn: () => api<{ items: Array<{ name: string; imageUrl?: string; stockItems: Array<{ id: string; sku: string; sellingPricePaise: number }> }> }>('/api/v1/products?limit=100') });
  const [picked, setPicked] = useState<string[]>([]);
  const [images, setImages] = useState<Record<string, string>>({});
  const [printMsg, setPrintMsg] = useState<string | null>(null);
  const items = (products.data?.items ?? []).flatMap((product) => product.stockItems.map((item) => ({ ...item, name: product.name, imageUrl: product.imageUrl ?? '' })));
  async function prepare() {
    const next: Record<string, string> = {};
    for (const item of items.filter((row) => picked.includes(row.id))) {
      next[item.id] = await QRCode.toDataURL(item.sku, { margin: 1, width: 140 });
    }
    setImages(next);
  }
  return (
    <div>
      <PageHeader title="Label sheets" subtitle="Choose products and print SKU labels together. A price change does not change the code." action={<Button variant="orange" onClick={() => { if (picked.length === 0) { setPrintMsg('Tick at least one item to print its label.'); return; } setPrintMsg(null); void prepare().then(() => window.setTimeout(() => window.print(), 50)); }}>Print selected</Button>} tabs={<ModuleTabs set="catalog" />} />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Tags size={18} />} label="SKUs" value={String(items.length)} hint="Label candidates" />
        <KpiCard tone="orange" icon={<Printer size={18} />} label="Selected" value={String(picked.length)} hint="Ready to print" />
        <KpiCard tone="emerald" icon={<CheckCircle2 size={18} />} label="Prepared" value={String(Object.keys(images).length)} hint="QR generated" />
        <KpiCard tone="sky" icon={<Layers size={18} />} label="Remaining" value={String(Math.max(items.length - picked.length, 0))} hint="Not selected" />
      </KpiGrid>
      {printMsg ? <p className="mb-3 text-sm text-red-700" role="alert">{printMsg}</p> : null}
      <div className="mb-4 grid gap-2 md:grid-cols-2">
        {items.map((item) => (
          <label key={item.id} className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm">
            <input type="checkbox" checked={picked.includes(item.id)} onChange={(event) => setPicked((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />
            <span className="font-semibold">{item.name}</span>
            <span className="font-mono text-xs text-ink/50">{item.sku}</span>
          </label>
        ))}
      </div>
      <div id="label-sheet" className="grid grid-cols-3 gap-3">
        {items.filter((item) => images[item.id]).map((item) => (
          <div key={item.id} className="rounded-xl border border-line bg-white p-3 text-center">
            {item.imageUrl ? <img src={item.imageUrl} alt="" className="mx-auto mb-1 h-16 w-16 object-contain" /> : null}
            <img src={images[item.id]} alt={`Label ${item.sku}`} className="mx-auto h-24 w-24" />
            <p className="mt-1 text-sm font-semibold">{item.name}</p>
            <p className="font-mono text-xs">{item.sku}</p>
            <MoneyText paise={item.sellingPricePaise} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CrmPage() {
  const dues = useQuery({ queryKey: ['dues'], queryFn: () => api<{ items: Array<{ id: string; number: string; customerName: string; customerPhone: string; balancePaise: number }> }>('/api/v1/desk/dues') });
  const customers = useQuery({ queryKey: ['customers', ''], queryFn: () => api<{ items: Array<{ id: string; name: string; phone: string | null }> }>('/api/v1/customers') });
  const [openId, setOpenId] = useState<string | null>(null);
  const profile = useQuery({
    queryKey: ['customer-profile', openId],
    enabled: Boolean(openId),
    queryFn: () => api<{ name: string; phone: string; email: string; gstin: string; walletPaise: number; duePaise: number; invoices: Array<{ id: string; number: string; totalPaise: number; balancePaise: number; status: string }> }>(`/api/v1/desk/customers/${openId}`),
  });
  const client = useQueryClient();
  const desk = useDesk();
  const [wallet, setWallet] = useState('');
  const [walletMethod, setWalletMethod] = useState('cash');
  const [walletReason, setWalletReason] = useState('');
  const [walletMsg, setWalletMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const addWallet = useMutation({
    mutationFn: (amountPaise: number) => api('/api/v1/desk/records', { method: 'POST', body: JSON.stringify({ kind: 'wallet', title: profile.data?.name ?? 'Wallet', amountPaise, refId: openId, branchId: desk.activeBranchId || desk.branchId || undefined, data: { method: walletMethod, reason: walletReason } }) }),
    onSuccess: async (_data, amountPaise) => {
      setWallet('');
      setWalletReason('');
      setWalletMsg({ ok: true, text: `Added ₹${(amountPaise / 100).toFixed(2)} to the wallet.` });
      await client.invalidateQueries({ queryKey: ['customer-profile', openId] });
    },
    onError: (err) => setWalletMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Could not add wallet credit.' }),
  });
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editGstin, setEditGstin] = useState('');
  const saveCustomer = useMutation({
    mutationFn: () => api(`/api/v1/desk/customers/${openId}`, { method: 'PATCH', body: JSON.stringify({ name: editName.trim(), phone: editPhone.trim(), email: editEmail.trim(), gstin: editGstin.trim() }) }),
    onSuccess: async () => {
      setEditing(false);
      setWalletMsg({ ok: true, text: 'Customer saved.' });
      await client.invalidateQueries({ queryKey: ['customer-profile', openId] });
      await client.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (err) => setWalletMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Could not save the customer.' }),
  });
  const submitWallet = () => {
    const amountPaise = parseInrToPaise(wallet);
    if (amountPaise == null || amountPaise < 1) { setWalletMsg({ ok: false, text: 'Enter a wallet amount in rupees, for example 500 or 499.50.' }); return; }
    if (walletReason.trim().length < 3) { setWalletMsg({ ok: false, text: 'Say why this wallet credit is being added.' }); return; }
    if (!window.confirm(`Add ₹${(amountPaise / 100).toFixed(2)} wallet credit for ${profile.data?.name ?? 'this customer'}, paid by ${walletMethod.toUpperCase()}?`)) return;
    addWallet.mutate(amountPaise);
  };
  const dueItems = dues.data?.items ?? [];
  const duePaise = dueItems.reduce((sum, row) => sum + row.balancePaise, 0);
  const customerCount = customers.data?.items.length ?? 0;
  return (
    <div>
      <PageHeader title="Customer desk" subtitle="Due balances, customer history, and wallet credit in one place." />
      <KpiGrid>
        <KpiCard tone="rose" icon={<Wallet size={18} />} label="Open dues" value={String(dueItems.length)} hint="Unpaid invoices" />
        <KpiCard tone="orange" icon={<Banknote size={18} />} label="Still due" value={<MoneyText paise={duePaise} />} hint="Total outstanding" />
        <KpiCard tone="navy" icon={<Users size={18} />} label="Customers" value={String(customerCount)} hint="Profiles on file" />
        <KpiCard tone="sky" icon={<Receipt size={18} />} label="Avg due" value={dueItems.length ? <MoneyText paise={Math.round(duePaise / dueItems.length)} /> : '—'} hint="Per open bill" />
      </KpiGrid>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="surface p-4">
          <p className="font-semibold">Due now</p>
          {(dues.data?.items ?? []).map((row) => (
            <p key={row.id} className="flex justify-between border-t border-line py-2 text-sm"><Link to={`/invoices/${row.id}`}>{row.number} · {row.customerName}</Link><MoneyText paise={row.balancePaise} /></p>
          ))}
          {dues.data?.items.length === 0 ? <p className="py-4 text-sm text-ink/45">No open dues.</p> : null}
        </section>
        <section className="surface p-4">
          <p className="font-semibold">Profiles</p>
          {(customers.data?.items ?? []).map((row) => (
            <button key={row.id} type="button" className="block w-full border-t border-line py-2 text-left text-sm" onClick={() => { setOpenId(row.id); setEditing(false); setWalletMsg(null); }}>{row.name} · {row.phone}</button>
          ))}
        </section>
      </div>
      {profile.data ? (
        <section className="mt-4 surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lg font-semibold">{profile.data.name}</p>
            <Button variant="ghost" onClick={() => { setEditing((open) => !open); setEditName(profile.data?.name ?? ''); setEditPhone(profile.data?.phone ?? ''); setEditEmail(profile.data?.email ?? ''); setEditGstin(profile.data?.gstin ?? ''); setWalletMsg(null); }}>{editing ? 'Cancel edit' : 'Edit customer'}</Button>
          </div>
          <p className="text-sm text-ink/55">{profile.data.phone} · {profile.data.email || 'No email'} · {profile.data.gstin || 'No GSTIN'}</p>
          {editing ? (
            <form
              className="mt-2 flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (editName.trim().length < 1) { setWalletMsg({ ok: false, text: 'Customer name cannot be blank.' }); return; }
                saveCustomer.mutate();
              }}
            >
              <input className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Customer name" placeholder="Name" value={editName} onChange={(event) => setEditName(event.target.value)} />
              <input className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Customer phone" placeholder="10-digit phone" value={editPhone} onChange={(event) => setEditPhone(event.target.value)} />
              <input className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Customer email" placeholder="Email" value={editEmail} onChange={(event) => setEditEmail(event.target.value)} />
              <input className="rounded-lg border border-line px-3 py-2 text-sm uppercase" aria-label="Customer GSTIN" placeholder="GSTIN, optional" value={editGstin} onChange={(event) => setEditGstin(event.target.value)} />
              <Button type="submit" variant="orange" disabled={saveCustomer.isPending}>Save customer</Button>
            </form>
          ) : null}
          <p className="mt-2 text-sm">Wallet <MoneyText paise={profile.data.walletPaise} /> · Due <MoneyText paise={profile.data.duePaise} /></p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Add wallet ₹" aria-label="Wallet amount in rupees" inputMode="decimal" value={wallet} onChange={(event) => setWallet(event.target.value)} />
            <select className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Paid by" value={walletMethod} onChange={(event) => setWalletMethod(event.target.value)}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="bank">Bank</option>
            </select>
            <input className="min-w-48 flex-1 rounded-lg border border-line px-3 py-2 text-sm" placeholder="Reason, e.g. advance for order" aria-label="Wallet reason" value={walletReason} onChange={(event) => setWalletReason(event.target.value)} />
            <Button variant="orange" disabled={addWallet.isPending} onClick={submitWallet}>Add credit</Button>
          </div>
          {walletMsg ? <p className={`mt-2 text-sm ${walletMsg.ok ? 'text-emerald-700' : 'text-red-700'}`} role="status">{walletMsg.text}</p> : null}
          <p className="mt-4 font-semibold">Purchase history for {profile.data.name}</p>
          {profile.data.invoices.map((row) => <p key={row.id} className="flex justify-between border-t border-line py-2 text-sm"><Link to={`/invoices/${row.id}`}>{row.number}</Link><span className={row.status === 'cancelled' ? 'text-mute' : undefined}><MoneyText paise={row.totalPaise} />{row.status === 'cancelled' ? ' · Cancelled' : row.balancePaise ? <> · <MoneyText paise={row.balancePaise} /> due</> : null}</span></p>)}
          {profile.data.invoices.length === 0 ? <p className="py-2 text-sm text-ink/45">No bills yet.</p> : null}
        </section>
      ) : null}
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <CompactRecords kind="customerGroup" title="Customer groups" hint="Group buyers and keep a discount note against the group." amountLabel="Discount %" namePlaceholder="Group name" />
        <CompactRecords kind="ticket" title="Support tickets" hint="Record a complaint and mark it done when it is closed." namePlaceholder="Customer or issue" />
      </div>
    </div>
  );
}

type BooksTab = 'overview' | 'money' | 'bank' | 'audit';

const BOOKS_TABS: Array<{ id: BooksTab; label: string }> = [
  { id: 'overview', label: 'P&L overview' },
  { id: 'money', label: 'Expense & income' },
  { id: 'bank', label: 'Bank & transfers' },
  { id: 'audit', label: 'Audit log' },
];

/** Compact money/HR record panel — no nested page hero. */
function CompactRecords({
  kind,
  title,
  hint,
  amountLabel = 'Amount ₹',
  namePlaceholder = 'Name',
  doneLabel = 'Mark done',
}: {
  kind: string;
  title: string;
  hint: string;
  amountLabel?: string;
  namePlaceholder?: string;
  doneLabel?: string;
}) {
  const client = useQueryClient();
  const desk = useDesk();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rows = useQuery({
    queryKey: ['desk', kind],
    queryFn: () => api<{ items: RecordRow[] }>(`/api/v1/desk/records?kind=${kind}`),
  });
  const create = useMutation({
    mutationFn: () =>
      api('/api/v1/desk/records', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          title: name,
          amountPaise: rupees(amount),
          branchId: desk.activeBranchId || desk.branchId || undefined,
          data: { note },
        }),
      }),
    onSuccess: async () => {
      setName('');
      setAmount('');
      setNote('');
      setError(null);
      await client.invalidateQueries({ queryKey: ['desk', kind] });
      await client.invalidateQueries({ queryKey: ['desk-books'] });
      await client.invalidateQueries({ queryKey: ['journals'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save.'),
  });
  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api(`/api/v1/desk/records/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['desk', kind] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not update.'),
  });
  const items = rows.data?.items ?? [];
  const showAmount = kind === 'expense' || kind === 'income' || kind === 'salary' || kind === 'payroll' || kind === 'transfer';

  return (
    <Surface className="mb-4">
      <div className="mb-3">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-mute">{hint}</p>
      </div>
      <form
        className="mb-3 grid gap-2 md:grid-cols-[1.3fr_0.7fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim().length < 2) {
            setError('Enter a name of at least 2 characters.');
            return;
          }
          create.mutate();
        }}
      >
        <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={namePlaceholder} value={name} onChange={(event) => setName(event.target.value)} />
        {showAmount ? (
          <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={amountLabel} value={amount} onChange={(event) => setAmount(event.target.value)} />
        ) : (
          <span />
        )}
        <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder="Note / date" value={note} onChange={(event) => setNote(event.target.value)} />
        <Button type="submit" variant="orange" disabled={create.isPending}>{create.isPending ? 'Saving…' : 'Save'}</Button>
      </form>
      {error ? <p className="mb-2 text-sm text-red-700">{error}</p> : null}
      {items.length === 0 ? <p className="py-4 text-sm text-mute">Nothing saved yet.</p> : null}
      {items.map((row) => (
        <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2.5 text-sm">
          <div>
            <p className="font-semibold">{row.title}</p>
            <p className="text-xs text-mute">{labelOf(row.status)}{row.data?.note ? ` · ${String(row.data.note)}` : ''}</p>
          </div>
          <div className="flex items-center gap-3">
            {showAmount ? <MoneyText paise={row.amountPaise} /> : null}
            {isOpenStatus(row.status) ? (
              <button type="button" className="font-semibold text-orange" onClick={() => update.mutate({ id: row.id, status: 'done' })}>
                {doneLabel}
              </button>
            ) : (
              <span className="text-mute">Settled</span>
            )}
          </div>
        </div>
      ))}
    </Surface>
  );
}

export function BooksDeskPage() {
  const client = useQueryClient();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const fallback: BooksTab = location.pathname.includes('/accounts') ? 'money' : 'overview';
  const tab = (BOOKS_TABS.some((item) => item.id === params.get('tab')) ? params.get('tab') : fallback) as BooksTab;
  const desk = useDesk();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const period = new URLSearchParams();
  if (desk.branchId) period.set('branchId', desk.branchId);
  if (from) period.set('from', from);
  if (to) period.set('to', to);
  const periodQuery = period.toString();
  const books = useQuery({ queryKey: ['desk-books', periodQuery], queryFn: () => api<{ accounts: Array<{ code: string; name: string; type: string; debitPaise: number; creditPaise: number; balancePaise: number }>; trialDebitPaise: number; trialCreditPaise: number; incomePaise: number; expensePaise: number; profitPaise: number; assetsPaise: number; liabilitiesPaise: number }>(`/api/v1/desk/books${periodQuery ? `?${periodQuery}` : ''}`) });
  const journals = useQuery({
    queryKey: ['journals'],
    queryFn: () => api<{ items: Array<{ id: string; number: string; sourceType: string; debitPaise: number; date: string }> }>('/api/v1/ops/journals'),
  });
  const audit = useQuery({
    queryKey: ['audit'],
    enabled: tab === 'audit',
    queryFn: () => api<{ items: Array<{ id: string; actorName: string | null; action: string; entity: string; createdAt: string }> }>('/api/v1/ops/audit'),
  });
  const data = books.data;

  function setTab(next: BooksTab) {
    const copy = new URLSearchParams(params);
    if (next === 'overview') copy.delete('tab');
    else copy.set('tab', next);
    setParams(copy, { replace: true });
  }

  return (
    <div className="page-enter">
      <PageHeader
        title="Books & accounts"
        subtitle="Record expenses and income, then review journals, trial balance, and bank moves."
        action={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { void books.refetch(); void journals.refetch(); void client.invalidateQueries({ queryKey: ['desk', 'expense'] }); }}>Refresh</Button>
            <Button variant="orange" onClick={() => setTab('money')}>Record expense</Button>
          </div>
        }
      />
      <KpiGrid>
        <KpiCard tone="emerald" icon={<Banknote size={18} />} label="Income" value={data ? <MoneyText paise={data.incomePaise} /> : '—'} hint="Booked revenue" />
        <KpiCard tone="rose" icon={<Receipt size={18} />} label="Expenses" value={data ? <MoneyText paise={data.expensePaise} /> : '—'} hint="Operating spend" />
        <KpiCard tone="orange" icon={<Wallet size={18} />} label="Profit" value={data ? <MoneyText paise={data.profitPaise} /> : '—'} hint="Income − expense" />
        <KpiCard tone="navy" icon={<Layers size={18} />} label="Assets" value={data ? <MoneyText paise={data.assetsPaise} /> : '—'} hint={`${journals.data?.items.length ?? 0} journals`} />
      </KpiGrid>
      <div className="mb-4 flex flex-wrap gap-2">
        <input aria-label="From" className="rounded-lg border border-line px-3 py-2 text-sm" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <input aria-label="To" className="rounded-lg border border-line px-3 py-2 text-sm" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </div>
      <nav aria-label="Books views" className="no-scrollbar mb-4 flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1.5 shadow-sm">
        {BOOKS_TABS.map((item) => (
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

      {tab === 'overview' ? (
        <>
          <div className="mb-4 overflow-hidden surface">
            <p className="border-b border-line px-4 py-3 font-semibold">Recent journals</p>
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f8fafc] text-[11px] uppercase text-ink/45"><tr><th className="px-4 py-3">Journal</th><th className="px-3 py-3">Source</th><th className="px-4 py-3 text-right">Amount</th></tr></thead>
              <tbody>
                {(journals.data?.items ?? []).slice(0, 30).map((row) => (
                  <tr key={row.id} className="border-t border-line"><td className="px-4 py-3 font-semibold">{row.number}</td><td className="px-3 py-3">{labelOf(row.sourceType)}</td><td className="px-4 py-3 text-right"><MoneyText paise={row.debitPaise} /></td></tr>
                ))}
              </tbody>
            </table>
            {(journals.data?.items.length ?? 0) === 0 ? <p className="px-4 py-6 text-sm text-mute">No journals yet — record an expense or sell from POS.</p> : null}
          </div>
          <div className="overflow-hidden surface">
            <p className="border-b border-line px-4 py-3 font-semibold">Trial balance</p>
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f8fafc] text-[11px] uppercase text-ink/45"><tr><th className="px-4 py-3">Account</th><th>Type</th><th className="text-right">Debit</th><th className="px-4 text-right">Credit</th></tr></thead>
              <tbody>
                {(data?.accounts ?? []).map((row) => (
                  <tr key={row.code} className="border-t border-line"><td className="px-4 py-2 font-semibold">{row.name}</td><td>{labelOf(row.type)}</td><td className="text-right"><MoneyText paise={row.debitPaise} /></td><td className="px-4 text-right"><MoneyText paise={row.creditPaise} /></td></tr>
                ))}
              </tbody>
            </table>
            {data ? (
              <p className="border-t border-line px-4 py-3 text-sm">
                Trial debit <MoneyText paise={data.trialDebitPaise} /> · credit <MoneyText paise={data.trialCreditPaise} />
                {' · '}
                {data.trialDebitPaise === data.trialCreditPaise ? 'Balanced' : 'Out of balance'}
                {' · Liabilities '}
                <MoneyText paise={data.liabilitiesPaise} />
              </p>
            ) : null}
          </div>
        </>
      ) : null}

      {tab === 'money' ? (
        <>
          <CompactRecords kind="expense" title="Shop expenses" hint="Posts to the expense ledger and reduces branch cash when you save." namePlaceholder="Expense (rent, power…)" doneLabel="Close" />
          <CompactRecords kind="income" title="Other income" hint="Income that did not come from a counter bill (scrap, interest…)." namePlaceholder="Income source" doneLabel="Close" />
        </>
      ) : null}

      {tab === 'bank' ? (
        <>
          <CompactRecords kind="bankAccount" title="Bank accounts" hint="Names used for card settlement and transfers." namePlaceholder="Bank / account name" amountLabel="" doneLabel="Archive" />
          <CompactRecords kind="transfer" title="Cash ↔ bank transfers" hint="Record money moved between till cash and bank." namePlaceholder="Transfer note" doneLabel="Posted" />
        </>
      ) : null}

      {tab === 'audit' ? (
        <Surface>
          <p className="mb-2 font-semibold">Audit log</p>
          {(audit.data?.items ?? []).map((row) => (
            <p key={row.id} className="border-t border-line py-2 text-sm">{row.actorName ?? 'System'} · {row.action} · {row.entity} · {formatIst(new Date(row.createdAt))}</p>
          ))}
          {audit.data && audit.data.items.length === 0 ? <p className="py-6 text-sm text-mute">No audit rows yet.</p> : null}
        </Surface>
      ) : null}
    </div>
  );
}

export function ReportsDeskPage() {
  const desk = useDesk();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const period = new URLSearchParams();
  if (desk.branchId) period.set('branchId', desk.branchId);
  if (from) period.set('from', from);
  if (to) period.set('to', to);
  const periodQuery = period.toString();
  const rangeError = from && to && from > to ? 'The from date must be on or before the to date.' : null;
  const report = useQuery({ queryKey: ['desk-reports', periodQuery], enabled: !rangeError, queryFn: () => api<{ productSales: Array<{ sku: string; name: string; qty: number; amountPaise: number }>; topCustomers: Array<{ name: string; amountPaise: number }>; tax: { taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number }; creditNotes: Array<{ id: string; number: string; invoiceNumber: string; totalPaise: number }>; salesPaise: number; invoiceCount: number }>(`/api/v1/desk/reports${periodQuery ? `?${periodQuery}` : ''}`) });
  const data = rangeError ? undefined : report.data;
  const [tab, setTab] = useState<'products' | 'customers' | 'returns' | 'tax'>('products');
  const [find, setFind] = useState('');
  function download(kind: string) {
    void api<{ csv: string }>(`/api/v1/desk/export/${kind}`).then((body) => {
      const blob = new Blob([body.csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${kind}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    });
  }
  const q = find.trim().toLowerCase();
  return (
    <div className="page-enter">
      <PageHeader
        title="Statements"
        subtitle="Product sales, top customers, GST totals, and credit notes — export or jump to the live list."
        action={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void report.refetch()}>Refresh</Button>
            <Button onClick={() => download('tax')}>GST CSV</Button>
            <Button onClick={() => download('products')}>Products CSV</Button>
            <Button variant="orange" onClick={() => download('customers')}>Customers CSV</Button>
          </div>
        }
      />
      <KpiGrid>
        <KpiCard tone="orange" icon={<Banknote size={18} />} label="Sales" value={data ? <MoneyText paise={data.salesPaise} /> : '—'} hint={`${data?.invoiceCount ?? '—'} invoices`} />
        <KpiCard tone="sky" icon={<Receipt size={18} />} label="Taxable" value={data ? <MoneyText paise={data.tax.taxablePaise} /> : '—'} hint="Before GST" />
        <KpiCard tone="emerald" icon={<FileText size={18} />} label="CGST" value={data ? <MoneyText paise={data.tax.cgstPaise} /> : '—'} hint="Central tax" />
        <KpiCard tone="navy" icon={<Layers size={18} />} label="SGST + IGST" value={data ? <MoneyText paise={data.tax.sgstPaise + data.tax.igstPaise} /> : '—'} hint="State / interstate" />
      </KpiGrid>
      <div className="mb-4 flex flex-wrap gap-2">
        <input aria-label="From" className="rounded-lg border border-line px-3 py-2 text-sm" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <input aria-label="To" className="rounded-lg border border-line px-3 py-2 text-sm" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </div>
      {rangeError || report.error ? <p className="mb-3 text-sm text-red-700" role="alert">{rangeError ?? (report.error instanceof ApiError ? report.error.message : 'Could not load statements.')}</p> : null}
      <nav aria-label="Statement views" className="no-scrollbar mb-4 flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1.5 shadow-sm">
        {([
          { id: 'products', label: 'Product sales' },
          { id: 'customers', label: 'Top customers' },
          { id: 'returns', label: 'Credit notes' },
          { id: 'tax', label: 'Tax totals' },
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
        <input className="min-w-[220px] flex-1 px-3 text-sm" placeholder="Filter this list" value={find} onChange={(event) => setFind(event.target.value)} />
        {tab === 'products' ? <Link className="rounded-full bg-orange/10 px-3 py-1 text-xs font-bold text-orangeDark" to="/products">Open products</Link> : null}
        {tab === 'customers' ? <Link className="rounded-full bg-orange/10 px-3 py-1 text-xs font-bold text-orangeDark" to="/customers">Open customers</Link> : null}
        {tab === 'returns' ? <Link className="rounded-full bg-orange/10 px-3 py-1 text-xs font-bold text-orangeDark" to="/reports">Open reports</Link> : null}
      </FilterBar>
      {tab === 'products' ? (
        <Surface>
          {(data?.productSales ?? []).filter((row) => !q || `${row.name} ${row.sku}`.toLowerCase().includes(q)).map((row) => (
            <div key={row.sku} className="flex justify-between gap-2 border-t border-line py-2 text-sm first:border-0">
              <span>{row.name} · {row.sku} · {row.qty} sold</span>
              <MoneyText paise={row.amountPaise} />
            </div>
          ))}
          {data && data.productSales.length === 0 ? <p className="py-6 text-sm text-mute">No product sales yet.</p> : null}
        </Surface>
      ) : null}
      {tab === 'customers' ? (
        <Surface>
          {(data?.topCustomers ?? []).filter((row) => !q || row.name.toLowerCase().includes(q)).map((row) => (
            <div key={row.name} className="flex justify-between gap-2 border-t border-line py-2 text-sm first:border-0">
              <Link className="font-semibold text-orange" to="/customers">{row.name}</Link>
              <MoneyText paise={row.amountPaise} />
            </div>
          ))}
          {data && data.topCustomers.length === 0 ? <p className="py-6 text-sm text-mute">No customer sales yet.</p> : null}
        </Surface>
      ) : null}
      {tab === 'returns' ? (
        <Surface>
          {(data?.creditNotes ?? []).filter((row) => !q || `${row.number} ${row.invoiceNumber}`.toLowerCase().includes(q)).map((row) => (
            <div key={row.id} className="flex justify-between gap-2 border-t border-line py-2 text-sm first:border-0">
              <span>{row.number} · bill {row.invoiceNumber}</span>
              <MoneyText paise={row.totalPaise} />
            </div>
          ))}
          {data && data.creditNotes.length === 0 ? <p className="py-6 text-sm text-mute">No credit notes yet.</p> : null}
        </Surface>
      ) : null}
      {tab === 'tax' ? (
        <Surface>
          <p className="mb-2 text-sm">Taxable <MoneyText paise={data?.tax.taxablePaise ?? 0} /></p>
          <p className="border-t border-line py-2 text-sm">CGST <MoneyText paise={data?.tax.cgstPaise ?? 0} /></p>
          <p className="border-t border-line py-2 text-sm">SGST <MoneyText paise={data?.tax.sgstPaise ?? 0} /></p>
          <p className="border-t border-line py-2 text-sm">IGST <MoneyText paise={data?.tax.igstPaise ?? 0} /></p>
          <Button className="mt-3" variant="orange" onClick={() => download('tax')}>Download GST CSV</Button>
        </Surface>
      ) : null}
    </div>
  );
}

type PeopleTab = 'attendance' | 'holiday' | 'department' | 'salary' | 'payroll';

const PEOPLE_TABS: Array<{ id: PeopleTab; label: string; kind: string }> = [
  { id: 'attendance', label: 'Attendance', kind: 'attendance' },
  { id: 'holiday', label: 'Holidays', kind: 'holiday' },
  { id: 'department', label: 'Departments', kind: 'department' },
  { id: 'salary', label: 'Salaries', kind: 'salary' },
  { id: 'payroll', label: 'Payroll', kind: 'payroll' },
];

export function PeoplePage() {
  const client = useQueryClient();
  const desk = useDesk();
  const [params, setParams] = useSearchParams();
  const tab = (PEOPLE_TABS.some((item) => item.id === params.get('tab')) ? params.get('tab') : 'attendance') as PeopleTab;
  const [find, setFind] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'done'>('open');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const queries = useQueries({
    queries: PEOPLE_TABS.map((item) => ({
      queryKey: ['desk', item.kind],
      queryFn: () => api<{ items: RecordRow[] }>(`/api/v1/desk/records?kind=${item.kind}`),
    })),
  });

  const byKind = useMemo(() => {
    const map: Record<string, RecordRow[]> = {};
    PEOPLE_TABS.forEach((item, index) => {
      map[item.kind] = queries[index]?.data?.items ?? [];
    });
    return map;
  }, [queries]);

  const allItems = useMemo(() => PEOPLE_TABS.flatMap((item) => byKind[item.kind] ?? []), [byKind]);
  const presentToday = (byKind.attendance ?? []).filter((row) => isOpenStatus(row.status)).length;
  const openPayroll = (byKind.payroll ?? []).filter((row) => isOpenStatus(row.status)).length;
  const salaryBook = (byKind.salary ?? []).reduce((sum, row) => sum + (row.amountPaise || 0), 0);
  const deptCount = (byKind.department ?? []).length;

  const activeKind = PEOPLE_TABS.find((item) => item.id === tab)?.kind ?? 'attendance';
  const activeRows = useMemo(() => {
    return (byKind[activeKind] ?? [])
      .filter((row) => {
        if (statusFilter === 'open' && !isOpenStatus(row.status)) return false;
        if (statusFilter === 'done' && isOpenStatus(row.status)) return false;
        if (!find.trim()) return true;
        return `${row.title} ${String(row.data?.note ?? '')}`.toLowerCase().includes(find.trim().toLowerCase());
      })
      .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
  }, [activeKind, byKind, find, statusFilter]);

  function setTab(next: PeopleTab) {
    const copy = new URLSearchParams(params);
    if (next === 'attendance') copy.delete('tab');
    else copy.set('tab', next);
    setParams(copy, { replace: true });
    setError(null);
  }

  const create = useMutation({
    mutationFn: () =>
      api('/api/v1/desk/records', {
        method: 'POST',
        body: JSON.stringify({
          kind: activeKind,
          title: name,
          amountPaise: tab === 'salary' || tab === 'payroll' ? rupees(amount) : 0,
          branchId: desk.activeBranchId || desk.branchId || undefined,
          data: { note },
        }),
      }),
    onSuccess: async () => {
      setName('');
      setAmount('');
      setNote('');
      setError(null);
      await client.invalidateQueries({ queryKey: ['desk', activeKind] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save.'),
  });

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api(`/api/v1/desk/records/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: async () => {
      setError(null);
      await client.invalidateQueries({ queryKey: ['desk', activeKind] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not update.'),
  });

  const placeholders = {
    attendance: { name: 'Staff name', note: 'Shift / in time', amount: '', action: 'Clock in', done: 'Clock out' },
    holiday: { name: 'Holiday name', note: 'Date (YYYY-MM-DD)', amount: '', action: 'Add holiday', done: 'Archive' },
    department: { name: 'Department name', note: 'Manager or floor', amount: '', action: 'Add department', done: 'Archive' },
    salary: { name: 'Staff name', note: 'Month (e.g. 2026-04)', amount: 'Monthly ₹', action: 'Save salary', done: 'Confirm' },
    payroll: { name: 'Payroll run name', note: 'Period covered', amount: 'Total ₹', action: 'Create run', done: 'Mark paid' },
  }[tab];

  return (
    <div className="page-enter">
      <PageHeader
        title="People"
        subtitle="Attendance, holidays, departments, salaries, and payroll runs for the branch."
        action={
          <Button
            variant="orange"
            onClick={() => {
              document.getElementById('people-create')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              (document.getElementById('people-name') as HTMLInputElement | null)?.focus();
            }}
          >
            {placeholders.action}
          </Button>
        }
      />
      <KpiGrid>
        <KpiCard tone="emerald" icon={<Users size={18} />} label="Present" value={String(presentToday)} hint="Open attendance" />
        <KpiCard tone="amber" icon={<Wallet size={18} />} label="Payroll open" value={String(openPayroll)} hint="Runs not paid" />
        <KpiCard tone="orange" icon={<Banknote size={18} />} label="Salary book" value={<MoneyText paise={salaryBook} />} hint="Monthly salaries" />
        <KpiCard tone="navy" icon={<FolderTree size={18} />} label="Departments" value={String(deptCount)} hint={`${allItems.length} HR records`} />
      </KpiGrid>

      <nav aria-label="People views" className="no-scrollbar mb-4 flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1.5 shadow-sm">
        {PEOPLE_TABS.map((item) => (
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

      <form
        id="people-create"
        className="surface mb-4 grid gap-2 p-4 md:grid-cols-[1.3fr_0.7fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim().length < 2) {
            setError('Enter a name of at least 2 characters.');
            return;
          }
          create.mutate();
        }}
      >
        <input id="people-name" className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={placeholders.name} value={name} onChange={(event) => setName(event.target.value)} />
        {tab === 'salary' || tab === 'payroll' ? (
          <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={placeholders.amount} value={amount} onChange={(event) => setAmount(event.target.value)} />
        ) : (
          <span className="hidden md:block" />
        )}
        <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={placeholders.note} value={note} onChange={(event) => setNote(event.target.value)} />
        <Button type="submit" variant="orange" disabled={create.isPending}>{create.isPending ? 'Saving…' : placeholders.action}</Button>
      </form>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}

      <FilterBar>
        <input className="min-w-[220px] flex-1 px-3 text-sm" placeholder="Filter by name or note" value={find} onChange={(event) => setFind(event.target.value)} />
        <FilterChip active={statusFilter === 'all'} onClick={() => setStatusFilter('all')}>All</FilterChip>
        <FilterChip active={statusFilter === 'open'} onClick={() => setStatusFilter('open')} tone="orange">Open</FilterChip>
        <FilterChip active={statusFilter === 'done'} onClick={() => setStatusFilter('done')}>Settled</FilterChip>
        {tab === 'attendance' ? <Link className="rounded-full bg-orange/10 px-3 py-1 text-xs font-bold text-orangeDark" to="/staff">Manage logins</Link> : null}
      </FilterBar>

      <DataTable
        columns={['Name', 'Status', { label: 'Amount', align: 'right' }, 'Actions']}
        empty={activeRows.length === 0 ? <p className="px-4 py-8 text-sm text-mute">Nothing here yet — use the form above.</p> : null}
      >
        {activeRows.map((row) => (
          <tr key={row.id}>
            <Td className="font-semibold">
              {row.title}
              <div className="text-xs font-normal text-mute">{String(row.data?.note ?? '')}</div>
            </Td>
            <Td><span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${statusTone(row.status)}`}>{statusLabel(row.status)}</span></Td>
            <Td align="right">{tab === 'salary' || tab === 'payroll' ? <MoneyText paise={row.amountPaise} /> : '—'}</Td>
            <Td>
              {isOpenStatus(row.status) ? (
                <button type="button" className="text-sm font-semibold text-orange" onClick={() => update.mutate({ id: row.id, status: 'done' })}>
                  {placeholders.done}
                </button>
              ) : (
                <span className="text-sm text-mute">Settled</span>
              )}
            </Td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}

type OfficeTab = 'work' | 'projects' | 'approvals' | 'notes' | 'calendar' | 'documents' | 'messages';

const OFFICE_TABS: Array<{ id: OfficeTab; label: string; kinds: string[] }> = [
  { id: 'work', label: 'Work board', kinds: ['todo', 'task'] },
  { id: 'projects', label: 'Projects', kinds: ['project'] },
  { id: 'approvals', label: 'Approvals', kinds: ['approval'] },
  { id: 'notes', label: 'Notes', kinds: ['note'] },
  { id: 'calendar', label: 'Calendar', kinds: ['event'] },
  { id: 'documents', label: 'Documents', kinds: ['document'] },
  { id: 'messages', label: 'Messages', kinds: ['message'] },
];

const OFFICE_KINDS = ['todo', 'task', 'project', 'approval', 'note', 'event', 'document', 'message'] as const;

const PRIORITIES = [
  { id: 'high', label: 'High' },
  { id: 'normal', label: 'Normal' },
  { id: 'low', label: 'Low' },
] as const;

function officeKindForTab(tab: OfficeTab): string {
  if (tab === 'work') return 'todo';
  if (tab === 'projects') return 'project';
  if (tab === 'approvals') return 'approval';
  if (tab === 'notes') return 'note';
  if (tab === 'calendar') return 'event';
  if (tab === 'documents') return 'document';
  return 'message';
}

function priorityTone(priority: string) {
  if (priority === 'high') return 'bg-rose-50 text-rose-700';
  if (priority === 'low') return 'bg-slate-100 text-slate-600';
  return 'bg-amber-50 text-amber-800';
}

function statusTone(status: string) {
  if (status === 'done' || status === 'approved' || status === 'closed') return 'bg-emerald-50 text-emerald-700';
  if (status === 'rejected') return 'bg-rose-50 text-rose-700';
  if (status === 'in_progress') return 'bg-sky-50 text-sky-800';
  return 'bg-amber-50 text-amber-800';
}

function statusLabel(status: string) {
  if (status === 'in_progress') return 'In progress';
  return status.replace(/_/g, ' ');
}

/** Farm-X-style office desk: one board, tabs, priorities, due dates, approve/reject. */
export function OfficePage() {
  const client = useQueryClient();
  const desk = useDesk();
  const [params, setParams] = useSearchParams();
  const tab = (OFFICE_TABS.some((item) => item.id === params.get('tab')) ? params.get('tab') : 'work') as OfficeTab;
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'done'>('open');
  const [find, setFind] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [assignee, setAssignee] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<'high' | 'normal' | 'low'>('normal');
  const [workKind, setWorkKind] = useState<'todo' | 'task'>('todo');
  const [error, setError] = useState<string | null>(null);

  const queries = useQueries({
    queries: OFFICE_KINDS.map((kind) => ({
      queryKey: ['desk', kind],
      queryFn: () => api<{ items: RecordRow[] }>(`/api/v1/desk/records?kind=${kind}`),
    })),
  });

  const byKind = useMemo(() => {
    const map: Record<string, RecordRow[]> = {};
    OFFICE_KINDS.forEach((kind, index) => {
      map[kind] = queries[index]?.data?.items ?? [];
    });
    return map;
  }, [queries]);

  const allItems = useMemo(() => OFFICE_KINDS.flatMap((kind) => byKind[kind] ?? []), [byKind]);
  const openCount = allItems.filter((row) => isOpenStatus(row.status)).length;
  const waitingApprovals = (byKind.approval ?? []).filter((row) => row.status === 'open').length;
  const dueSoon = allItems.filter((row) => {
    const due = String(row.data?.dueDate ?? '');
    if (!due || !isOpenStatus(row.status)) return false;
    const day = new Date(due);
    if (Number.isNaN(day.getTime())) return false;
    const diff = day.getTime() - Date.now();
    return diff >= 0 && diff <= 3 * 24 * 60 * 60 * 1000;
  }).length;
  const highPriority = allItems.filter((row) => isOpenStatus(row.status) && row.data?.priority === 'high').length;

  const activeKinds = OFFICE_TABS.find((item) => item.id === tab)?.kinds ?? ['todo'];
  const activeRows = useMemo(() => {
    const rows = activeKinds.flatMap((kind) => (byKind[kind] ?? []).map((row) => ({ ...row, kind })));
    return rows
      .filter((row) => {
        if (statusFilter === 'open' && !isOpenStatus(row.status)) return false;
        if (statusFilter === 'done' && isOpenStatus(row.status)) return false;
        if (!find.trim()) return true;
        const hay = `${row.title} ${String(row.data?.note ?? '')} ${String(row.data?.assignee ?? '')}`.toLowerCase();
        return hay.includes(find.trim().toLowerCase());
      })
      .sort((a, b) => {
        const rank = (row: RecordRow) => (row.data?.priority === 'high' ? 0 : row.data?.priority === 'low' ? 2 : 1);
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        return String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));
      });
  }, [activeKinds, byKind, find, statusFilter]);

  const board = useMemo(() => {
    if (tab !== 'work') return null;
    return {
      open: activeRows.filter((row) => row.status === 'open'),
      progress: activeRows.filter((row) => row.status === 'in_progress'),
      done: activeRows.filter((row) => SETTLED.has(row.status)),
    };
  }, [activeRows, tab]);

  function setTab(next: OfficeTab) {
    const copy = new URLSearchParams(params);
    if (next === 'work') copy.delete('tab');
    else copy.set('tab', next);
    setParams(copy, { replace: true });
    setError(null);
  }

  const invalidate = async () => {
    await Promise.all(activeKinds.map((kind) => client.invalidateQueries({ queryKey: ['desk', kind] })));
    await client.invalidateQueries({ queryKey: ['desk', 'approval'] });
  };

  const create = useMutation({
    mutationFn: () => {
      const kind = tab === 'work' ? workKind : officeKindForTab(tab);
      const amountPaise = tab === 'projects' || tab === 'approvals' ? rupees(amount) : 0;
      return api('/api/v1/desk/records', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          title,
          amountPaise,
          branchId: desk.activeBranchId || desk.branchId || undefined,
          data: {
            note,
            assignee: assignee.trim() || undefined,
            dueDate: dueDate || undefined,
            priority: tab === 'work' || tab === 'approvals' ? priority : undefined,
            date: tab === 'calendar' ? dueDate || undefined : undefined,
            location: tab === 'documents' ? note : undefined,
            to: tab === 'messages' ? assignee.trim() || undefined : undefined,
          },
        }),
      });
    },
    onSuccess: async () => {
      setTitle('');
      setNote('');
      setAmount('');
      setAssignee('');
      setDueDate('');
      setPriority('normal');
      setError(null);
      await invalidate();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save this office item.'),
  });

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api(`/api/v1/desk/records/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: async () => {
      setError(null);
      await invalidate();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not update this item.'),
  });

  const placeholders = {
    work: { title: 'What needs doing?', note: 'Details for the counter or office', amount: '' },
    projects: { title: 'Project name', note: 'Customer or scope note', amount: 'Value ₹' },
    approvals: { title: 'What needs approval?', note: 'Why a manager should review this', amount: 'Amount ₹' },
    notes: { title: 'Note title', note: 'Details (add customer name or phone if useful)', amount: '' },
    calendar: { title: 'Event name', note: 'Where / who', amount: '' },
    documents: { title: 'Document name', note: 'Where it is kept', amount: '' },
    messages: { title: 'Message subject', note: 'Message for the next shift', amount: '' },
  }[tab];

  return (
    <div className="page-enter">
      <PageHeader
        title="Office desk"
        subtitle="Projects, tasks, approvals, notes, and shift handovers in one board."
        live
        action={
          <Button
            variant="orange"
            onClick={() => {
              const form = document.getElementById('office-create');
              form?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              (document.getElementById('office-title') as HTMLInputElement | null)?.focus();
            }}
          >
            New item
          </Button>
        }
      />

      <KpiGrid>
        <KpiCard tone="navy" icon={<ClipboardList size={18} />} label="Open items" value={String(openCount)} hint="Across the office desk" />
        <KpiCard tone="rose" icon={<ShieldCheck size={18} />} label="Approvals" value={String(waitingApprovals)} hint="Waiting on a manager" />
        <KpiCard tone="amber" icon={<AlertTriangle size={18} />} label="Due in 3 days" value={String(dueSoon)} hint="Dated open work" />
        <KpiCard tone="orange" icon={<CircleDot size={18} />} label="High priority" value={String(highPriority)} hint="Needs attention first" />
      </KpiGrid>

      <nav aria-label="Office views" className="no-scrollbar mb-4 flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1.5 shadow-sm">
        {OFFICE_TABS.map((item) => (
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

      <form
        id="office-create"
        className="surface mb-4 grid gap-2 p-4 md:grid-cols-2 xl:grid-cols-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (title.trim().length < 2) {
            setError('Give this item a name of at least 2 characters.');
            return;
          }
          create.mutate();
        }}
      >
        {tab === 'work' ? (
          <select className="rounded-[10px] border border-line px-3 py-2 text-sm" value={workKind} onChange={(event) => setWorkKind(event.target.value as 'todo' | 'task')}>
            <option value="todo">To-do</option>
            <option value="task">Assigned task</option>
          </select>
        ) : null}
        <input id="office-title" className="rounded-[10px] border border-line px-3 py-2 text-sm md:col-span-2" placeholder={placeholders.title} value={title} onChange={(event) => setTitle(event.target.value)} />
        {(tab === 'work' || tab === 'messages' || tab === 'approvals') ? (
          <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={tab === 'messages' ? 'To (name)' : 'Assignee'} value={assignee} onChange={(event) => setAssignee(event.target.value)} />
        ) : null}
        {(tab === 'work' || tab === 'calendar' || tab === 'approvals') ? (
          <input type="date" className="rounded-[10px] border border-line px-3 py-2 text-sm" value={dueDate} onChange={(event) => setDueDate(event.target.value)} aria-label={tab === 'calendar' ? 'Event date' : 'Due date'} />
        ) : null}
        {(tab === 'work' || tab === 'approvals') ? (
          <select className="rounded-[10px] border border-line px-3 py-2 text-sm" value={priority} onChange={(event) => setPriority(event.target.value as 'high' | 'normal' | 'low')}>
            {PRIORITIES.map((item) => (
              <option key={item.id} value={item.id}>{item.label} priority</option>
            ))}
          </select>
        ) : null}
        {(tab === 'projects' || tab === 'approvals') ? (
          <input className="rounded-[10px] border border-line px-3 py-2 text-sm" placeholder={placeholders.amount} value={amount} onChange={(event) => setAmount(event.target.value)} />
        ) : null}
        <input className="rounded-[10px] border border-line px-3 py-2 text-sm md:col-span-2" placeholder={placeholders.note} value={note} onChange={(event) => setNote(event.target.value)} />
        <Button type="submit" variant="orange" disabled={create.isPending} className="xl:col-span-1">
          {create.isPending ? 'Saving…' : 'Save'}
        </Button>
      </form>
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}

      <FilterBar>
        <input className="min-w-[220px] flex-1 px-3 text-sm" placeholder="Filter by title, note, or person" value={find} onChange={(event) => setFind(event.target.value)} />
        <FilterChip active={statusFilter === 'all'} onClick={() => setStatusFilter('all')}>All</FilterChip>
        <FilterChip active={statusFilter === 'open'} onClick={() => setStatusFilter('open')} tone="orange">Open</FilterChip>
        <FilterChip active={statusFilter === 'done'} onClick={() => setStatusFilter('done')}>Settled</FilterChip>
        <span className="rounded-full bg-orange/10 px-3 py-1 text-xs font-bold text-orangeDark">{activeRows.length} shown</span>
      </FilterBar>

      {tab === 'work' && board ? (
        <div className="mb-4 grid gap-3 xl:grid-cols-3">
          {(
            [
              { key: 'open', title: 'Assigned', icon: <ListTodo size={16} />, rows: board.open },
              { key: 'progress', title: 'In progress', icon: <CircleDot size={16} />, rows: board.progress },
              { key: 'done', title: 'Completed', icon: <CheckCircle2 size={16} />, rows: board.done },
            ] as const
          ).map((column) => (
            <Surface key={column.key} className="min-h-[220px]">
              <div className="mb-3 flex items-center justify-between">
                <p className="flex items-center gap-2 text-sm font-semibold">{column.icon}{column.title}</p>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-mute">{column.rows.length}</span>
              </div>
              <div className="space-y-2">
                {column.rows.map((row) => (
                  <article key={row.id} className="rounded-xl border border-line bg-canvas/60 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold">{row.title}</p>
                        <p className="mt-0.5 text-xs capitalize text-mute">{row.kind}{row.data?.assignee ? ` · ${String(row.data.assignee)}` : ''}</p>
                      </div>
                      {row.data?.priority ? <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${priorityTone(String(row.data.priority))}`}>{String(row.data.priority)}</span> : null}
                    </div>
                    {row.data?.note ? <p className="mt-2 text-xs text-mute">{String(row.data.note)}</p> : null}
                    {row.data?.dueDate ? <p className="mt-2 text-[11px] font-semibold text-ink/60">Due {String(row.data.dueDate)}</p> : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {row.status === 'open' ? <button type="button" className="text-xs font-bold text-orange" onClick={() => update.mutate({ id: row.id, status: 'in_progress' })}>Start</button> : null}
                      {isOpenStatus(row.status) ? <button type="button" className="text-xs font-bold text-emerald-700" onClick={() => update.mutate({ id: row.id, status: 'done' })}>Mark done</button> : null}
                      {SETTLED.has(row.status) ? <button type="button" className="text-xs font-bold text-mute" onClick={() => update.mutate({ id: row.id, status: 'open' })}>Reopen</button> : null}
                    </div>
                  </article>
                ))}
                {column.rows.length === 0 ? <p className="py-6 text-center text-sm text-mute">Nothing here.</p> : null}
              </div>
            </Surface>
          ))}
        </div>
      ) : (
        <DataTable
          columns={['Item', 'Meta', 'Status', { label: 'Value', align: 'right' }, 'Actions']}
          empty={activeRows.length === 0 ? <p className="px-4 py-8 text-sm text-mute">Nothing in this view yet. Add one above.</p> : null}
        >
          {activeRows.map((row) => (
            <tr key={row.id}>
              <Td className="font-semibold">
                <span className="inline-flex items-center gap-2">
                  {tab === 'projects' ? <FolderKanban size={14} className="text-mute" /> : null}
                  {tab === 'approvals' ? <ShieldCheck size={14} className="text-mute" /> : null}
                  {tab === 'notes' ? <StickyNote size={14} className="text-mute" /> : null}
                  {tab === 'calendar' ? <CalendarDays size={14} className="text-mute" /> : null}
                  {tab === 'documents' ? <FileText size={14} className="text-mute" /> : null}
                  {tab === 'messages' ? <MessageSquare size={14} className="text-mute" /> : null}
                  {row.title}
                </span>
                {row.data?.note ? <div className="mt-1 text-xs font-normal text-mute">{String(row.data.note)}</div> : null}
              </Td>
              <Td className="text-xs text-mute">
                {row.data?.assignee || row.data?.to ? <div>{String(row.data.assignee ?? row.data.to)}</div> : null}
                {row.data?.dueDate || row.data?.date ? <div>Due {String(row.data.dueDate ?? row.data.date)}</div> : null}
                {row.data?.priority ? <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${priorityTone(String(row.data.priority))}`}>{String(row.data.priority)}</span> : null}
                {row.createdAt ? <div className="mt-1">{formatIst(new Date(row.createdAt))}</div> : null}
              </Td>
              <Td>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold capitalize ${statusTone(row.status)}`}>{statusLabel(row.status)}</span>
              </Td>
              <Td align="right">{row.amountPaise ? <MoneyText paise={row.amountPaise} /> : '—'}</Td>
              <Td>
                <div className="flex flex-wrap gap-2">
                  {tab === 'approvals' && row.status === 'open' ? (
                    <>
                      <button type="button" className="text-sm font-semibold text-emerald-700" onClick={() => update.mutate({ id: row.id, status: 'approved' })}>Approve</button>
                      <button type="button" className="text-sm font-semibold text-rose-700" onClick={() => update.mutate({ id: row.id, status: 'rejected' })}>Reject</button>
                    </>
                  ) : null}
                  {tab !== 'approvals' && isOpenStatus(row.status) ? (
                    <>
                      {row.status === 'open' ? <button type="button" className="text-sm font-semibold text-orange" onClick={() => update.mutate({ id: row.id, status: 'in_progress' })}>Start</button> : null}
                      <button type="button" className="text-sm font-semibold text-emerald-700" onClick={() => update.mutate({ id: row.id, status: 'done' })}>Done</button>
                    </>
                  ) : null}
                  {SETTLED.has(row.status) ? <button type="button" className="text-sm font-semibold text-mute" onClick={() => update.mutate({ id: row.id, status: 'open' })}>Reopen</button> : null}
                </div>
              </Td>
            </tr>
          ))}
        </DataTable>
      )}
    </div>
  );
}

interface CompanyProfile {
  id: string;
  name: string;
  legalName: string;
  pan: string;
  logoUrl: string;
  settings: {
    phone: string;
    email: string;
    invoicePrefix: string;
    paymentTerms: string;
    invoiceNotes: string;
    bankDetails: string;
    termsAndConditions: string;
    printStyle: 'standard' | 'compact';
    allowAssignSalesperson: boolean;
    defaultShippingPaise: number;
  };
}

type SettingsTab = 'company' | 'billing' | 'invoice' | 'lists';

export function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>('company');
  const [csv, setCsv] = useState('name,sku,hsn,gst,mrp,price');
  const [message, setMessage] = useState<string | null>(null);
  const client = useQueryClient();
  const company = useQuery({ queryKey: ['company'], queryFn: () => api<CompanyProfile>('/api/v1/company') });
  const data = company.data;
  const { user } = useAuth();
  const canEdit = can(user, 'organization.branch.manage');

  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [bankDetails, setBankDetails] = useState('');
  const [termsAndConditions, setTermsAndConditions] = useState('');
  const [printStyle, setPrintStyle] = useState<'standard' | 'compact'>('standard');
  const [allowAssignSalesperson, setAllowAssignSalesperson] = useState(true);
  const [defaultShipping, setDefaultShipping] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [saveState, setSaveState] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  if (data && !hydrated) {
    setName(data.name);
    setLegalName(data.legalName);
    setPhone(data.settings.phone);
    setEmail(data.settings.email);
    setInvoicePrefix(data.settings.invoicePrefix);
    setPaymentTerms(data.settings.paymentTerms);
    setInvoiceNotes(data.settings.invoiceNotes);
    setBankDetails(data.settings.bankDetails);
    setTermsAndConditions(data.settings.termsAndConditions);
    setPrintStyle(data.settings.printStyle);
    setAllowAssignSalesperson(data.settings.allowAssignSalesperson);
    setDefaultShipping(data.settings.defaultShippingPaise ? String(data.settings.defaultShippingPaise / 100) : '');
    setHydrated(true);
  }

  async function patchCompany(payload: Record<string, unknown>, okText: string) {
    setSaving(true);
    setSaveState(null);
    try {
      await api('/api/v1/company', { method: 'PATCH', body: JSON.stringify(payload) });
      await client.invalidateQueries({ queryKey: ['company'] });
      setSaveState({ ok: true, text: okText });
    } catch (err) {
      setSaveState({ ok: false, text: err instanceof ApiError ? err.message : 'Settings were not saved.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Company profile, POS billing behavior, and invoice layout — wired live into billing and print." />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Layers size={18} />} label="Logo" value={data?.logoUrl ? 'On' : 'Off'} hint="Sidebar & invoice" />
        <KpiCard tone="orange" icon={<FileText size={18} />} label="Invoice prefix" value={data?.settings.invoicePrefix || 'Branch code'} hint="2–4 char GST series" />
        <KpiCard tone="sky" icon={<Printer size={18} />} label="Print style" value={data?.settings.printStyle === 'compact' ? 'Compact' : 'Standard'} hint="A4 invoice sheet" />
        <KpiCard tone="emerald" icon={<CheckCircle2 size={18} />} label="Salesperson" value={data?.settings.allowAssignSalesperson === false ? 'Hidden' : 'Shown'} hint="POS counter field" />
      </KpiGrid>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['company', 'Company'],
            ['billing', 'Billing & POS'],
            ['invoice', 'Invoice footer'],
            ['lists', 'Lists & tools'],
          ] as const
        ).map(([id, label]) => (
          <FilterChip key={id} active={tab === id} onClick={() => { setTab(id); setSaveState(null); }}>
            {label}
          </FilterChip>
        ))}
      </div>

      {saveState ? (
        <p className={`text-sm font-medium ${saveState.ok ? 'text-emerald-700' : 'text-red-700'}`}>{saveState.text}</p>
      ) : null}
      {!canEdit && tab !== 'lists' ? (
        <p className="text-sm text-ink/60">Only an owner or company admin can change these settings.</p>
      ) : null}

      <fieldset disabled={!canEdit} className="min-w-0">
      {tab === 'company' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="surface space-y-3 p-5">
            <h2 className="text-base font-semibold">Company profile</h2>
            <label className="block text-sm">
              <span className="text-ink/70">Display name</span>
              <input className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="text-ink/70">Legal name (shown on invoices)</span>
              <input className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" value={legalName} onChange={(e) => setLegalName(e.target.value)} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-ink/70">Fallback phone</span>
                <input className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9752438811" />
              </label>
              <label className="block text-sm">
                <span className="text-ink/70">Company email</span>
                <input className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="billing@company.com" />
              </label>
            </div>
            <Button
              variant="orange"
              disabled={saving}
              onClick={() => void patchCompany({ name, legalName, settings: { phone, email } }, 'Company profile saved.')}
            >
              {saving ? 'Saving…' : 'Save company'}
            </Button>
          </section>
          <section className="surface p-5">
            <h2 className="text-base font-semibold">Company logo</h2>
            <p className="mt-1 text-sm text-ink/55">Used in the sidebar and at the top-left of printed invoices.</p>
            <div className="mt-3">
              <ImagePicker value={data?.logoUrl ?? ''} onChange={(logoUrl) => void patchCompany({ logoUrl }, 'Logo updated.')} label="Logo" />
            </div>
          </section>
        </div>
      ) : null}

      {tab === 'billing' ? (
        <section className="surface max-w-2xl space-y-4 p-5">
          <h2 className="text-base font-semibold">Billing &amp; POS behavior</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-ink/70">Invoice prefix (2–4 chars, blank = branch code)</span>
              <input
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm uppercase"
                value={invoicePrefix}
                maxLength={4}
                onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                placeholder="e.g. SRN or DSM"
              />
            </label>
            <label className="block text-sm">
              <span className="text-ink/70">Default payment terms</span>
              <input
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                placeholder="Payment On Receipt"
              />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-ink/70">Default shipping (₹)</span>
              <input
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
                value={defaultShipping}
                onChange={(e) => setDefaultShipping(e.target.value)}
                placeholder="0"
              />
            </label>
            <label className="block text-sm">
              <span className="text-ink/70">Invoice print style</span>
              <select
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
                value={printStyle}
                onChange={(e) => setPrintStyle(e.target.value as 'standard' | 'compact')}
              >
                <option value="standard">Standard A4</option>
                <option value="compact">Compact</option>
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allowAssignSalesperson} onChange={(e) => setAllowAssignSalesperson(e.target.checked)} />
            <span>Allow assigning salesperson on POS bills</span>
          </label>
          <Button
            variant="orange"
            disabled={saving}
            onClick={() =>
              void patchCompany(
                {
                  settings: {
                    invoicePrefix,
                    paymentTerms,
                    printStyle,
                    allowAssignSalesperson,
                    defaultShippingPaise: Math.max(0, rupees(defaultShipping)),
                  },
                },
                'Billing & POS settings saved.',
              )
            }
          >
            {saving ? 'Saving…' : 'Save billing settings'}
          </Button>
        </section>
      ) : null}

      {tab === 'invoice' ? (
        <section className="surface max-w-3xl space-y-4 p-5">
          <h2 className="text-base font-semibold">Invoice footer &amp; terms</h2>
          <p className="text-sm text-ink/55">Printed at the bottom of every POS invoice.</p>
          <label className="block text-sm">
            <span className="text-ink/70">Notes</span>
            <textarea
              className="mt-1 h-20 w-full rounded-lg border border-line p-3 text-sm"
              value={invoiceNotes}
              onChange={(e) => setInvoiceNotes(e.target.value)}
              placeholder="Looking forward for your business."
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink/70">Bank details</span>
            <textarea
              className="mt-1 h-28 w-full rounded-lg border border-line p-3 font-mono text-xs"
              value={bankDetails}
              onChange={(e) => setBankDetails(e.target.value)}
              placeholder={'Axis Bank\nA/c No: ...\nIFSC: ...\nBranch: ...'}
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink/70">Terms &amp; conditions</span>
            <textarea
              className="mt-1 h-40 w-full rounded-lg border border-line p-3 text-sm"
              value={termsAndConditions}
              onChange={(e) => setTermsAndConditions(e.target.value)}
              placeholder={'1. Payment Terms: ...\n2. Dispatch: ...'}
            />
          </label>
          <Button
            variant="orange"
            disabled={saving}
            onClick={() =>
              void patchCompany(
                { settings: { invoiceNotes, bankDetails, termsAndConditions } },
                'Invoice footer saved.',
              )
            }
          >
            {saving ? 'Saving…' : 'Save invoice footer'}
          </Button>
        </section>
      ) : null}
      </fieldset>

      {tab === 'lists' ? (
        <div className="space-y-8">
          <RecordsPage kind="printer" title="Printers" subtitle="Name the receipt and label printers used at each counter." />
          <RecordsPage kind="unit" title="Measurement units" subtitle="Save units such as pcs, pack, or metre." />
          <RecordsPage kind="priceList" title="Price lists" subtitle="Name a dealer or wholesale list and its note." />
          <RecordsPage kind="customField" title="Custom fields" subtitle="Name extra fields used on products or customers." />
          <RecordsPage kind="subscription" title="Subscriptions" subtitle="Record a repeating customer charge and its renewal note." />
          <RecordsPage kind="shift" title="Registers" subtitle="Open a register with the opening cash. Close it when the shift ends." amountLabel="Opening cash ₹" />
          <section className="surface p-4">
            <PageHeader title="Import and backup" subtitle="Import products from CSV, or download a backup of desk records." />
            <textarea className="h-32 w-full rounded-lg border border-line p-3 font-mono text-xs" value={csv} onChange={(event) => setCsv(event.target.value)} />
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="orange" onClick={() => { void api<{ created: number }>('/api/v1/desk/import/products', { method: 'POST', body: JSON.stringify({ csv }) }).then((body) => { setMessage(`Imported ${body.created} products.`); void client.invalidateQueries({ queryKey: ['products'] }); }).catch((err: unknown) => setMessage(err instanceof ApiError ? err.message : 'Import failed.')); }}>Import products</Button>
              <Button onClick={() => { void api('/api/v1/desk/backup').then((body) => { const blob = new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = 'dsm-backup.json'; link.click(); URL.revokeObjectURL(url); }).catch((err: unknown) => setMessage(err instanceof ApiError ? err.message : 'Backup failed.')); }}>Download backup</Button>
              <Button onClick={() => { void api<{ items: unknown[] }>('/api/v1/desk/website').then((body) => setMessage(`Website snapshot ready with ${body.items.length} products.`)).catch((err: unknown) => setMessage(err instanceof ApiError ? err.message : 'Snapshot failed.')); }}>Website snapshot</Button>
            </div>
            {message ? <p className="mt-2 text-sm">{message}</p> : null}
          </section>
          <Notices />
        </div>
      ) : null}
    </div>
  );
}

function Notices() {
  const rows = useQuery({ queryKey: ['desk', 'notice'], queryFn: () => api<{ items: RecordRow[] }>('/api/v1/desk/records?kind=notice') });
  return (
    <section className="surface p-4">
      <p className="font-semibold">Queued email and SMS</p>
      <p className="text-sm text-ink/55">Messages stay queued until a mail or SMS provider is connected.</p>
      {(rows.data?.items ?? []).map((row) => <p key={row.id} className="border-t border-line py-2 text-sm">{row.title} · {String(row.data.channel ?? '')} · {String(row.data.to ?? '')} · {labelOf(row.status)}</p>)}
    </section>
  );
}

export function CatalogPage() {
  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api<{ items: Array<{ id: string; name: string; parentId: string | null }> }>('/api/v1/products/categories') });
  const worth = useQuery({ queryKey: ['category-worth'], queryFn: () => api<{ items: Array<{ categoryId: string; products: number }> }>('/api/v1/desk/categories') });
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const create = useMutation({
    mutationFn: () => api('/api/v1/products/categories', { method: 'POST', body: JSON.stringify({ name, parentId: parentId || undefined }) }),
    onSuccess: async () => { setName(''); await client.invalidateQueries({ queryKey: ['categories'] }); },
  });
  const cats = categories.data?.items ?? [];
  const top = cats.filter((item) => !item.parentId).length;
  const productTotal = (worth.data?.items ?? []).reduce((sum, row) => sum + row.products, 0);
  return (
    <div>
      <PageHeader title="Categories" subtitle="Categories and subcategories used by the counter and the catalog." tabs={<ModuleTabs set="catalog" />} />
      <KpiGrid>
        <KpiCard tone="navy" icon={<FolderTree size={18} />} label="Categories" value={String(cats.length)} hint="All levels" />
        <KpiCard tone="sky" icon={<Layers size={18} />} label="Top level" value={String(top)} hint="Parent groups" />
        <KpiCard tone="orange" icon={<Tags size={18} />} label="Subcategories" value={String(cats.length - top)} hint="Nested groups" />
        <KpiCard tone="emerald" icon={<Package size={18} />} label="Products" value={String(productTotal)} hint="Linked to categories" />
      </KpiGrid>
      <form className="mb-4 grid gap-2 surface p-4 md:grid-cols-3" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <input className="rounded-lg border border-line px-3 py-2 text-sm" placeholder="Category name" value={name} onChange={(event) => setName(event.target.value)} />
        <select className="rounded-lg border border-line px-3 py-2 text-sm" value={parentId} onChange={(event) => setParentId(event.target.value)}>
          <option value="">Top level</option>
          {(categories.data?.items ?? []).filter((item) => !item.parentId).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <Button type="submit" variant="orange">Add category</Button>
      </form>
      <div className="overflow-hidden surface">
        {(categories.data?.items ?? []).map((item) => (
          <p key={item.id} className="flex justify-between border-t border-line px-4 py-3 text-sm">
            <span>{item.parentId ? '↳ ' : ''}{item.name}</span>
            <span>{worth.data?.items.find((row) => row.categoryId === item.id)?.products ?? 0} products</span>
          </p>
        ))}
      </div>
    </div>
  );
}
