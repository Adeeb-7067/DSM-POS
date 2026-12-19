import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { Image as ImageIcon, Package, QrCode, Tags } from 'lucide-react';
import { Button } from '../../components/Button';
import { DataTable, Td } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { ModuleTabs } from '../../components/ModuleTabs';
import { MoneyText } from '../../components/MoneyText';
import { PageHeader } from '../../components/PageHeader';
import { StatusChip } from '../../components/StatusChip';
import { FilterBar, FilterChip, KpiCard, KpiGrid } from '../../components/Surface';
import { ApiError, api } from '../../lib/api';
import { can } from '../../lib/permissions';
import { useAuth } from '../../app/AuthContext';
import { ImagePicker } from '../../components/ImagePicker';
import { parseInrToPaise } from '@shared';

interface StockItem {
  id: string;
  sku: string;
  variantName: string;
  mrpPaise: number;
  sellingPricePaise: number;
  qr: string | null;
  uom: string;
  kitComponents?: Array<{ stockItemId: string; qty: number }>;
}

interface ProductRow {
  id: string;
  name: string;
  hsn: string;
  gstRatePercent: number;
  manufacturer?: string;
  mpn?: string;
  description?: string;
  imageUrl?: string;
  wholesalePaise?: number;
  discountPercent?: number;
  barcodeType?: string;
  validUntil?: string;
  trackingMode: string;
  status: string;
  stockItems: StockItem[];
}

