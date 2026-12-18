import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Banknote, Boxes, FileText, Percent, ShoppingBag, Wallet } from 'lucide-react';
import { useDesk } from '../../app/Layout';
import { Button } from '../../components/Button';
import { DataTable, Td } from '../../components/DataTable';
import { MoneyText } from '../../components/MoneyText';
import { PageHeader } from '../../components/PageHeader';
import { KpiCard, KpiGrid, Surface } from '../../components/Surface';
import { formatInrFromPaise } from '@shared';
import { api } from '../../lib/api';
import { allNavItems, canSeeNavItem } from '../../lib/deskNav';
import { can, isAdmin } from '../../lib/permissions';
import { useAuth } from '../../app/AuthContext';

interface Overview {
  todaySalesPaise: number;
  salesChangePercent: number | null;
  invoiceCount: number;
  invoiceChangePercent: number | null;
  averagePaise: number;
  marginPercent: number | null;
  cashPaise: number;
  stockValuePaise: number;
  lowStockCount: number;
  lowStock: Array<{ stockItemId: string; name: string; sku: string; variantName: string; branchCode: string; available: number; minStock: number }>;
  salesByBranch: Array<{ code: string; name: string; totalPaise: number; invoices: number; sharePercent: number }>;
  series: Array<{ label: string; totalPaise: number }>;
  recent: Array<{ id: string; number: string; customerName: string; totalPaise: number; createdAt?: string; branchCode: string }>;
  productCount: number;
  skuCount: number;
}

