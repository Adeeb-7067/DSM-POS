import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Phone, UserRound, Users } from 'lucide-react';
import { Button } from '../../components/Button';
import { DataTable, Td } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { MoneyText } from '../../components/MoneyText';
import { PageHeader } from '../../components/PageHeader';
import { FilterBar, FilterChip, KpiCard, KpiGrid } from '../../components/Surface';
import { ApiError, api } from '../../lib/api';
import { can } from '../../lib/permissions';
import { useAuth } from '../../app/AuthContext';

interface Customer {
  id: string;
  name: string;
  phone: string | null;
  type: string;
  gstin: string;
  state: string;
  creditLimitPaise: number;
}

export function CustomersPage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'gst' | 'walkin'>('all');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const customers = useQuery({
    queryKey: ['customers', q],
    queryFn: () => api<{ items: Customer[] }>(`/api/v1/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  });
  const history = useQuery({
    queryKey: ['customer-history', openId],
    enabled: Boolean(openId),
    queryFn: () =>
      api<{ items: Array<{ id: string; number: string; totalPaise: number; balancePaise: number; status: string }> }>(
        `/api/v1/ops/customers/${openId}/history`,
      ),
  });
  const create = useMutation({
    mutationFn: () =>
      api('/api/v1/customers', {
        method: 'POST',
        body: JSON.stringify({ name, phone: phone || undefined, gstin: gstin || undefined }),
      }),
    onSuccess: async () => {
      setName('');
      setPhone('');
      setGstin('');
      setError(null);
      setAdding(false);
      await client.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save the customer.'),
  });

  const items = customers.data?.items ?? [];
  const filtered = useMemo(
    () =>
      items.filter((customer) => {
        if (kind === 'gst') return Boolean(customer.gstin);
        if (kind === 'walkin') return !customer.gstin;
        return true;
      }),
    [items, kind],
  );
  const withGst = items.filter((customer) => customer.gstin).length;
  const withPhone = items.filter((customer) => customer.phone).length;
  const creditPaise = items.reduce((sum, customer) => sum + customer.creditLimitPaise, 0);

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle="Find a buyer by phone at the counter. Business customers carry a GSTIN so the bill uses the right tax."
        image="/dsm-hero-retail.jpg"
        action={
          can(user, 'customer.customer.manage') ? (
            <Button variant="orange" onClick={() => setAdding(true)}>
              Add customer
            </Button>
          ) : undefined
        }
      />
      <KpiGrid>
        <KpiCard tone="navy" icon={<Users size={18} />} label="Customers" value={String(items.length)} hint="On file" />
        <KpiCard tone="sky" icon={<Building2 size={18} />} label="With GSTIN" value={String(withGst)} hint="B2B buyers" />
        <KpiCard tone="orange" icon={<Phone size={18} />} label="With phone" value={String(withPhone)} hint="Ready for POS lookup" />
        <KpiCard tone="emerald" icon={<UserRound size={18} />} label="Credit limits" value={<MoneyText paise={creditPaise} />} hint="Total approved" />
      </KpiGrid>
      <FilterBar>
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Search name, phone, or GSTIN"
          className="min-w-[240px] flex-1 px-3 text-sm"
        />
        <FilterChip active={kind === 'all'} onClick={() => setKind('all')}>
          All
        </FilterChip>
        <FilterChip active={kind === 'gst'} onClick={() => setKind('gst')} tone="orange">
          GST buyers
        </FilterChip>
        <FilterChip active={kind === 'walkin'} onClick={() => setKind('walkin')}>
          Walk-in
        </FilterChip>
      </FilterBar>
      {adding ? (
        <Modal title="Add customer" onClose={() => setAdding(false)}>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              create.mutate();
            }}
          >
            <input className="w-full px-3 text-sm" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} />
            <input className="w-full px-3 text-sm" placeholder="Phone" value={phone} onChange={(event) => setPhone(event.target.value)} />
            <input className="w-full px-3 text-sm" placeholder="GSTIN, optional" value={gstin} onChange={(event) => setGstin(event.target.value)} />
            {error ? <p className="text-sm text-red-700">{error}</p> : null}
            <Button type="submit" variant="orange" className="w-full">
              Save customer
            </Button>
          </form>
        </Modal>
      ) : null}
      {openId ? (
        <div className="surface mb-4 p-4 text-sm">
          <p className="font-semibold">Purchase history for {items.find((customer) => customer.id === openId)?.name ?? 'this customer'}</p>
          {(history.data?.items ?? []).map((row) => (
            <p key={row.id} className="flex justify-between border-t border-line py-2">
              <Link className="font-semibold text-orange" to={`/invoices/${row.id}`}>
                {row.number}
              </Link>
              <span className={row.status === 'cancelled' ? 'text-mute line-through' : undefined}>
                <MoneyText paise={row.totalPaise} />
                {row.status === 'cancelled' ? <span className="ml-2 no-underline">Cancelled</span> : row.balancePaise ? <> · <MoneyText paise={row.balancePaise} /> due</> : null}
              </span>
            </p>
          ))}
          {history.data && history.data.items.length === 0 ? <p className="mt-2 text-mute">No bills for this customer yet.</p> : null}
        </div>
      ) : null}
      <DataTable
        columns={['Name', 'Phone', 'GSTIN', 'State', { label: 'Credit limit', align: 'right' }]}
        toolbar={
          <>
            <p className="text-sm font-semibold">{filtered.length} customers</p>
            <span className="text-xs text-mute">Click a row for purchase history</span>
          </>
        }
        empty={
          customers.data && filtered.length === 0 ? (
            <EmptyState title="No customers match" body="Try another filter, or add the first buyer." />
          ) : null
        }
      >
        {filtered.map((customer) => (
          <tr key={customer.id} className="cursor-pointer" onClick={() => setOpenId(customer.id)}>
            <Td className="font-semibold">
              <span className="mr-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-orange/15 text-xs font-extrabold text-orange">
                {customer.name.slice(0, 1).toUpperCase()}
              </span>
              {customer.name}
            </Td>
            <Td>{customer.phone ?? '—'}</Td>
            <Td mono>{customer.gstin || '—'}</Td>
            <Td>{customer.state || '—'}</Td>
            <Td align="right">
              <MoneyText paise={customer.creditLimitPaise} />
            </Td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}