export function ProductsPage() {
  const { user } = useAuth();
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [qrFilter, setQrFilter] = useState<'all' | 'ready' | 'missing'>('all');
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['products', q],
    queryFn: () => api<{ items: ProductRow[] }>(`/api/v1/products?limit=100${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  });

  const rows = query.data?.items ?? [];
  const flat = rows.flatMap((product) => product.stockItems.map((item) => ({ product, item })));
  const shown = useMemo(
    () =>
      flat.filter(({ item }) => {
        if (qrFilter === 'ready') return Boolean(item.qr);
        if (qrFilter === 'missing') return !item.qr;
        return true;
      }),
    [flat, qrFilter],
  );
  const selected = shown.find((row) => row.item.id === selectedId) ?? shown[0] ?? flat[0];
  const qrReady = flat.filter((row) => row.item.qr).length;
  const withImage = rows.filter((row) => row.imageUrl).length;

  return (
    <div>
      <PageHeader
        title="Products & QR"
        subtitle="One code per SKU. Price changes do not replace the printed label."
        image="/dsm-hero-stock.jpg"
        action={can(user, 'product.product.manage') ? <Button variant="orange" onClick={() => setOpen(true)}>+ Add product</Button> : undefined}
        tabs={<ModuleTabs set="catalog" />}
      />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Package size={18} />} label="Products" value={String(rows.length)} hint="Catalog rows" />
        <KpiCard tone="orange" icon={<Tags size={18} />} label="SKUs" value={String(flat.length)} hint="Sellable variants" />
        <KpiCard tone="emerald" icon={<QrCode size={18} />} label="QR labels" value={String(qrReady)} hint="Ready to print" />
        <KpiCard tone="violet" icon={<ImageIcon size={18} />} label="With photo" value={String(withImage)} hint="Catalog imagery" />
      </KpiGrid>
      <FilterBar>
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Search name, SKU or barcode"
          className="min-w-[240px] flex-1 px-3 text-sm"
        />
        <FilterChip active={qrFilter === 'all'} onClick={() => setQrFilter('all')}>
          All SKUs
        </FilterChip>
        <FilterChip active={qrFilter === 'ready'} onClick={() => setQrFilter('ready')} tone="orange">
          QR ready
        </FilterChip>
        <FilterChip active={qrFilter === 'missing'} onClick={() => setQrFilter('missing')}>
          QR missing
        </FilterChip>
      </FilterBar>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.85fr)]">
        <DataTable
          columns={['Product', 'SKU', 'GST', { label: 'Price', align: 'right' }, 'QR']}
          toolbar={
            <>
              <p className="text-sm font-semibold">{shown.length} SKUs</p>
              <span className="text-xs text-mute">Select a row to edit or print</span>
            </>
          }
          empty={query.data && shown.length === 0 ? <EmptyState title="No products match" body="Try another name or SKU, or add the item." /> : null}
        >
          {shown.map(({ product, item }) => (
            <tr
              key={item.id}
              onClick={() => setSelectedId(item.id)}
              className={`cursor-pointer ${selected?.item.id === item.id ? 'bg-orange/5' : ''}`}
            >
              <Td>
                <div className="flex items-center gap-3">
                  {product.imageUrl ? (
                    <img src={product.imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navyMid text-sm font-extrabold text-orange">
                      {product.name.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <span>
                    <p className="font-semibold">{product.name}</p>
                    <p className="text-xs text-mute">
                      {item.variantName || (product.trackingMode === 'serial' ? 'Serial tracked' : `HSN ${product.hsn}`)}
                    </p>
                  </span>
                </div>
              </Td>
              <Td mono>{item.sku}</Td>
              <Td>{product.gstRatePercent}%</Td>
              <Td align="right">
                <MoneyText paise={item.sellingPricePaise} />
              </Td>
              <Td>
                {item.qr ? (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-100">
                    Generated
                  </span>
                ) : (
                  <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-inset ring-rose-100">
                    Missing
                  </span>
                )}
              </Td>
            </tr>
          ))}
        </DataTable>
        {selected ? <ProductPanel product={selected.product} item={selected.item} /> : null}
      </div>
      {open ? <ProductForm onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function ProductPanel({ product, item }: { product: ProductRow; item: StockItem }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [src, setSrc] = useState('');
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [variant, setVariant] = useState({ sku: '', name: '', mrp: '', price: '' });
  const [variantMsg, setVariantMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reason, setReason] = useState('Shelf price update');
  const [priceError, setPriceError] = useState<string | null>(null);
  const [kitPartId, setKitPartId] = useState('');
  const [kitPartQty, setKitPartQty] = useState('1');
  const [kitError, setKitError] = useState<string | null>(null);
  const catalog = useQuery({
    queryKey: ['products', 'all'],
    enabled: can(user, 'product.product.manage'),
    queryFn: () => api<{ items: ProductRow[] }>('/api/v1/products?limit=100'),
  });
  const kitOptions = useMemo(
    () => (catalog.data?.items ?? []).flatMap((row) => row.stockItems.map((stock) => ({ id: stock.id, label: `${row.name} · ${stock.sku}` }))).filter((row) => row.id !== item.id),
    [catalog.data, item.id],
  );
  const kitParts = item.kitComponents ?? [];
  const saveKit = useMutation({
    mutationFn: (components: Array<{ stockItemId: string; qty: number }>) =>
      api(`/api/v1/ops/stock-items/${item.id}/kit`, { method: 'PATCH', body: JSON.stringify({ components }) }),
    onSuccess: async () => {
      setKitError(null);
      setKitPartId('');
      setKitPartQty('1');
      await client.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => setKitError(err instanceof ApiError ? err.message : 'Could not save kit parts.'),
  });
  useEffect(() => {
    if (!item.sku) return;
    setSrc('');
    // SKU is plain text, so a phone scanner does not treat DSM1: as an invalid link.
    QRCode.toDataURL(item.sku, {
      margin: 4,
      width: 280,
      errorCorrectionLevel: 'M',
      color: { dark: '#111111', light: '#ffffff' },
    }).then(setSrc).catch(() => setSrc(''));
  }, [item.sku]);
  const savePrice = useMutation({
    mutationFn: async () => {
      const sellingPricePaise = price.trim() ? parseInrToPaise(price) : undefined;
      const mrpPaise = mrp.trim() ? parseInrToPaise(mrp) : undefined;
      if (sellingPricePaise === null || mrpPaise === null) throw new ApiError('VALIDATION', 'Enter prices in rupees, for example 249 or 249.50.', 400);
      if (sellingPricePaise === undefined && mrpPaise === undefined) throw new ApiError('VALIDATION', 'Enter a new MRP or selling price.', 400);
      return api(`/api/v1/products/stock-items/${item.id}/price`, {
        method: 'PATCH',
        body: JSON.stringify({ sellingPricePaise, mrpPaise, reason }),
      });
    },
    onSuccess: async () => {
      setPriceError(null);
      setPrice('');
      setMrp('');
      await client.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => setPriceError(err instanceof ApiError ? err.message : 'Price was not saved.'),
  });
  const saveVariant = useMutation({
    mutationFn: async () => {
      const mrpPaise = parseInrToPaise(variant.mrp);
      const sellingPricePaise = parseInrToPaise(variant.price);
      if (!variant.sku.trim()) throw new ApiError('VALIDATION', 'Enter a SKU for the new variant.', 400);
      if (mrpPaise == null || sellingPricePaise == null) throw new ApiError('VALIDATION', 'Enter MRP and selling price in rupees.', 400);
      return api(`/api/v1/products/${product.id}/variants`, {
        method: 'POST',
        body: JSON.stringify({ sku: variant.sku, variantName: variant.name, mrpPaise, sellingPricePaise }),
      });
    },
    onSuccess: async () => {
      setVariantMsg({ ok: true, text: `Variant ${variant.sku.trim().toUpperCase()} added.` });
      setVariant({ sku: '', name: '', mrp: '', price: '' });
      await client.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => setVariantMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Could not add the variant.' }),
  });
  return (
    <aside className="surface flex flex-wrap items-start gap-4 p-4">
      <div className="min-w-[16rem] max-w-full flex-1">
        {product.imageUrl ? <img src={product.imageUrl} alt={product.name} className="mb-3 h-28 w-28 rounded-xl object-cover" /> : null}
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-lg font-bold leading-tight">{product.name}</p>
            <p className="text-sm text-slate-500">{item.variantName || item.sku}</p>
          </div>
          <div className="flex items-center gap-2">
            <StatusChip status={product.status} />
            {can(user, 'product.product.manage') ? <Button variant="ghost" onClick={() => setEditing(true)}>Edit</Button> : null}
          </div>
        </div>
        <dl className="mt-4 space-y-2 text-sm">
          <Row k="SKU" v={item.sku} />
          <Row k="HSN" v={product.hsn} />
          <Row k="GST" v={`${product.gstRatePercent}%`} />
          <Row k="MRP" v={<MoneyText paise={item.mrpPaise} />} />
          <Row k="Selling price" v={<MoneyText paise={item.sellingPricePaise} />} />
          <Row k="Kit parts" v={kitParts.length ? `${kitParts.length} components` : 'No'} />
        </dl>
        {can(user, 'product.product.manage') ? (
          <div className="mt-4 grid max-w-md gap-2">
            <div className="grid grid-cols-2 gap-2">
              <input className="w-full min-w-0 rounded-lg border border-line px-3 py-2 text-sm" aria-label="New MRP" placeholder="New MRP ₹" value={mrp} onChange={(event) => setMrp(event.target.value)} />
              <input className="w-full min-w-0 rounded-lg border border-line px-3 py-2 text-sm" aria-label="New selling price" placeholder="New selling price ₹" value={price} onChange={(event) => setPrice(event.target.value)} />
            </div>
            <input className="w-full min-w-0 rounded-lg border border-line px-3 py-2 text-sm" aria-label="Reason for price change" value={reason} onChange={(event) => setReason(event.target.value)} />
            {priceError ? <p className="text-sm text-red-700">{priceError}</p> : null}
            <Button variant="ghost" className="w-full" onClick={() => savePrice.mutate()} disabled={savePrice.isPending}>Update price</Button>
            <form
              className="mt-2 rounded-xl border border-line p-3"
              onSubmit={(event) => { event.preventDefault(); setVariantMsg(null); saveVariant.mutate(); }}
            >
              <p className="mb-2 text-sm font-semibold">Add a variant of {product.name}</p>
              <div className="grid grid-cols-2 gap-2">
                <input className="min-w-0 rounded-lg border border-line px-2 py-2 text-sm" aria-label="Variant SKU" placeholder="SKU" value={variant.sku} onChange={(event) => setVariant({ ...variant, sku: event.target.value })} />
                <input className="min-w-0 rounded-lg border border-line px-2 py-2 text-sm" aria-label="Variant name" placeholder="Variant, e.g. Blue / 10k" value={variant.name} onChange={(event) => setVariant({ ...variant, name: event.target.value })} />
                <input className="min-w-0 rounded-lg border border-line px-2 py-2 text-sm" aria-label="Variant MRP" placeholder="MRP ₹" value={variant.mrp} onChange={(event) => setVariant({ ...variant, mrp: event.target.value })} />
                <input className="min-w-0 rounded-lg border border-line px-2 py-2 text-sm" aria-label="Variant selling price" placeholder="Selling price ₹" value={variant.price} onChange={(event) => setVariant({ ...variant, price: event.target.value })} />
              </div>
              <Button type="submit" variant="ghost" className="mt-2 w-full" disabled={saveVariant.isPending}>Add variant</Button>
              {variantMsg ? <p className={`mt-2 text-sm ${variantMsg.ok ? 'text-emerald-700' : 'text-red-700'}`} role="status">{variantMsg.text}</p> : null}
            </form>
            <div className="mt-2 rounded-xl border border-line p-3">
              <p className="mb-2 text-sm font-semibold">Kit BOM (optional)</p>
              {kitParts.map((part) => (
                <div key={part.stockItemId} className="mb-1 flex items-center justify-between text-sm">
                  <span>{kitOptions.find((row) => row.id === part.stockItemId)?.label ?? part.stockItemId} × {part.qty}</span>
                  <button
                    type="button"
                    className="font-semibold text-orange"
                    onClick={() => saveKit.mutate(kitParts.filter((row) => row.stockItemId !== part.stockItemId))}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_72px_auto]">
                <select className="min-w-0 rounded-lg border border-line px-2 py-2 text-sm" value={kitPartId} onChange={(event) => setKitPartId(event.target.value)}>
                  <option value="">Component SKU</option>
                  {kitOptions.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
                </select>
                <input className="min-w-0 rounded-lg border border-line px-2 py-2 text-sm" value={kitPartQty} onChange={(event) => setKitPartQty(event.target.value)} />
                <Button
                  type="button"
                  variant="ghost"
                  disabled={!kitPartId || saveKit.isPending}
                  onClick={() => {
                    const qty = Number(kitPartQty) || 1;
                    const without = kitParts.filter((row) => row.stockItemId !== kitPartId);
                    saveKit.mutate([...without, { stockItemId: kitPartId, qty }]);
                  }}
                >
                  Add
                </Button>
              </div>
              {kitError ? <p className="mt-2 text-sm text-red-700">{kitError}</p> : null}
            </div>
          </div>
        ) : null}
        {editing ? <ProductEdit product={product} onClose={() => setEditing(false)} /> : null}
      </div>
      <div id="product-label" className="surface w-[240px] shrink-0 p-4 text-center">
        <p className="text-sm font-bold leading-tight">{product.name}</p>
        <p className="mt-1 font-mono text-xs text-slate-500">{item.sku}</p>
        {src ? <img src={src} alt={`QR for ${item.sku}`} className="mx-auto mt-3 h-44 w-44 bg-white [image-rendering:pixelated]" /> : <div className="mx-auto mt-3 h-44 w-44 animate-pulse rounded bg-slate-100" />}
        <p className="mt-2 text-xs text-slate-500">Scan this code at the counter</p>
        <p className="mt-1 font-mono text-[11px] text-slate-400">{item.qr}</p>
        <Button variant="orange" className="mt-3 w-full" onClick={() => window.print()}>Print label</Button>
      </div>
    </aside>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-400">{k}</dt>
      <dd className="font-semibold">{v}</dd>
    </div>
  );
}

function ProductEdit({ product, onClose }: { product: ProductRow; onClose: () => void }) {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: product.name,
    hsn: product.hsn,
    gst: String(product.gstRatePercent),
    manufacturer: product.manufacturer ?? '',
    mpn: product.mpn ?? '',
    description: product.description ?? '',
    status: product.status === 'inactive' || product.status === 'archived' ? product.status : 'active',
    imageUrl: product.imageUrl ?? '',
    wholesale: product.wholesalePaise ? String(product.wholesalePaise / 100) : '',
    discount: String(product.discountPercent ?? 0),
    barcodeType: product.barcodeType ?? 'SKU',
    validUntil: product.validUntil ?? '',
  });
  const save = useMutation({
    mutationFn: () =>
      api(`/api/v1/products/${product.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name,
          hsn: form.hsn,
          gstRatePercent: Number(form.gst),
          manufacturer: form.manufacturer,
          mpn: form.mpn,
          description: form.description,
          imageUrl: form.imageUrl,
          wholesalePaise: parseInrToPaise(form.wholesale || '0') ?? 0,
          discountPercent: Number(form.discount || '0'),
          barcodeType: form.barcodeType,
          validUntil: form.validUntil,
          status: form.status,
        }),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['products'] });
      onClose();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save the product.'),
  });
  return (
    <Modal title="Edit product" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Name" value={form.name} onChange={(name) => setForm({ ...form, name })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="HSN" value={form.hsn} onChange={(hsn) => setForm({ ...form, hsn })} />
          <label className="block text-sm font-medium">
            GST %
            <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={form.gst} onChange={(event) => setForm({ ...form, gst: event.target.value })}>
              {['0', '5', '12', '18', '28'].map((rate) => (
                <option key={rate}>{rate}</option>
              ))}
            </select>
          </label>
        </div>
        <Field label="Manufacturer" value={form.manufacturer} onChange={(manufacturer) => setForm({ ...form, manufacturer })} />
        <Field label="MPN" value={form.mpn} onChange={(mpn) => setForm({ ...form, mpn })} />
        <Field label="Description" value={form.description} onChange={(description) => setForm({ ...form, description })} />
        <ImagePicker value={form.imageUrl} onChange={(imageUrl) => setForm({ ...form, imageUrl })} label="Product image" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Wholesale ₹" value={form.wholesale} onChange={(wholesale) => setForm({ ...form, wholesale })} />
          <Field label="Default discount %" value={form.discount} onChange={(discount) => setForm({ ...form, discount })} />
        </div>
        <Field label="Valid until" value={form.validUntil} onChange={(validUntil) => setForm({ ...form, validUntil })} />
        <label className="block text-sm font-medium">
          Barcode type
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={form.barcodeType} onChange={(event) => setForm({ ...form, barcodeType: event.target.value })}>
            {['SKU', 'EAN13', 'UPC', 'EAN8', 'C128', 'C39'].map((type) => <option key={type}>{type}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Status
          <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" disabled={save.isPending} className="w-full">
          {save.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      </form>
    </Modal>
  );
}

function ProductForm({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', sku: '', hsn: '85423100', gst: '18', mrp: '', price: '', imageUrl: '' });
  const save = useMutation({
    mutationFn: async () => {
      const mrpPaise = parseInrToPaise(form.mrp);
      const sellingPricePaise = parseInrToPaise(form.price);
      if (mrpPaise == null || sellingPricePaise == null) throw new ApiError('VALIDATION', 'Enter MRP and selling price in rupees.', 400);
      return api('/api/v1/products', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          sku: form.sku,
          hsn: form.hsn,
          gstRatePercent: Number(form.gst),
          mrpPaise,
          sellingPricePaise,
          imageUrl: form.imageUrl,
        }),
      });
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['products'] });
      onClose();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save the product.'),
  });
  const gstOptions = useMemo(() => ['0', '5', '12', '18', '28'], []);
  return (
    <Modal title="Add product" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Name" value={form.name} onChange={(name) => setForm({ ...form, name })} />
        <Field label="SKU" value={form.sku} onChange={(sku) => setForm({ ...form, sku })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="HSN" value={form.hsn} onChange={(hsn) => setForm({ ...form, hsn })} />
          <label className="block text-sm font-medium">
            GST %
            <select className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={form.gst} onChange={(event) => setForm({ ...form, gst: event.target.value })}>
              {gstOptions.map((rate) => (
                <option key={rate}>{rate}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="MRP (₹)" value={form.mrp} onChange={(mrp) => setForm({ ...form, mrp })} />
          <Field label="Selling price (₹)" value={form.price} onChange={(price) => setForm({ ...form, price })} />
        </div>
        <ImagePicker value={form.imageUrl} onChange={(imageUrl) => setForm({ ...form, imageUrl })} label="Product image" />
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <Button type="submit" disabled={save.isPending} className="w-full">
          {save.isPending ? 'Saving…' : 'Save product'}
        </Button>
      </form>
    </Modal>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <input className="mt-1 w-full rounded-lg border border-line px-3 py-2" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