export function HomePage() {
  const { user } = useAuth();
  const { branchId } = useDesk();
  const canReport = can(user, 'report.report.view');
  const overview = useQuery({
    queryKey: ['overview', branchId],
    enabled: canReport,
    queryFn: () => api<Overview>(`/api/v1/reports/overview${branchId ? `?branchId=${branchId}` : ''}`),
  });
  const data = overview.data;
  const sales = useQuery({
    queryKey: ['report-sales'],
    enabled: can(user, 'report.report.view'),
    queryFn: () => api<{ duePaise: number }>('/api/v1/ops/reports/sales'),
  });
  const transfers = useQuery({
    queryKey: ['transfers'],
    enabled: can(user, 'transfer.transfer.view'),
    queryFn: () => api<{ items: Array<{ status: string }> }>('/api/v1/ops/transfers'),
  });
  const openTransfers = (transfers.data?.items ?? []).filter((row) => row.status === 'in_transit').length;
  const duePaise = sales.data?.duePaise ?? 0;
  const approvals = useQuery({
    queryKey: ['desk', 'approval'],
    enabled: can(user, 'organization.branch.manage'),
    queryFn: () => api<{ items: Array<{ status: string; title: string }> }>('/api/v1/desk/records?kind=approval'),
  });
  const waiting = (approvals.data?.items ?? []).filter((row) => row.status === 'open');

  if (!canReport) {
    return (
      <div className="page-enter space-y-4">
        <PageHeader
          title={`Welcome${user?.name ? `, ${user.name}` : ''}`}
          subtitle="Pick up where you left off."
          image="/dsm-hero-retail.jpg"
          action={can(user, 'pos.bill.create') ? <Link to="/pos"><Button variant="orange">Open POS</Button></Link> : undefined}
        />
        <Surface>
          <p className="font-semibold text-ink">Your modules</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {allNavItems().filter((item) => canSeeNavItem(user, item)).map((item) => (
              <Link key={item.to} to={item.to} className="rounded-[10px] border border-line px-3 py-2 text-sm font-semibold text-ink transition hover:border-orange/40 hover:bg-orange/[0.04]">
                {item.label}
              </Link>
            ))}
          </div>
        </Surface>
      </div>
    );
  }

  return (
    <div className="page-enter space-y-4">
      <PageHeader
        title="Business overview"
        subtitle="Sales, stock and cash across every counter — in real time."
        image="/dsm-hero-retail.jpg"
        live={overview.isSuccess && !overview.isFetching && Date.now() - overview.dataUpdatedAt < 60_000}
        updatedAt={overview.dataUpdatedAt}
        onRefresh={() => void overview.refetch()}
        action={can(user, 'pos.bill.create') ? <Link to="/pos"><Button variant="orange">Open POS</Button></Link> : undefined}
      />

      <KpiGrid>
        <KpiCard tone="orange" image="/dsm-hero-retail.jpg" icon={<ShoppingBag size={18} />} label="Today's sales" value={data ? <MoneyText paise={data.todaySalesPaise} /> : '—'} hint={deltaHint(data?.salesChangePercent, 'Counter collections')} />
        <KpiCard tone="sky" icon={<FileText size={18} />} label="Invoices" value={data ? String(data.invoiceCount) : '—'} hint={deltaHint(data?.invoiceChangePercent, 'Bills posted today')} />
        <KpiCard tone="navy" icon={<Wallet size={18} />} label="Average bill" value={data ? <MoneyText paise={data.averagePaise} /> : '—'} hint="Ticket size" />
        <KpiCard tone="emerald" icon={<Percent size={18} />} label="Gross margin" value={data?.marginPercent == null ? '—' : `${data.marginPercent}%`} hint="On today's lines" />
      </KpiGrid>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Alert tone="rose" title={`${data?.lowStockCount ?? 0} low stock`} detail="At or below reorder level" to="/stock" />
        <Alert tone="amber" title="Approvals" detail={waiting.length ? `${waiting.length} waiting · ${waiting[0]?.title ?? ''}` : 'Nothing waiting on you'} to="/office?tab=approvals" />
        <Alert tone="sky" title="Transfers in transit" detail={openTransfers ? `${openTransfers} waiting to be received` : 'No open transfers'} to="/transfers" />
        <Alert tone="orange" title="Receivables" detail={duePaise ? `${formatInrFromPaise(duePaise)} still due` : 'No credit dues'} to="/reports" />
      </div>

      <div className="grid gap-3 xl:grid-cols-[1.45fr_0.9fr]">
        <Surface>
          <div className="mb-2 flex items-center justify-between">
            <p className="font-semibold text-ink">Sales revenue</p>
            <span className="text-xs text-mute">Last 14 days</span>
          </div>
          <Trend series={data?.series ?? []} />
        </Surface>
        <Surface>
          <p className="mb-3 font-semibold text-ink">Sales by branch today</p>
          <ul className="space-y-3">
            {(data?.salesByBranch ?? []).map((branch) => (
              <li key={branch.code}>
                <div className="flex justify-between text-sm">
                  <span className="font-medium">{branch.name}</span>
                  <MoneyText paise={branch.totalPaise} />
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-orange/10">
                  <div className="h-full rounded-full bg-orange" style={{ width: `${Math.min(branch.sharePercent, 100)}%` }} />
                </div>
                <p className="mt-1 text-xs text-mute">{branch.sharePercent}% · {branch.invoices} bills</p>
              </li>
            ))}
          </ul>
        </Surface>
      </div>

      <KpiGrid cols={3}>
        <KpiCard tone="amber" icon={<Banknote size={18} />} label="Cash collected" value={data ? <MoneyText paise={data.cashPaise} /> : '—'} hint="Today at the counter" />
        <KpiCard tone="violet" image="/dsm-hero-stock.jpg" icon={<Boxes size={18} />} label="Stock value" value={data ? <MoneyText paise={data.stockValuePaise} /> : '—'} hint="On-hand inventory" />
        <KpiCard tone="sky" icon={<Boxes size={18} />} label="SKUs on file" value={data ? String(data.skuCount) : '—'} hint={`${data?.productCount ?? '—'} products`} />
      </KpiGrid>

      <div className="grid gap-3 xl:grid-cols-2">
        <DataTable
          dense
          columns={['Product', 'SKU', 'Branch', { label: 'Available', align: 'right' }]}
          toolbar={
            <>
              <p className="font-semibold">Low stock</p>
              <Link to="/stock" className="text-sm font-semibold text-orange">View all</Link>
            </>
          }
          empty={
            data && data.lowStock.length === 0 ? (
              <p className="px-4 py-8 text-sm text-mute">Nothing is under its reorder level.</p>
            ) : null
          }
        >
          {(data?.lowStock ?? []).map((row) => (
            <tr key={`${row.stockItemId}-${row.branchCode}`}>
              <Td dense>
                <p className="font-medium">{row.name}</p>
                <p className="text-xs text-mute">{row.variantName}</p>
              </Td>
              <Td dense mono>{row.sku}</Td>
              <Td dense>{row.branchCode}</Td>
              <Td dense align="right">
                <span className="font-semibold text-rose-600">{row.available}</span>
                <span className="text-mute"> / {row.minStock}</span>
              </Td>
            </tr>
          ))}
        </DataTable>
        <DataTable
          dense
          columns={['Bill', 'Customer', { label: 'Total', align: 'right' }]}
          toolbar={<p className="font-semibold">Recent bills</p>}
          empty={
            data && data.recent.length === 0 ? (
              <p className="px-4 py-8 text-sm text-mute">No bills yet today. Open POS to take the first one.</p>
            ) : null
          }
        >
          {(data?.recent ?? []).map((bill) => (
            <tr key={bill.id}>
              <Td dense>
                <Link to={`/invoices/${bill.id}`} className="font-semibold text-orange">{bill.number}</Link>
                <p className="text-xs text-mute">{bill.branchCode}</p>
              </Td>
              <Td dense>{bill.customerName}</Td>
              <Td dense align="right" className="font-semibold"><MoneyText paise={bill.totalPaise} /></Td>
            </tr>
          ))}
        </DataTable>
      </div>

      {isAdmin(user) ? (
        <Surface>
          <p className="font-semibold text-ink">Jump to a module</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {allNavItems().filter((item) => canSeeNavItem(user, item)).map((item) => (
              <Link key={item.to} to={item.to} className="rounded-[10px] border border-line px-3 py-2 text-sm font-semibold text-ink transition hover:border-orange/40 hover:bg-orange/[0.04]">
                {item.label}
              </Link>
            ))}
          </div>
        </Surface>
      ) : null}
    </div>
  );
}

