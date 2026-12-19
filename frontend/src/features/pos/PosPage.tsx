import type { FormEvent, ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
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
import { parseInrToPaise } from '@shared';

const toPaise = (rupees: string) => parseInrToPaise(rupees || '0') ?? 0;
const SHIPPING_CAP_PAISE = 1_000_000;

function cleanPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function amountError(label: string, value: string, capPaise?: number): string | null {
  if (!value.trim()) return null;
  const paise = parseInrToPaise(value);
  if (paise == null) return `${label} must be a rupee amount like 50 or 49.50.`;
  if (paise < 0) return `${label} cannot be negative.`;
  if (capPaise != null && paise > capPaise) return `${label} can be at most ₹${(capPaise / 100).toLocaleString('en-IN')}.`;
  return null;
}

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

interface QueuedBill {
  key: string;
  body: {
    locationId: string;
    lines: Array<{ stockItemId: string; qty: number; serialUnitId?: string }>;
    discountPaise: number;
    extraDiscountPaise: number;
    shippingPaise: number;
    couponCode?: string;
    salesperson?: string;
    payments: Array<{ method: string; amountPaise: number; reference?: string }>;
    customerPhone?: string;
    customerName?: string;
    approval?: { pin: string; reason: string };
  };
}

interface AttentionBill extends QueuedBill {
  reason: string;
}

const QUEUE_KEY = 'dsm-pos-queue';
const ATTENTION_KEY = 'dsm-pos-attention';

function readBills<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as T[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function canQueueOffline(body: QueuedBill['body']): boolean {
  if (body.lines.some((line) => line.serialUnitId)) return false;
  if (body.payments.length !== 1) return false;
  const method = body.payments[0]?.method;
  return method === 'cash' || method === 'upi' || method === 'card';
}

interface Receipt {
  number: string;
  branchName: string;
  gstin: string;
  seller?: {
    name: string;
    addressLine1: string;
    addressLine2: string;
    city: string;
    state: string;
    pincode: string;
    phone: string;
    email?: string;
    gstin: string;
  };
  invoiceMeta?: {
    logoUrl?: string;
    paymentTerms?: string;
    invoiceNotes?: string;
    bankDetails?: string;
    termsAndConditions?: string;
    printStyle?: 'standard' | 'compact';
  };
  customerName: string;
  customerPhone?: string;
  customerGstin?: string;
  lines: Array<{
    name: string;
    qty: number;
    unitPricePaise: number;
    taxablePaise?: number;
    cgstPaise?: number;
    sgstPaise?: number;
    igstPaise?: number;
    lineTotalPaise: number;
    gstRate: number;
  }>;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  shippingPaise?: number;
  paidPaise?: number;
  balancePaise?: number;
  payments: Array<{ method: string; amountPaise: number }>;
  createdAt?: string;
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
  const cartKey = `dsm-pos-cart:${user?.id ?? 'anon'}`;
  const [savedCart] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(cartKey) ?? 'null') as { lines: CartLine[]; phone: string; customerName: string; discountRupees: string; extra: string; coupon: string } | null;
    } catch {
      return null;
    }
  });
  const pendingName = useRef(savedCart?.customerName ?? '');
  const [lines, setLines] = useState<CartLine[]>(savedCart?.lines ?? []);
  const [code, setCode] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [discountRupees, setDiscountRupees] = useState(savedCart?.discountRupees ?? '');
  const [managerPin, setManagerPin] = useState('');
  const [managerReason, setManagerReason] = useState('');
  const [tender, setTender] = useState('');
  const [method, setMethod] = useState<'cash' | 'upi' | 'card' | 'bank'>('cash');
  const [reference, setReference] = useState('');
  const [phoneInput, setPhone] = useState(savedCart?.phone ?? '');
  const phone = cleanPhone(phoneInput);
  const phoneError = phoneInput.trim() && !/^[6-9]\d{9}$/.test(phone) ? 'Enter a 10-digit mobile number starting with 6, 7, 8 or 9.' : null;
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [split, setSplit] = useState(false);
  const [splitMethod, setSplitMethod] = useState<'cash' | 'upi' | 'card' | 'bank'>('upi');
  const [splitRupees, setSplitRupees] = useState('');
  const [credit, setCredit] = useState(false);
  const [paidNow, setPaidNow] = useState('');
  const [coupon, setCoupon] = useState(savedCart?.coupon ?? '');
  const [shipping, setShipping] = useState('');
  const [extra, setExtra] = useState(savedCart?.extra ?? '');
  const [salesperson, setSalesperson] = useState(() => user?.name ?? '');
  const [category, setCategory] = useState('all');
  const [customerName, setCustomerName] = useState(savedCart?.customerName ?? '');
  const [tenderTouched, setTenderTouched] = useState(false);
  const [queuedCount, setQueuedCount] = useState(() => readBills<QueuedBill>(QUEUE_KEY).length);
  const [attention, setAttention] = useState<AttentionBill[]>(() => readBills<AttentionBill>(ATTENTION_KEY));
  const [discardReasons, setDiscardReasons] = useState<Record<string, string>>({});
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
  const company = useQuery({
    queryKey: ['company'],
    queryFn: () =>
      api<{
        settings?: {
          allowAssignSalesperson?: boolean;
          defaultShippingPaise?: number;
        };
      }>('/api/v1/company'),
  });
  const allowAssignSalesperson = company.data?.settings?.allowAssignSalesperson ?? true;
  const defaultShippingRupees = company.data?.settings?.defaultShippingPaise
    ? String(company.data.settings.defaultShippingPaise / 100)
    : '';
  useEffect(() => {
    if (!shipping && defaultShippingRupees) setShipping(defaultShippingRupees);
  }, [defaultShippingRupees]);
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
  const shifts = useQuery({
    queryKey: ['desk', 'shift', 'pos'],
    queryFn: () => api<{ items: Array<{ status: string; createdBy: string | null }> }>('/api/v1/desk/records?kind=shift'),
  });
  const needsRegister = shifts.isSuccess && !shifts.data.items.some((row) => row.status === 'open' && row.createdBy === user?.id);

  useEffect(() => {
    if (lines.length === 0 && !phoneInput && !discountRupees && !extra && !coupon) localStorage.removeItem(cartKey);
    else localStorage.setItem(cartKey, JSON.stringify({ lines, phone: phoneInput, customerName, discountRupees, extra, coupon }));
  }, [cartKey, lines, phoneInput, customerName, discountRupees, extra, coupon]);

  useEffect(() => {
    scanRef.current?.focus();
  }, [lines, receipt]);

  useEffect(() => {
    if (!salesperson && user?.name) setSalesperson(user.name);
  }, [user?.name, salesperson]);

  async function flushQueue() {
    const queue = readBills<QueuedBill>(QUEUE_KEY);
    const kept: QueuedBill[] = [];
    const refused = readBills<AttentionBill>(ATTENTION_KEY);
    for (const item of queue) {
      try {
        await api('/api/v1/pos/bills', {
          method: 'POST',
          headers: { 'Idempotency-Key': item.key },
          body: JSON.stringify(item.body),
        });
      } catch (err) {
        if (err instanceof ApiError) refused.push({ ...item, reason: err.message });
        else kept.push(item);
      }
    }
    localStorage.setItem(QUEUE_KEY, JSON.stringify(kept));
    localStorage.setItem(ATTENTION_KEY, JSON.stringify(refused));
    setQueuedCount(kept.length);
    setAttention(refused);
  }

  useEffect(() => {
    void flushQueue();
    // Replay once when the counter opens. A later retry calls flushQueue again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const gross = lines.reduce((sum, line) => sum + line.pricePaise * line.qty, 0);
  const discountError = amountError('Discount', discountRupees, gross);
  const extraError = amountError('Extra discount', extra, gross);
  const shippingError = amountError('Shipping', shipping, SHIPPING_CAP_PAISE);
  const discountPaise = discountError ? 0 : toPaise(discountRupees);
  const extraPaise = extraError ? 0 : toPaise(extra);
  const shippingPaise = shippingError ? 0 : toPaise(shipping);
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
    managerPin,
    managerReason,
  });
  const [serverQuote, setServerQuote] = useState<{ totalPaise: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; roundOffPaise: number } | null>(null);
  const [quoteFor, setQuoteFor] = useState('');
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const quoteReady = Boolean(serverQuote) && quoteFor === quoteSignature && lines.length > 0;
  const totalPaise = quoteReady && serverQuote ? serverQuote.totalPaise : localTotalPaise;
  const tenderPaise = toPaise(tender);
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
          approval: managerPin && managerReason.trim().length >= 3 ? { pin: managerPin, reason: managerReason.trim() } : undefined,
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
  }, [quoteSignature, location, lines, discountPaise, extraPaise, shippingPaise, coupon, phone, managerPin, managerReason]);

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
    const digits = phone;
    const keep = pendingName.current;
    pendingName.current = '';
    if (!/^[6-9]\d{9}$/.test(digits)) {
      setCustomerName('');
      return;
    }
    let cancelled = false;
    void api<{ items: Array<{ name: string; phone: string | null }> }>(`/api/v1/customers?q=${encodeURIComponent(digits)}`)
      .then((result) => {
        if (cancelled) return;
        const match = result.items.find((row) => (row.phone ?? '').replace(/\D/g, '') === digits);
        setCustomerName(match?.name ?? keep);
      })
      .catch(() => {
        if (!cancelled) setCustomerName(keep);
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
    if (needsRegister) {
      setFeedback({ ok: false, text: 'Open your register with the opening cash before billing.' });
      return;
    }
    const fieldError = phoneError ?? discountError ?? extraError ?? shippingError;
    if (fieldError) {
      setFeedback({ ok: false, text: fieldError });
      return;
    }
    if (!quoteReady) {
      setFeedback({ ok: false, text: quoteError ?? 'Wait for the total, then complete the bill.' });
      return;
    }
    const splitPaise = toPaise(splitRupees);
    if (split && (splitPaise <= 0 || splitPaise >= totalPaise)) {
      setFeedback({ ok: false, text: 'The second payment must be more than zero and less than the total.' });
      return;
    }
    const cashDue = split ? totalPaise - splitPaise : totalPaise;
    if (!credit && method === 'cash' && tenderPaise < cashDue) {
      setFeedback({
        ok: false,
        text: split
          ? `Cash received ₹${(tenderPaise / 100).toFixed(2)} is less than the cash part ₹${(cashDue / 100).toFixed(2)}.`
          : 'Cash received is less than the total.',
      });
      return;
    }
    if (credit && !/^[6-9]\d{9}$/.test(phone)) {
      setFeedback({ ok: false, text: 'A pay-later bill needs a 10-digit customer phone.' });
      return;
    }
    const nowPaise = toPaise(paidNow);
    const payments = credit
      ? (nowPaise > 0 ? [{ method, amountPaise: nowPaise, reference: reference || undefined }] : [])
      : split
        ? [
            { method, amountPaise: totalPaise - splitPaise, reference: reference || undefined },
            { method: splitMethod, amountPaise: splitPaise },
          ]
        : [{ method, amountPaise: totalPaise, reference: reference || undefined }];
    const body: QueuedBill['body'] = {
      locationId: location.id,
      lines: lines.map((line) => ({ stockItemId: line.stockItemId, qty: line.qty, serialUnitId: line.serialUnitId || undefined })),
      discountPaise: Number.isFinite(discountPaise) ? discountPaise : 0,
      extraDiscountPaise: Number.isFinite(extraPaise) ? extraPaise : 0,
      shippingPaise: Number.isFinite(shippingPaise) ? shippingPaise : 0,
      couponCode: coupon || undefined,
      salesperson: allowAssignSalesperson ? salesperson || undefined : undefined,
      payments,
      customerPhone: phone || undefined,
      customerName: customerName || undefined,
      approval: managerPin && managerReason.trim().length >= 3 ? { pin: managerPin, reason: managerReason.trim() } : undefined,
    };
    setBusy(true);
    try {
      const bill = await api<Receipt>('/api/v1/pos/bills', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey.current },
        body: JSON.stringify(body),
      });
      setReceipt(bill);
      resetCart();
      setFeedback({ ok: true, text: `Bill ${bill.number} saved.` });
      beep(true);
      idempotencyKey.current = crypto.randomUUID();
    } catch (err) {
      if (!(err instanceof ApiError)) {
        if (!canQueueOffline(body) || credit) {
          setFeedback({ ok: false, text: 'The server did not answer. This cart is still here. Credit, serial, and split bills wait for the connection.' });
          beep(false);
          return;
        }
        const queue = readBills<QueuedBill>(QUEUE_KEY);
        queue.push({ key: idempotencyKey.current, body });
        localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
        setQueuedCount(queue.length);
        resetCart();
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

  function resetCart() {
    setLines([]);
    setDiscountRupees('');
    setExtra('');
    setShipping(defaultShippingRupees);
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
    setManagerPin('');
    setManagerReason('');
    pendingName.current = '';
  }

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
          label: customerName || phone || `${lines.length} items`,
          payload: { lines, discountRupees, extra, shipping, coupon, phone, customerName, credit, paidNow, split, splitRupees, splitMethod },
        }),
      });
      resetCart();
      setFeedback({ ok: true, text: 'Bill held. Recall it from the payment panel.' });
      await queryClient.invalidateQueries({ queryKey: ['holds'] });
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof ApiError ? err.message : 'Could not hold this bill.' });
    }
  }

  async function recall(id: string) {
    try {
      const held = await api<{ label?: string; payload: { lines: CartLine[]; discountRupees: string; extra?: string; shipping?: string; coupon?: string; phone: string; customerName?: string; credit?: boolean; paidNow?: string; split?: boolean; splitRupees?: string; splitMethod?: 'cash' | 'upi' | 'card' | 'bank' } }>(`/api/v1/ops/holds/${id}/recall`, { method: 'POST' });
      resetCart();
      setLines(held.payload.lines ?? []);
      setDiscountRupees(held.payload.discountRupees ?? '');
      setExtra(held.payload.extra ?? '');
      setShipping(held.payload.shipping ?? '');
      setCoupon(held.payload.coupon ?? '');
      if (cleanPhone(held.payload.phone ?? '') !== phone) pendingName.current = held.payload.customerName ?? '';
      setPhone(held.payload.phone ?? '');
      setCustomerName(held.payload.customerName ?? '');
      setFeedback({ ok: true, text: `Recalled ${held.payload.customerName || held.payload.phone || 'held bill'}.` });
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
      {needsRegister ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-[14px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <span className="font-semibold">No register open</span>
          <span className="text-amber-900/80">Open your register with the opening cash before taking bills.</span>
          <Link to="/registers" className="font-semibold text-orangeDark underline">Open register</Link>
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
              <p className="font-semibold">
                {(() => {
                  const units = lines.reduce((sum, line) => sum + line.qty, 0);
                  return `Cart (${lines.length} ${lines.length === 1 ? 'line' : 'lines'} · ${units} ${units === 1 ? 'unit' : 'units'})`;
                })()}
              </p>
              <button
                type="button"
                className="text-sm font-semibold text-red-600"
                onClick={() => {
                  resetCart();
                  setFeedback(null);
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
            {queuedCount > 0 || attention.length > 0 ? (
              <div className="border-t border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                <p className="font-semibold">
                  {queuedCount} bill{queuedCount === 1 ? '' : 's'} waiting to post
                  {attention.length > 0 ? ` · ${attention.length} need attention` : ''}
                </p>
                {attention.map((item) => (
                  <div key={item.key} className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="min-w-[12rem] flex-1">{item.reason}</span>
                    <Button
                      type="button"
                      onClick={() => {
                        const queue = readBills<QueuedBill>(QUEUE_KEY);
                        queue.push({ key: item.key, body: item.body });
                        const next = attention.filter((row) => row.key !== item.key);
                        localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
                        localStorage.setItem(ATTENTION_KEY, JSON.stringify(next));
                        setAttention(next);
                        void flushQueue();
                      }}
                    >
                      Retry
                    </Button>
                    <input
                      aria-label="Reason for discarding"
                      className="rounded border border-line px-2 py-1 text-sm"
                      placeholder="Why discard"
                      value={discardReasons[item.key] ?? ''}
                      onChange={(event) => setDiscardReasons((current) => ({ ...current, [item.key]: event.target.value }))}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        const reason = (discardReasons[item.key] ?? '').trim();
                        if (reason.length < 3) {
                          setFeedback({ ok: false, text: 'Say why this bill is being discarded.' });
                          return;
                        }
                        const next = attention.filter((row) => row.key !== item.key);
                        localStorage.setItem(ATTENTION_KEY, JSON.stringify(next));
                        setAttention(next);
                        setFeedback({ ok: true, text: `Discarded: ${reason}` });
                      }}
                    >
                      Discard
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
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
              value={phoneInput}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="Phone, optional. Blank is walk-in."
              aria-label="Customer phone"
              aria-invalid={Boolean(phoneError)}
              className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
            {phoneError ? <p className="mt-1 text-xs text-red-700">{phoneError}</p> : null}
            {phone && !phoneError ? (
              <input
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder="Customer name"
                aria-label="Customer name"
                className="mt-2 w-full rounded-lg border border-line px-3 py-2 text-sm"
              />
            ) : null}
            {allowAssignSalesperson ? (
              <label className="mt-3 block text-xs font-semibold text-mute">
                Sold by (staff)
                <input value={salesperson} onChange={(event) => setSalesperson(event.target.value)} placeholder="Salesperson" className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm font-normal text-ink" />
              </label>
            ) : null}
          </div>
          <div className="surface p-4">
            <Row label={`Subtotal (${lines.length})`} value={<MoneyText paise={gross} />} />
            <label className="mt-2 flex items-center justify-between text-sm">
              <span>Discount <span className="text-ink/40">{hint}</span></span>
              <input ref={discountRef} value={discountRupees} onChange={(event) => setDiscountRupees(event.target.value)} className="w-20 rounded-md border border-line px-2 py-1 text-right" placeholder="₹" />
            </label>
            <label className="flex items-center justify-between gap-2 text-sm">
              <span>Manager PIN</span>
              <input type="password" autoComplete="off" value={managerPin} onChange={(event) => setManagerPin(event.target.value)} className="w-24 rounded-md border border-line px-2 py-1 text-right" placeholder="PIN" inputMode="numeric" />
            </label>
            <label className="flex items-center justify-between gap-2 text-sm">
              <span>Reason</span>
              <input value={managerReason} onChange={(event) => setManagerReason(event.target.value)} className="w-36 rounded-md border border-line px-2 py-1" placeholder="Why" />
            </label>
            <label className="mt-2 flex items-center justify-between text-sm"><span>Extra discount</span><input value={extra} onChange={(event) => setExtra(event.target.value)} className="w-20 rounded-md border border-line px-2 py-1 text-right" placeholder="₹" /></label>
            <label className="mt-2 flex items-center justify-between text-sm"><span>Shipping</span><input value={shipping} onChange={(event) => setShipping(event.target.value)} className="w-20 rounded-md border border-line px-2 py-1 text-right" placeholder="₹" /></label>
            {[discountError, extraError, shippingError].filter(Boolean).map((text) => <p key={text} className="mt-1 text-xs text-red-700">{text}</p>)}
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
                <select className="rounded-lg border border-line px-2 py-2 text-sm" aria-label="Second payment method" value={splitMethod} onChange={(event) => setSplitMethod(event.target.value as 'cash' | 'upi' | 'card')}>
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
              {busy ? 'Saving…' : needsBranch ? 'Pick a branch first' : needsRegister ? 'Open a register first' : quoteError ? 'Cannot complete' : !quoteReady && lines.length > 0 ? 'Pricing…' : 'Complete bill'}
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

function invoiceDateLabel(iso?: string, plusDays = 0) {
  const date = iso ? new Date(iso) : new Date();
  return new Date(date.getTime() + plusDays * 86_400_000).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' });
}

function termDays(terms?: string) {
  const match = /net\s*(\d{1,3})/i.exec(terms ?? '');
  return match ? Number(match[1]) : 0;
}

function ReceiptView({ receipt, changePaise, onDone }: { receipt: Receipt; changePaise: number; onDone: () => void }) {
  const seller = receipt.seller;
  const meta = receipt.invoiceMeta;
  const compact = meta?.printStyle === 'compact';
  const sellerLines = seller
    ? [
        seller.name,
        [seller.addressLine1, seller.addressLine2].filter(Boolean).join(', '),
        [seller.city, seller.state, seller.pincode].filter(Boolean).join(' '),
        seller.phone ? `Phone: ${seller.phone}` : '',
        seller.email ? `Email: ${seller.email}` : '',
        `TAX ID: ${seller.gstin || receipt.gstin}`,
      ].filter(Boolean)
    : [receipt.branchName, `TAX ID: ${receipt.gstin}`];
  const paidPaise = receipt.paidPaise ?? receipt.payments.reduce((sum, payment) => sum + payment.amountPaise, 0);
  const balancePaise = receipt.balancePaise ?? Math.max(receipt.totalPaise - paidPaise, 0);
  const shippingPaise = receipt.shippingPaise ?? 0;
  const taxPaise = receipt.cgstPaise + receipt.sgstPaise + receipt.igstPaise;
  const statusLabel = balancePaise <= 0 ? 'Paid' : paidPaise > 0 ? 'Partially paid' : 'Due';
  const dateLabel = invoiceDateLabel(receipt.createdAt);
  const dueLabel = invoiceDateLabel(receipt.createdAt, termDays(meta?.paymentTerms));
  const shipTo = receipt.customerName && receipt.customerName !== 'Walk-in' ? receipt.customerName : '';
  const hasFooter = Boolean(meta?.invoiceNotes || meta?.bankDetails || meta?.termsAndConditions);

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-navy/50 p-3 sm:p-6">
      <div role="dialog" aria-modal="true" aria-label={`Invoice ${receipt.number}`} className={`my-2 w-full rounded-xl bg-white shadow-xl ${compact ? 'max-w-xl' : 'max-w-3xl'}`}>
        <div id="receipt" className={`invoice-sheet text-ink ${compact ? 'invoice-compact px-4 py-4 text-[12px] sm:px-6' : 'px-5 py-6 text-[13px] sm:px-8 sm:py-8'}`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-2">
              {meta?.logoUrl ? (
                <img src={meta.logoUrl} alt={seller?.name ?? receipt.branchName} className="max-h-12 max-w-[160px] object-contain" />
              ) : (
                <>
                  <span className="rounded-md bg-[#e11d2e] px-2.5 py-1 text-sm font-extrabold tracking-wide text-white">DSM</span>
                  <span className="text-lg font-extrabold tracking-wide text-[#e11d2e]">ELECTRO</span>
                </>
              )}
            </div>
            <div className="min-w-[11rem] text-right">
              <p className="text-2xl font-bold tracking-tight">Invoice</p>
              <dl className="mt-2 space-y-0.5 text-[12px]">
                <div className="flex justify-end gap-2"><dt className="text-ink/55">Invoice</dt><dd className="font-semibold">{receipt.number}</dd></div>
                <div className="flex justify-end gap-2"><dt className="text-ink/55">Invoice Date</dt><dd>{dateLabel}</dd></div>
                <div className="flex justify-end gap-2"><dt className="text-ink/55">Due Date</dt><dd>{dueLabel}</dd></div>
                {meta?.paymentTerms ? <div className="flex justify-end gap-2"><dt className="text-ink/55">Terms</dt><dd>{meta.paymentTerms}</dd></div> : null}
              </dl>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 bg-[#4b5563] px-3 py-1.5 text-[12px] font-semibold text-white">
            <span>Our Info:</span>
            <span>Customer:</span>
          </div>
          <div className="grid grid-cols-1 gap-4 border border-t-0 border-line px-3 py-3 sm:grid-cols-2">
            <div className="space-y-0.5 leading-snug">
              {sellerLines.map((line) => (
                <p key={line} className={line === sellerLines[0] ? 'font-semibold' : undefined}>{line}</p>
              ))}
              {shipTo ? (
                <div className="pt-3">
                  <p className="font-semibold">Shipping Address:</p>
                  <p>{shipTo}</p>
                  {receipt.customerPhone ? <p>Phone: {receipt.customerPhone}</p> : null}
                </div>
              ) : null}
            </div>
            <div className="space-y-0.5 leading-snug">
              <p className="font-semibold">{receipt.customerName || 'Walk-in'}</p>
              {receipt.customerPhone ? <p>Phone: {receipt.customerPhone}</p> : null}
              {receipt.customerGstin ? <p>TAX ID: {receipt.customerGstin}</p> : null}
            </div>
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-[#4b5563] text-[11px] uppercase tracking-wide text-white">
                  <th className="px-2 py-2 font-semibold">#</th>
                  <th className="px-2 py-2 font-semibold">Description</th>
                  <th className="px-2 py-2 text-right font-semibold">Price</th>
                  <th className="px-2 py-2 text-right font-semibold">Qty</th>
                  <th className="px-2 py-2 text-right font-semibold">Tax</th>
                  <th className="px-2 py-2 text-right font-semibold">SubTotal</th>
                </tr>
              </thead>
              <tbody>
                {receipt.lines.map((line, index) => {
                  const lineTax = (line.cgstPaise ?? 0) + (line.sgstPaise ?? 0) + (line.igstPaise ?? 0);
                  const unitTaxable = line.taxablePaise != null ? Math.round(line.taxablePaise / Math.max(line.qty, 1)) : line.unitPricePaise;
                  return (
                    <tr key={`${line.name}-${index}`} className="border-b border-line align-top odd:bg-slate-50/80">
                      <td className="px-2 py-2.5 tabular-nums text-ink/60">{index + 1}</td>
                      <td className="px-2 py-2.5 font-medium leading-snug">{line.name}</td>
                      <td className="px-2 py-2.5 text-right"><MoneyText paise={unitTaxable} /></td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{line.qty}</td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap">
                        <MoneyText paise={lineTax} />
                        <span className="text-ink/50"> ({line.gstRate.toFixed(2)}%)</span>
                      </td>
                      <td className="px-2 py-2.5 text-right font-medium"><MoneyText paise={line.lineTotalPaise} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-line px-3 py-3">
              <p className="font-semibold">Status: {statusLabel}</p>
              <p className="mt-2 flex justify-between gap-3"><span className="text-ink/60">Total Amount:</span><MoneyText paise={receipt.totalPaise} /></p>
              <p className="mt-1 flex justify-between gap-3"><span className="text-ink/60">Paid Amount:</span><MoneyText paise={paidPaise} /></p>
              {changePaise > 0 ? (
                <p className="mt-1 flex justify-between gap-3"><span className="text-ink/60">Change:</span><MoneyText paise={changePaise} /></p>
              ) : null}
            </div>
            <div className="rounded-md border border-line px-3 py-3">
              <p className="font-semibold">Summary:</p>
              <p className="mt-2 flex justify-between gap-3"><span className="text-ink/60">SubTotal:</span><MoneyText paise={receipt.taxablePaise} /></p>
              <p className="mt-1 flex justify-between gap-3"><span className="text-ink/60">Total Tax :</span><MoneyText paise={taxPaise} /></p>
              {shippingPaise > 0 ? (
                <p className="mt-1 flex justify-between gap-3"><span className="text-ink/60">Shipping:</span><MoneyText paise={shippingPaise} /></p>
              ) : null}
              {receipt.roundOffPaise ? (
                <p className="mt-1 flex justify-between gap-3"><span className="text-ink/60">Round off:</span><MoneyText paise={receipt.roundOffPaise} /></p>
              ) : null}
              <p className="mt-2 flex justify-between gap-3 border-t border-line pt-2 font-bold">
                <span>Balance Due:</span>
                <MoneyText paise={balancePaise} />
              </p>
            </div>
          </div>

          <div className="mt-10 flex justify-end">
            <div className="text-center text-[12px]">
              <p className="text-ink/55">Authorized person</p>
              <div className="mx-auto mt-2 flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#1d4ed8]/[40%] text-[9px] font-bold uppercase leading-tight text-[#1d4ed8]">
                DSM
                <br />
                Electro
              </div>
              <p className="mt-2 text-ink/55">(BusinessOwner)</p>
            </div>
          </div>
          {hasFooter ? (
            <div className="mt-6 space-y-3 border-t border-line pt-4 text-[12px] leading-relaxed text-ink/80">
              {meta?.invoiceNotes ? (
                <div>
                  <p className="font-semibold text-ink">Notes</p>
                  <p className="whitespace-pre-line">{meta.invoiceNotes}</p>
                </div>
              ) : null}
              {meta?.bankDetails ? (
                <div>
                  <p className="font-semibold text-ink">Bank details</p>
                  <p className="whitespace-pre-line">{meta.bankDetails}</p>
                </div>
              ) : null}
              {meta?.termsAndConditions ? (
                <div>
                  <p className="font-semibold text-ink">Terms &amp; conditions</p>
                  <p className="whitespace-pre-line">{meta.termsAndConditions}</p>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="invoice-actions grid grid-cols-2 gap-2 border-t border-line px-5 py-4 sm:px-8">
          <Button variant="ghost" onClick={() => window.print()}>Print</Button>
          <Button onClick={onDone}>New bill</Button>
        </div>
      </div>
    </div>
  );
}
