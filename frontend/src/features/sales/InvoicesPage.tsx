import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, IndianRupee, Receipt, Wallet } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { DataTable, Td } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { ModuleTabs } from '../../components/ModuleTabs';
import { MoneyText } from '../../components/MoneyText';
import { PageHeader } from '../../components/PageHeader';
import { StatusChip } from '../../components/StatusChip';
import { FilterBar, FilterChip, KpiCard, KpiGrid } from '../../components/Surface';
import { api } from '../../lib/api';
import { can } from '../../lib/permissions';

interface InvoiceRow {
  id: string;
  number: string;
  customerName: string;
  totalPaise: number;
  status: string;
  balancePaise?: number;
  createdAt?: string;
}

export function InvoicesPage() {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const path = can(user, 'sales.invoice.view') ? '/api/v1/sales/invoices' : '/api/v1/pos/invoices';
  const invoices = useQuery({
    queryKey: ['invoices', path, q],
    queryFn: () => api<{ items: InvoiceRow[] }>(`${path}${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  });
  const items = invoices.data?.items ?? [];
  const filtered = useMemo(
    () => items.filter((invoice) => status === 'all' || invoice.status === status || (status === 'due' && Boolean(invoice.balancePaise))),
    [items, status],
  );
  const duePaise = items.reduce((sum, row) => sum + (row.balancePaise ?? 0), 0);
  const paidCount = items.filter((row) => row.status === 'paid').length;
  const totalPaise = items.filter((row) => row.status !== 'cancelled').reduce((sum, row) => sum + row.totalPaise, 0);

  return (
    <div>
      <PageHeader
        title="Invoices"
        subtitle="Open a bill to print the tax invoice, collect a due, or take a return."
        image="/dsm-hero-retail.jpg"
        tabs={<ModuleTabs set="sell" />}
      />
      <KpiGrid>
        <KpiCard tone="sky" icon={<Receipt size={18} />} label="Invoices" value={String(items.length)} hint="Loaded in this list" />
        <KpiCard tone="orange" icon={<IndianRupee size={18} />} label="Listed total" value={<MoneyText paise={totalPaise} />} hint="Visible bills, not cancelled" />
        <KpiCard tone="emerald" icon={<FileText size={18} />} label="Paid" value={String(paidCount)} hint="Fully settled" />
        <KpiCard tone="rose" icon={<Wallet size={18} />} label="Still due" value={<MoneyText paise={duePaise} />} hint="Open balances" />
      </KpiGrid>
      <FilterBar>
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Find by number, customer, or phone"
          className="min-w-[240px] flex-1 px-3 text-sm"
        />
        {(['all', 'paid', 'partially_paid', 'posted', 'due'] as const).map((item) => (
          <FilterChip key={item} active={status === item} onClick={() => setStatus(item)}>
            {item.replace('_', ' ')}
          </FilterChip>
        ))}
      </FilterBar>
      <DataTable
        columns={['Number', 'Customer', 'Status', { label: 'Total', align: 'right' }]}
        toolbar={
          <>
            <p className="text-sm font-semibold text-ink">{filtered.length} invoices</p>
            <span className="text-xs text-mute">Click a number to open the bill</span>
          </>
        }
        empty={
          invoices.data && filtered.length === 0 ? (
            <EmptyState
              title={items.length === 0 ? 'No invoices yet' : 'No invoices match'}
              body={items.length === 0 ? 'Open POS and complete a bill to see it here.' : 'Try another status filter, or clear the search.'}
            />
          ) : null
        }
      >
        {filtered.map((invoice) => (
          <tr key={invoice.id}>
            <Td className="font-semibold">
              <Link className="text-orange" to={`/invoices/${invoice.id}`}>
                {invoice.number}
              </Link>
            </Td>
            <Td>{invoice.customerName}</Td>
            <Td>
              <StatusChip status={invoice.balancePaise ? 'due' : invoice.status} />
            </Td>
            <Td align="right" className="font-semibold">
              <MoneyText paise={invoice.totalPaise} />
            </Td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}