function deltaHint(value: number | null | undefined, fallback: string) {
  if (value == null) return fallback;
  const up = value >= 0;
  return `${up ? '↑' : '↓'} ${Math.abs(value)}% vs yesterday · ${fallback}`;
}

function Alert({ tone, title, detail, to }: { tone: 'rose' | 'amber' | 'sky' | 'orange'; title: string; detail: string; to?: string }) {
  const colors = {
    rose: 'bg-rose-50 text-rose-900 border-rose-100',
    amber: 'bg-amber-50 text-amber-950 border-amber-100',
    sky: 'bg-sky-50 text-sky-950 border-sky-100',
    orange: 'bg-orange/10 text-ink border-orange/15',
  }[tone];
  const body = (
    <div className={`flex items-center justify-between rounded-[14px] border px-4 py-3 ${colors}`}>
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle size={15} /> {title}</p>
        <p className="mt-0.5 text-xs opacity-80">{detail}</p>
      </div>
      {to ? <ArrowRight size={16} className="opacity-60" /> : null}
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

function Trend({ series }: { series: Array<{ label: string; totalPaise: number }> }) {
  if (series.length === 0) return <p className="py-10 text-sm text-mute">Sales will draw here as bills are saved.</p>;
  const max = Math.max(...series.map((point) => point.totalPaise), 1);
  const width = 640;
  const height = 160;
  const step = width / Math.max(series.length - 1, 1);
  const coords = series.map((point, index) => {
    const x = index * step;
    const y = height - 16 - (point.totalPaise / max) * (height - 32);
    return { x, y, ...point };
  });
  const line = coords.map((point) => `${point.x},${point.y}`).join(' ');
  const area = `0,${height} ${line} ${width},${height}`;
  return (
    <svg viewBox={`0 0 ${width} ${height + 24}`} className="mt-1 w-full">
      <polygon points={area} fill="#ffedd5" />
      <polyline points={line} fill="none" stroke="#f97316" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
      {coords.map((point, index) => (
        <g key={point.label}>
          <circle cx={point.x} cy={point.y} r="3.5" fill="#ea580c" />
          {index % 2 === 0 ? <text x={point.x} y={height + 16} textAnchor="middle" fontSize="11" fill="#94a3b8">{point.label}</text> : null}
        </g>
      ))}
    </svg>
  );
}
