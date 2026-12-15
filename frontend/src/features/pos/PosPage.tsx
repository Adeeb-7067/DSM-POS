import type { FormEvent, ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, CircleDot, PauseCircle, ShoppingCart } from 'lucide-react';
import { Button } from '../../components/Button';
import { ModuleTabs } from '../../components/ModuleTabs';
import { MoneyText } from '../../components/MoneyText';
import { PageHeader } from '../../components/PageHeader';
import { KpiCard, KpiGrid } from '../../components/Surface';
import { ApiError, api, type BranchCard } from '../../lib/api';
import { useAuth } from '../../app/AuthContext';
import { useDesk } from '../../app/Layout';
import { useQueryClient } from '@tanstack/react-query';

interface Resolved {
  stockItemId: string;
  sku: string;
  name: string;
  variantName: string;
  pricePaise: number;
  gstRatePercent: number;
  available: number;
  code: string;
  serialUnitId?: string | null;
}

interface CartLine extends Resolved {
  qty: number;
}

interface Receipt {
  number: string;
  branchName: string;
  gstin: string;
  customerName: string;
  lines: Array<{ name: string; qty: number; unitPricePaise: number; lineTotalPaise: number; gstRate: number }>;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  payments: Array<{ method: string; amountPaise: number }>;
}

function beep(ok: boolean) {
  const Context = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Context();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = ok ? 920 : 180;
  gain.gain.value = 0.04;
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + (ok ? 0.07 : 0.18));
}

export function PosPage() {
  const { user } = useAuth();
  const desk = useDesk();
  const queryClient = useQueryClient();
  const scanRef = useRef<HTMLInputElement>(null);
  const idempotencyKey = useRef(crypto.randomUUID());
  const [lines, setLines] = useState<CartLine[]>([]);
  const [code, setCode] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [discountRupees, setDiscountRupees] = useState('');
  const [tender, setTender] = useState('');
  const [method, setMethod] = useState<'cash' | 'upi' | 'card' | 'bank'>('cash');
  const [reference, setReference] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [split, setSplit] = useState(false);
  const [splitMethod, setSplitMethod] = useState<'cash' | 'upi' | 'card' | 'bank'>('upi');
  const [splitRupees, setSplitRupees] = useState('');
  const [credit, setCredit] = useState(false);
  const [paidNow, setPaidNow] = useState('');
  const [coupon, setCoupon] = useState('');
  const [shipping, setShipping] = useState('');
  const [extra, setExtra] = useState('');
  const [salesperson, setSalesperson] = useState(() => user?.name ?? '');
  const [category, setCategory] = useState('all');
  const [customerName, setCustomerName] = useState('');
  const [tenderTouched, setTenderTouched] = useState(false);
  const phoneRef = useRef<HTMLInputElement>(null);
  const discountRef = useRef<HTMLInputElement>(null);
  const catalog = useQuery({
    queryKey: ['pos-catalog'],
    queryFn: () => api<{ items: Array<{ name: string; categoryId: string | null; gstRatePercent: number; imageUrl?: string; stockItems: Array<{ id: string; sku: string; variantName: string; sellingPricePaise: number; qr: string | null }> }> }>('/api/v1/products?limit=100'),
  });
  const categories = useQuery({ queryKey: ['categories'], queryFn: () => api<{ items: Array<{ id: string; name: string }> }>('/api/v1/products/categories') });
  const promos = useQuery({
    queryKey: ['desk', 'promo', 'pos'],
    queryFn: () => api<{ items: Array<{ title: string; status: string; amountPaise: number; data: { percent?: number } }> }>('/api/v1/desk/records?kind=promo'),
  });

  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api<{ items: BranchCard[] }>('/api/v1/branches?limit=20') });
  // Never silently bill the first list item when "All branches" is selected.
  const branch = desk.activeBranchId
    ? branches.data?.items.find((item) => item.id === desk.activeBranchId)
    : desk.branchId
      ? branches.data?.items.find((item) => item.id === desk.branchId)
      : undefined;
  const locations = useQuery({
    queryKey: ['locations', branch?.id],
    enabled: Boolean(branch?.id),
    queryFn: () => api<{ items: Array<{ id: string; name: string; sellable: boolean }> }>(`/api/v1/locations?branchId=${branch?.id}&limit=20`),
  });
  const holds = useQuery({
    queryKey: ['holds'],
    queryFn: () => api<{ items: Array<{ id: string; label: string }> }>('/api/v1/ops/holds'),
  });
  const location = locations.data?.items.find((item) => item.sellable) ?? locations.data?.items[0];
  const needsBranch = !branch && (branches.data?.items.length ?? 0) > 1;

  useEffect(() => {
    scanRef.current?.focus();
  }, [lines, receipt]);

  useEffect(() => {
    if (!salesperson && user?.name) setSalesperson(user.name);
  }, [user?.name, salesperson]);

  useEffect(() => {
    const raw = localStorage.getItem('dsm-pos-queue');
    if (!raw) return;
    let queue: Array<{ key: string; body: unknown }> = [];
    try {
      queue = JSON.parse(raw) as Array<{ key: string; body: unknown }>;
    } catch {
      return;
    }
    if (queue.length === 0) return;
    void (async () => {
      const left: Array<{ key: string; body: unknown }> = [];
      for (const item of queue) {
        try {
          await api('/api/v1/pos/bills', {
            method: 'POST',
            headers: { 'Idempotency-Key': item.key },
            body: JSON.stringify(item.body),
          });
        } catch (err) {
          if (!(err instanceof ApiError)) left.push(item);
        }
      }
      localStorage.setItem('dsm-pos-queue', JSON.stringify(left));
    })();
  }, []);

  const discountPaise = Math.round(Number(discountRupees || '0') * 100);
  const gross = lines.reduce((sum, line) => sum + line.pricePaise * line.qty, 0);
  const extraPaise = Math.round(Number(extra || '0') * 100);
  const shippingPaise = Math.round(Number(shipping || '0') * 100);
  const promo = (promos.data?.items ?? []).find((row) => row.title === coupon.trim().toUpperCase() && row.status !== 'inactive');
  const promoPercent = Number(promo?.data?.percent ?? 0);
  const promoPaise = promo ? (promoPercent > 0 ? Math.round((gross * promoPercent) / 100) : promo.amountPaise) : 0;
  const exact = Math.max(gross - (Number.isFinite(discountPaise) ? discountPaise : 0) - (Number.isFinite(extraPaise) ? extraPaise : 0) - promoPaise, 0) + (Number.isFinite(shippingPaise) ? shippingPaise : 0);
  const localTotalPaise = Math.round(exact / 100) * 100;
  const quoteSignature = JSON.stringify({
    locationId: location?.id ?? '',
    lines: lines.map((line) => [line.stockItemId, line.qty, line.serialUnitId ?? '']),
    discountPaise: Number.isFinite(discountPaise) ? discountPaise : 0,
    extraPaise: Number.isFinite(extraPaise) ? extraPaise : 0,
    shippingPaise: Number.isFinite(shippingPaise) ? shippingPaise : 0,
    coupon,
    phone,
  });
  const [serverQuote, setServerQuote] = useState<{ totalPaise: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; roundOffPaise: number } | null>(null);
  const [quoteFor, setQuoteFor] = useState('');
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const quoteReady = Boolean(serverQuote) && quoteFor === quoteSignature && lines.length > 0;
  const totalPaise = quoteReady && serverQuote ? serverQuote.totalPaise : localTotalPaise;
  const tenderPaise = Math.round(Number(tender || '0') * 100);
  const change = method === 'cash' ? tenderPaise - totalPaise : 0;
  const maxDiscount = user?.limits.maxDiscountPercent;

  useEffect(() => {
    if (!location || lines.length === 0) {
      setServerQuote(null);
      setQuoteFor('');
      setQuoteError(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const phoneOk = /^[6-9]\d{9}$/.test(phone);
      void api<{ totalPaise: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; roundOffPaise: number }>('/api/v1/pos/quote', {
        method: 'POST',
        body: JSON.stringify({
          locationId: location.id,
          lines: lines.map((line) => ({ stockItemId: line.stockItemId, qty: line.qty, serialUnitId: line.serialUnitId || undefined })),
          discountPaise: Number.isFinite(discountPaise) ? discountPaise : 0,
          extraDiscountPaise: Number.isFinite(extraPaise) ? extraPaise : 0,
          shippingPaise: Number.isFinite(shippingPaise) ? shippingPaise : 0,
          couponCode: coupon || undefined,
          payments: [],
          customerPhone: phoneOk ? phone : undefined,
        }),
      })
        .then((quote) => {
          if (cancelled) return;
          setServerQuote(quote);
          setQuoteFor(quoteSignature);
          setQuoteError(null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setServerQuote(null);
          setQuoteFor('');
          setQuoteError(err instanceof ApiError ? err.message : 'Could not price this bill.');
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [quoteSignature, location, lines, discountPaise, extraPaise, shippingPaise, coupon, phone]);

  // Keep cash received in sync with the bill unless the cashier typed a different amount.
  useEffect(() => {
    if (method !== 'cash' || totalPaise <= 0) {
      if (totalPaise <= 0 && !tenderTouched) setTender('');
      return;
    }
    if (tenderTouched) return;
    setTender((totalPaise / 100).toFixed(2));
  }, [totalPaise, method, tenderTouched]);

  useEffect(() => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length !== 10) {
      setCustomerName('');
      return;
    }
    let cancelled = false;
    void api<{ items: Array<{ name: string; phone: string | null }> }>(`/api/v1/customers?q=${encodeURIComponent(digits)}`)
      .then((result) => {
        if (cancelled) return;
        const match = result.items.find((row) => (row.phone ?? '').replace(/\D/g, '') === digits);
        setCustomerName(match?.name ?? '');
      })
      .catch(() => {
        if (!cancelled) setCustomerName('');
      });
    return () => {
      cancelled = true;
    };
  }, [phone]);

  const hint = useMemo(() => {
    if (maxDiscount == null) return 'No discount cap on this role.';
    return `Discount up to ${maxDiscount}%.`;
  }, [maxDiscount]);

  function focusScan() {
    window.setTimeout(() => scanRef.current?.focus(), 0);
  }

  function addResolved(item: Resolved) {
    setLines((current) => {
      if (item.serialUnitId) {
        if (current.some((line) => line.serialUnitId === item.serialUnitId)) {
          setFeedback({ ok: false, text: `${item.name} is already on this bill.` });
          beep(false);
          return current;
        }
        setFeedback({ ok: true, text: `Added ${item.name}.` });
        beep(true);
        return [...current, { ...item, qty: 1 }];
      }
      const existing = current.find((line) => line.stockItemId === item.stockItemId);
      if (existing) {
        if (existing.qty + 1 > item.available) {
          setFeedback({ ok: false, text: `Only ${item.available} left at ${location?.name ?? 'this counter'}.` });
          beep(false);
          return current;
        }
        setFeedback({ ok: true, text: `Added ${item.name}. Quantity now ${existing.qty + 1}.` });
        beep(true);
        return current.map((line) => (line.stockItemId === item.stockItemId ? { ...line, qty: line.qty + 1, available: item.available } : line));
      }
      if (item.available < 1) {
        setFeedback({ ok: false, text: `None left at ${location?.name ?? 'this counter'}.` });
        beep(false);
        return current;
      }
      setFeedback({ ok: true, text: `Added ${item.name}.` });
      beep(true);
      return [...current, { ...item, qty: 1 }];
    });
  }

  async function onScan(event: FormEvent) {
    event.preventDefault();
    const value = code.trim();
    setCode('');
    if (!value || !location) return;
    try {
      const item = await api<Resolved>('/api/v1/identifiers/resolve', {
        method: 'POST',
        body: JSON.stringify({ code: value, locationId: location.id }),
      });
      addResolved(item);
    } catch (err) {
      if (err instanceof ApiError && err.code !== 'NOT_FOUND') {
        setFeedback({ ok: false, text: err.message });
        beep(false);
        focusScan();
        return;
      }
      const found = await api<{ items: Array<{ name: string; stockItems: Array<{ id: string; sku: string; variantName: string; sellingPricePaise: number; qr: string | null }> ; gstRatePercent: number }> }>(
        `/api/v1/products?q=${encodeURIComponent(value)}&limit=8`,
      );
      const flat = found.items.flatMap((product) =>
        product.stockItems.map((stock) => ({
          stockItemId: stock.id,
          sku: stock.sku,
          name: product.name,
          code: stock.qr ?? stock.sku,
        })),
      );
      if (flat.length === 1 && flat[0]) {
        try {
          const fresh = await api<Resolved>('/api/v1/identifiers/resolve', {
            method: 'POST',
            body: JSON.stringify({ code: flat[0].code, locationId: location.id }),
          });
          addResolved(fresh);
        } catch {
          setFeedback({ ok: false, text: 'Could not check stock for that item. Scan the label or try again.' });
          beep(false);
        }
      } else if (flat.length === 0) {
        setFeedback({ ok: false, text: 'Nothing matches. Check the code or search by name.' });
        beep(false);
      } else {
        setFeedback({ ok: false, text: 'Several items match. Type a SKU or scan the label.' });
        beep(false);
      }
    }
    focusScan();
  }

  async function complete() {
    if (needsBranch || !branch) {
      setFeedback({ ok: false, text: 'Pick a branch in the top bar before completing the bill.' });
      return;
    }
    if (!location || lines.length === 0 || busy) return;
    if (!quoteReady) {
      setFeedback({ ok: false, text: quoteError ?? 'Wait for the total, then complete the bill.' });
      return;
    }
    if (!credit && method === 'cash' && tenderPaise < totalPaise) {
      setFeedback({ ok: false, text: 'Cash received is less than the total.' });
      return;
    }
    if (credit && !/^[6-9]\d{9}$/.test(phone)) {
      setFeedback({ ok: false, text: 'A pay-later bill needs a 10-digit customer phone.' });
      return;
    }
    const splitPaise = Math.round(Number(splitRupees || '0') * 100);
    const nowPaise = Math.round(Number(paidNow || '0') * 100);
    const payments = credit
      ? (nowPaise > 0 ? [{ method, amountPaise: nowPaise, reference: reference || undefined }] : [])
      : split
        ? [
            { method, amountPaise: totalPaise - splitPaise, reference: reference || undefined },
            { method: splitMethod, amountPaise: splitPaise },
          ]
        : [{ method, amountPaise: totalPaise, reference: reference || undefined }];
    if (split && (splitPaise <= 0 || splitPaise >= totalPaise)) {
      setFeedback({ ok: false, text: 'The second payment must be more than zero and less than the total.' });
      return;
    }
    setBusy(true);
    try {
      const bill = await api<Receipt>('/api/v1/pos/bills', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey.current },
        body: JSON.stringify({
          locationId: location.id,
          lines: lines.map((line) => ({ stockItemId: line.stockItemId, qty: line.qty, serialUnitId: line.serialUnitId || undefined })),
          discountPaise: Number.isFinite(discountPaise) ? discountPaise : 0,
          extraDiscountPaise: Number.isFinite(extraPaise) ? extraPaise : 0,
          shippingPaise: Number.isFinite(shippingPaise) ? shippingPaise : 0,
          couponCode: coupon || undefined,
          salesperson: salesperson || undefined,
          payments,
          customerPhone: phone || undefined,
          customerName: customerName || undefined,
        }),
      });
      setReceipt(bill);
      setLines([]);
      setDiscountRupees('');
      setExtra('');
      setShipping('');
      setCoupon('');
      setCredit(false);
      setPaidNow('');
      setSplit(false);
      setSplitRupees('');
      setTender('');
      setTenderTouched(false);
      setReference('');
      setPhone('');
      setCustomerName('');
      setFeedback({ ok: true, text: `Bill ${bill.number} saved.` });
      beep(true);
      idempotencyKey.current = crypto.randomUUID();
    } catch (err) {
      if (!(err instanceof ApiError)) {
        const raw = localStorage.getItem('dsm-pos-queue');
        const queue = raw ? (JSON.parse(raw) as Array<{ key: string; body: unknown }>) : [];
        queue.push({
          key: idempotencyKey.current,
          body: {
            locationId: location.id,
            lines: lines.map((line) => ({ stockItemId: line.stockItemId, qty: line.qty, serialUnitId: line.serialUnitId || undefined })),
            discountPaise: Number.isFinite(discountPaise) ? discountPaise : 0,
            extraDiscountPaise: Number.isFinite(extraPaise) ? extraPaise : 0,
            shippingPaise: Number.isFinite(shippingPaise) ? shippingPaise : 0,
            couponCode: coupon || undefined,
            salesperson: salesperson || undefined,
            payments,
            customerPhone: phone || undefined,
            customerName: customerName || undefined,
          },
        });
        localStorage.setItem('dsm-pos-queue', JSON.stringify(queue));
        setLines([]);
        setFeedback({ ok: true, text: 'The server did not answer. This bill is kept on this counter and will post when the connection returns.' });
        idempotencyKey.current = crypto.randomUUID();
        beep(false);
        return;
      }
      setFeedback({ ok: false, text: err.message });
      beep(false);
    } finally {
      setBusy(false);
      focusScan();
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        scanRef.current?.focus();
        scanRef.current?.select();
      } else if (event.key === 'F6') {
        event.preventDefault();
        discountRef.current?.focus();
        discountRef.current?.select();
      } else if (event.key === 'F9') {
        event.preventDefault();
        phoneRef.current?.focus();
        phoneRef.current?.select();
      } else if (event.key === 'F12') {
        event.preventDefault();
        void complete();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function newBill() {
    setReceipt(null);
    setTenderTouched(false);
    focusScan();
  }

  async function holdBill() {
    if (lines.length === 0) return;
    try {
      await api('/api/v1/ops/holds', {
        method: 'POST',
        body: JSON.stringify({
          label: phone || `${lines.length} items`,
          payload: { lines, discountRupees, extra, shipping, coupon, phone, credit, paidNow, split, splitRupees, splitMethod },
        }),
      });
      setLines([]);
      setDiscountRupees('');
      setExtra('');
      setShipping('');
      setCoupon('');
      setCredit(false);
      setPaidNow('');
      setSplit(false);
      setSplitRupees('');
      setPhone('');
      setFeedback({ ok: true, text: 'Bill held. Recall it from the payment panel.' });
      await queryClient.invalidateQueries({ queryKey: ['holds'] });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof ApiError ? err.message : 'Could not hold this bill.' });
    }
  }

  async function recall(id: string) {
    try {
      const held = await api<{ payload: { lines: CartLine[]; discountRupees: string; extra?: string; shipping?: string; coupon?: string; phone: string; credit?: boolean; paidNow?: string; split?: boolean; splitRupees?: string; splitMethod?: 'cash' | 'upi' | 'card' | 'bank' } }>(`/api/v1/ops/holds/${id}/recall`, { method: 'POST' });
      setLines(held.payload.lines ?? []);
      setDiscountRupees(held.payload.discountRupees ?? '');
      setExtra(held.payload.extra ?? '');
      setShipping(held.payload.shipping ?? '');
      setCoupon(held.payload.coupon ?? '');
      setPhone(held.payload.phone ?? '');
      setCredit(Boolean(held.payload.credit));
      setPaidNow(held.payload.paidNow ?? '');
      setSplit(Boolean(held.payload.split));
      setSplitRupees(held.payload.splitRupees ?? '');
      if (held.payload.splitMethod) setSplitMethod(held.payload.splitMethod);
      setReceipt(null);
      await queryClient.invalidateQueries({ queryKey: ['holds'] });
      focusScan();
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof ApiError ? err.message : 'Could not recall that bill.' });
    }
  }

  const billDiscount = Math.min(
    Math.max(0, (Number.isFinite(discountPaise) ? discountPaise : 0) + (Number.isFinite(extraPaise) ? extraPaise : 0) + promoPaise),
    gross,
  );
  const gstByRate = new Map<number, { taxable: number; tax: number }>();
  if (gross > 0 && billDiscount >= 0) {
    let used = 0;
    lines.forEach((line, index) => {
      const share = index === lines.length - 1 ? billDiscount : Math.floor((billDiscount * line.pricePaise * line.qty) / gross);
      if (index < lines.length - 1) used += share;
      const lineGross = line.pricePaise * line.qty - (index === lines.length - 1 ? billDiscount - used : share);
      const rate = line.gstRatePercent;
      const lineTaxable = Math.round((lineGross * 100) / (100 + rate));
      const bucket = gstByRate.get(rate) ?? { taxable: 0, tax: 0 };
      bucket.taxable += lineTaxable;
      bucket.tax += lineGross - lineTaxable;
      gstByRate.set(rate, bucket);
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="POS Billing"
        subtitle={`${branch?.name ?? 'Pick a branch'} · ${location?.name ?? 'Counter'} · scan-first counter`}
        live={!needsBranch}
        tabs={<ModuleTabs set="sell" />}
        action={<p className="text-xs font-semibold text-mute">F2 Search · F6 Discount · F9 Customer · F12 Complete</p>}
      />
      <KpiGrid>
        <KpiCard tone="navy" icon={<ShoppingCart size={18} />} label="Lines" value={String(lines.length)} hint="Items on this bill" />
        <KpiCard tone="orange" icon={<Banknote size={18} />} label="Bill total" value={<MoneyText paise={totalPaise} />} hint="After discount" />
        <KpiCard tone={change >= 0 ? 'emerald' : 'rose'} icon={<CircleDot size={18} />} label="Change" value={<MoneyText paise={Math.max(change, 0)} />} hint={method === 'cash' ? 'Cash tender' : 'Non-cash tender'} />
        <KpiCard tone="sky" icon={<PauseCircle size={18} />} label="Holds" value={String(holds.data?.items.length ?? 0)} hint="Parked carts" />
      </KpiGrid>
      {needsBranch ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-[14px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <span className="font-semibold">Choose the counter branch</span>
          <span className="text-amber-900/80">“All branches” cannot take a bill — pick one above.</span>
          <select
            className="rounded-[10px] border border-amber-300 bg-white px-3 py-1.5 text-sm font-semibold"
            value=""
            onChange={(event) => desk.setBranchId(event.target.value)}
          >
            <option value="">Select branch…</option>
            {(branches.data?.items ?? []).map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[1.45fr_0.72fr]">
        <section className="flex min-h-0 flex-col">
          <form onSubmit={onScan} className="flex gap-2">
            <input
              ref={scanRef}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void onScan(event as unknown as FormEvent);
                }
              }}
              placeholder="Scan barcode or search by name, SKU, or part number..."
              className="w-full rounded-xl border-2 border-orange/70 bg-white px-4 py-3 text-base shadow-card outline-none focus:border-orange"
            />
            <Button type="submit" variant="orange">Add</Button>
          </form>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={`rounded-full px-3 py-1 text-xs font-semibold ${category === 'all' ? 'bg-orange text-white' : 'bg-white border border-line'}`} onClick={() => setCategory('all')}>All</button>
            {(categories.data?.items ?? []).map((item) => (
              <button key={item.id} type="button" className={`rounded-full px-3 py-1 text-xs font-semibold ${category === item.id ? 'bg-orange text-white' : 'bg-white border border-line'}`} onClick={() => setCategory(item.id)}>{item.name}</button>
            ))}
          </div>
          <div className="mt-2 grid max-h-40 grid-cols-2 gap-2 overflow-auto md:grid-cols-4">
            {(catalog.data?.items ?? []).filter((product) => category === 'all' || product.categoryId === category).slice(0, 16).flatMap((product) => product.stockItems.slice(0, 1).map((item) => (
              <button
                key={item.id}
                type="button"
                className="rounded-xl border border-line bg-white px-3 py-2 text-left text-sm shadow-card"
                onClick={() => {
                  if (!location) return;
                  void api<Resolved>('/api/v1/identifiers/resolve', { method: 'POST', body: JSON.stringify({ code: item.sku, locationId: location.id }) })
                    .then(addResolved)
                    .catch((err: unknown) => setFeedback({ ok: false, text: err instanceof ApiError ? err.message : 'Could not add that item.' }));
                }}
              >
                {product.imageUrl ? <img src={product.imageUrl} alt="" className="mb-1 h-12 w-full rounded-lg object-cover" /> : null}
                <span className="block truncate font-semibold">{product.name}</span>
                <span className="text-xs text-ink/50">{item.sku}</span>
              </button>
            )))}
          </div>
          <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden surface">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <p className="font-semibold">Cart ({lines.reduce((sum, line) => sum + line.qty, 0)} items)</p>
              <button
                type="button"
                className="text-sm font-semibold text-red-600"
                onClick={() => {
                  setLines([]);
                  setTender('');
                  setTenderTouched(false);
                }}
              >
                Clear cart
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-[#f8fafc] text-[11px] uppercase tracking-wide text-ink/45">
                  <tr>
                    <th className="px-4 py-2">Item</th>
                    <th className="px-3 py-2">SKU</th>
                    <th className="px-3 py-2">GST</th>
                    <th className="px-3 py-2">Qty</th>
                    <th className="px-4 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => (
                    <tr key={line.stockItemId} className={index === lines.length - 1 ? 'bg-orange/5' : ''}>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{line.name}</p>
                        <p className="text-xs text-ink/45">{line.variantName}</p>
                      </td>
                      <td className="px-3 py-3 font-mono text-xs">{line.sku}</td>
                      <td className="px-3 py-3">{line.gstRatePercent}%</td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1">
                          <button type="button" aria-label={`Decrease ${line.name}`} className="h-7 w-7 rounded border border-line" onClick={() => setLines((current) => current.flatMap((row) => (row.stockItemId === line.stockItemId ? (row.qty <= 1 ? [] : [{ ...row, qty: row.qty - 1 }]) : [row])))}>−</button>
                          <span className="w-6 text-center font-semibold">{line.qty}</span>
                          <button type="button" aria-label={`Increase ${line.name}`} className="h-7 w-7 rounded border border-line" onClick={() => addResolved(line)}>+</button>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">
                        <MoneyText paise={line.pricePaise * line.qty} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {lines.length === 0 ? <p className="px-4 py-16 text-center text-ink/40">Scan the first item. The cursor stays in the scan box.</p> : null}
            </div>
            {feedback ? (
              <p className={`border-t px-4 py-2 text-sm ${feedback.ok ? 'border-emerald-100 bg-emerald-50 text-emerald-800' : 'border-red-100 bg-red-50 text-red-700'}`}>
                {feedback.text}
              </p>
            ) : null}
          </div>
        </section>
        <aside className="flex flex-col gap-3">
          <div className="surface p-4">
            <p className="text-sm font-semibold">Customer</p>
            <input
              ref={phoneRef}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="Phone, optional. Blank is walk-in."
              className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
            {customerName ? <p className="mt-1 text-xs font-semibold text-emerald-700">Matched · {customerName}</p> : null}
            <input value={salesperson} onChange={(event) => setSalesperson(event.target.value)} placeholder="Sold by" className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm" />
          </div>
          <div className="surface p-4">
            <Row label={`Subtotal (${lines.length})`} value={<MoneyText paise={gross} />} />
            <label className="mt-2 flex items-center justify-between text-sm">
              <span>Discount <span className="text-ink/40">{hint}</span></span>
              <input ref={discountRef} value={discountRupees} onChange={(event) => setDiscountRupees(event.target.value)} className="w-20 rounded-md border border-line px-2 py-1 text-right" placeholder="₹" />
            </label>
            <label className="mt-2 flex items-center justify-between text-sm"><span>Extra discount</span><input value={extra} onChange={(event) => setExtra(event.target.value)} className="w-20 rounded-md border border-line px-2 py-1 text-right" placeholder="₹" /></label>
            <label className="mt-2 flex items-center justify-between text-sm"><span>Shipping</span><input value={shipping} onChange={(event) => setShipping(event.target.value)} className="w-20 rounded-md border border-line px-2 py-1 text-right" placeholder="₹" /></label>
            <input value={coupon} onChange={(event) => setCoupon(event.target.value)} placeholder="Promo code" className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            {promoPaise > 0 ? <div className="mt-1 flex justify-between text-sm"><span>Promo {promo?.title}</span><MoneyText paise={promoPaise} /></div> : null}
            <div className="mt-3 border-t border-line pt-2 text-xs text-ink/50">{quoteReady ? 'Priced on the server' : 'Pricing…'}</div>
            {quoteReady && serverQuote ? (
              <>
                <div className="mt-1 flex justify-between text-sm"><span>Taxable</span><MoneyText paise={serverQuote.taxablePaise} /></div>
                {serverQuote.cgstPaise ? <div className="mt-1 flex justify-between text-sm"><span>CGST</span><MoneyText paise={serverQuote.cgstPaise} /></div> : null}
                {serverQuote.sgstPaise ? <div className="mt-1 flex justify-between text-sm"><span>SGST</span><MoneyText paise={serverQuote.sgstPaise} /></div> : null}
                {serverQuote.igstPaise ? <div className="mt-1 flex justify-between text-sm"><span>IGST</span><MoneyText paise={serverQuote.igstPaise} /></div> : null}
              </>
            ) : (
              [...gstByRate.entries()].map(([rate, bucket]) => (
                <div key={rate} className="mt-1 flex justify-between text-sm">
                  <span>{rate}% taxable <MoneyText paise={bucket.taxable} /></span>
                  <MoneyText paise={bucket.tax} />
                </div>
              ))
            )}
            {quoteError ? <p className="mt-2 text-sm text-red-700">{quoteError}</p> : null}
            <div className="mt-3 flex items-center justify-between rounded-lg bg-orange px-3 py-3 text-white">
              <span className="text-sm font-semibold">Grand total</span>
              <span className="text-2xl font-bold"><MoneyText paise={totalPaise} /></span>
            </div>
          </div>
          <div className="surface p-4">
            <p className="text-sm font-semibold">Payment</p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(['cash', 'upi', 'card', 'bank'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setMethod(option);
                    if (option === 'cash') setTenderTouched(false);
                  }}
                  aria-pressed={method === option}
                  className={`min-h-11 rounded-lg border text-sm font-semibold capitalize ${method === option ? 'border-orange bg-orange text-white' : 'border-line'}`}
                >
                  {option}
                </button>
              ))}
            </div>
            {method === 'cash' ? (
              <label className="mt-3 block text-sm">
                Amount received
                <input
                  value={tender}
                  onChange={(event) => {
                    setTenderTouched(true);
                    setTender(event.target.value);
                  }}
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2"
                  placeholder="0.00"
                />
                <span className="mt-1 block text-ink/55">Change <MoneyText paise={Math.max(change, 0)} /></span>
              </label>
            ) : (
              <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Reference number" className="mt-3 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            )}
            <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={split} onChange={(event) => { setSplit(event.target.checked); if (event.target.checked) setCredit(false); }} /> Split payment</label>
            {split ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <select className="rounded-lg border border-line px-2 py-2 text-sm" value={splitMethod} onChange={(event) => setSplitMethod(event.target.value as 'cash' | 'upi' | 'card')}>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="bank">Bank</option>
                </select>
                <input className="rounded-lg border border-line px-2 py-2 text-sm" placeholder="Second amount ₹" value={splitRupees} onChange={(event) => setSplitRupees(event.target.value)} />
              </div>
            ) : null}
            <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={credit} onChange={(event) => { setCredit(event.target.checked); if (event.target.checked) setSplit(false); }} /> Pay later</label>
            {credit ? <input className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm" placeholder="Amount paid now ₹, or leave blank" value={paidNow} onChange={(event) => setPaidNow(event.target.value)} /> : null}
            <Button variant="orange" className="mt-3 min-h-12 w-full text-base" disabled={busy || lines.length === 0 || needsBranch || !location || !quoteReady} onClick={() => void complete()}>
              {busy ? 'Saving…' : needsBranch ? 'Pick a branch first' : quoteError ? 'Cannot complete' : !quoteReady && lines.length > 0 ? 'Pricing…' : 'Complete bill'}
            </Button>
            <Button variant="ghost" className="mt-2 w-full" disabled={lines.length === 0} onClick={() => void holdBill()}>Hold bill</Button>
            {(holds.data?.items ?? []).map((hold) => (
              <button key={hold.id} type="button" className="mt-1 block w-full text-left text-sm font-semibold text-orange" onClick={() => void recall(hold.id)}>
                Recall {hold.label}
              </button>
            ))}
          </div>
        </aside>
      </div>
      {receipt ? <ReceiptView receipt={receipt} changePaise={Math.max(change, 0)} onDone={newBill} /> : null}
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between">
      <span className="text-ink/60">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function ReceiptView({ receipt, changePaise, onDone }: { receipt: Receipt; changePaise: number; onDone: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-navy/50 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
        <div id="receipt" className="text-sm">
          <p className="text-center text-base font-semibold">{receipt.branchName}</p>
          <p className="text-center font-mono text-xs">GSTIN {receipt.gstin}</p>
          <p className="mt-2 text-center font-semibold">{receipt.number}</p>
          <p className="text-center text-xs text-ink/60">{receipt.customerName}</p>
          <div className="my-3 border-t border-dashed border-line" />
          {receipt.lines.map((line, index) => (
            <div key={index} className="flex justify-between gap-3 py-0.5">
              <span>
                {line.name} × {line.qty}
              </span>
              <MoneyText paise={line.lineTotalPaise} />
            </div>
          ))}
          <div className="my-3 border-t border-dashed border-line" />
          <div className="flex justify-between"><span>Taxable</span><MoneyText paise={receipt.taxablePaise} /></div>
          {receipt.cgstPaise > 0 ? <div className="flex justify-between"><span>CGST</span><MoneyText paise={receipt.cgstPaise} /></div> : null}
          {receipt.sgstPaise > 0 ? <div className="flex justify-between"><span>SGST</span><MoneyText paise={receipt.sgstPaise} /></div> : null}
          {receipt.igstPaise > 0 ? <div className="flex justify-between"><span>IGST</span><MoneyText paise={receipt.igstPaise} /></div> : null}
          <div className="mt-2 flex justify-between text-base font-semibold"><span>Total</span><MoneyText paise={receipt.totalPaise} /></div>
          {changePaise > 0 ? <div className="flex justify-between"><span>Change</span><MoneyText paise={changePaise} /></div> : null}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="ghost" onClick={() => window.print()}>Print</Button>
          <Button onClick={onDone}>New bill</Button>
        </div>
      </div>
    </div>
  );
}
