import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  ChevronDown,
  Image as ImageIcon,
  LayoutDashboard,
  MapPin,
  Menu,
  X,
  Package,
  Receipt,
  Search,
  Settings,
  ShoppingCart,
  Tag,
  Truck,
  UserCog,
  Users,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { api, type BranchCard } from '../lib/api';
import { allNavItems, deskNavGroups, groupForPath, visibleNavItems } from '../lib/deskNav';
import { can } from '../lib/permissions';

interface Desk {
  branchId: string;
  setBranchId: (id: string) => void;
  branches: BranchCard[];
  /** Resolved branch for writes when “All” is not allowed (e.g. POS). */
  activeBranchId: string;
}

const BRANCH_KEY = 'dsm.desk.branchId';

const DeskContext = createContext<Desk>({
  branchId: '',
  setBranchId: () => undefined,
  branches: [],
  activeBranchId: '',
});

export function useDesk(): Desk {
  return useContext(DeskContext);
}

/** @deprecated Prefer allNavItems / deskNavGroups from lib/deskNav */
export const navGroups = deskNavGroups;

const icons: Record<string, ReactNode> = {
  '/': <LayoutDashboard size={18} />,
  '/pos': <ShoppingCart size={18} />,
  '/invoices': <Receipt size={18} />,
  '/quotes': <Receipt size={18} />,
  '/registers': <Receipt size={18} />,
  '/promos': <Tag size={18} />,
  '/products': <Package size={18} />,
  '/images': <ImageIcon size={18} />,
  '/stock': <Boxes size={18} />,
  '/purchases': <Truck size={18} />,
  '/orders': <Truck size={18} />,
  '/suppliers': <Truck size={18} />,
  '/supplier-returns': <Truck size={18} />,
  '/transfers': <ArrowLeftRight size={18} />,
  '/labels': <Package size={18} />,
  '/categories': <Package size={18} />,
  '/reports': <BarChart3 size={18} />,
  '/statements': <BarChart3 size={18} />,
  '/books': <BookOpen size={18} />,
  '/accounts': <BookOpen size={18} />,
  '/staff': <UserCog size={18} />,
  '/people': <UserCog size={18} />,
  '/office': <BookOpen size={18} />,
  '/settings': <Settings size={18} />,
  '/customers': <Users size={18} />,
  '/crm': <Users size={18} />,
  '/branches': <Settings size={18} />,
};

function readSavedBranch(): string {
  try {
    return localStorage.getItem(BRANCH_KEY) ?? '';
  } catch {
    return '';
  }
}

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const searchRef = useRef<HTMLInputElement>(null);
  const [branchId, setBranchIdState] = useState(readSavedBranch);
  const [search, setSearch] = useState('');
  const [openGroup, setOpenGroup] = useState(() => groupForPath(location.pathname));
  const branches = useQuery({
    queryKey: ['branches'],
    queryFn: () => api<{ items: BranchCard[] }>('/api/v1/branches?limit=100'),
  });
  const company = useQuery({
    queryKey: ['company'],
    queryFn: () => api<{ logoUrl: string }>('/api/v1/company'),
  });
  const alerts = useQuery({
    queryKey: ['overview', branchId],
    enabled: can(user, 'report.report.view'),
    queryFn: () => api<{ lowStockCount: number }>(`/api/v1/reports/overview${branchId ? `?branchId=${branchId}` : ''}`),
  });
  const items = branches.data?.items ?? [];

  const setBranchId = (id: string) => {
    setBranchIdState(id);
    try {
      if (id) localStorage.setItem(BRANCH_KEY, id);
      else localStorage.removeItem(BRANCH_KEY);
    } catch {
      // private mode
    }
  };

  // Auto-pick branch: saved → single scoped branch → single company branch
  useEffect(() => {
    if (!items.length) return;
    if (branchId && items.some((branch) => branch.id === branchId)) return;
    if (branchId && !items.some((branch) => branch.id === branchId)) {
      setBranchId('');
      return;
    }
    const scoped = user?.scope.type === 'branches' ? user.scope.branchIds.filter((id) => items.some((branch) => branch.id === id)) : [];
    if (scoped.length === 1) {
      setBranchId(scoped[0]!);
      return;
    }
    if (items.length === 1) setBranchId(items[0]!.id);
  }, [items, branchId, user]);

  const activeBranchId =
    branchId ||
    (user?.scope.type === 'branches' && user.scope.branchIds.length === 1 ? user.scope.branchIds[0]! : '') ||
    (items.length === 1 ? items[0]!.id : '');

  const desk = useMemo<Desk>(
    () => ({ branchId, setBranchId, branches: items, activeBranchId }),
    [branchId, items, activeBranchId],
  );

  const initials = (user?.name ?? 'DS')
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  const [navOpen, setNavOpen] = useState(false);
  const branchOptions = (
    <>
      <option value="">{items.length > 1 ? `All branches (${items.length})` : items[0]?.code ?? 'Branch'}</option>
      {items.map((branch) => (
        <option key={branch.id} value={branch.id}>
          {branch.name} ({branch.code})
        </option>
      ))}
    </>
  );

  useEffect(() => {
    setOpenGroup(groupForPath(location.pathname));
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <DeskContext.Provider value={desk}>
      <div className="flex h-screen text-ink">
        {navOpen ? <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" aria-hidden="true" onClick={() => setNavOpen(false)} /> : null}
        <aside
          id="desk-nav"
          className={`fixed inset-y-0 left-0 z-50 flex h-full w-[248px] shrink-0 flex-col border-r border-white/10 bg-navy text-white transition-transform lg:static lg:translate-x-0 ${navOpen ? 'translate-x-0' : '-translate-x-full'}`}
        >
          <div className="border-b border-white/10 px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="flex-1 rounded-xl bg-white px-3 py-1.5">
                <img src={company.data?.logoUrl || '/dsm-electro.png'} alt="DSM Electro" className="mx-auto h-9 w-auto object-contain" />
              </div>
              <button type="button" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 lg:hidden" aria-label="Close menu" onClick={() => setNavOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Retail desk</p>
          </div>
          <label className="block px-3 pt-2 sm:hidden">
            <span className="sr-only">Branch scope</span>
            <select
              className="w-full rounded-lg border border-white/20 bg-navy px-2 py-1.5 text-sm text-white"
              value={branchId}
              onChange={(event) => setBranchId(event.target.value)}
            >
              {branchOptions}
            </select>
          </label>
          <nav className="no-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-2" aria-label="Main">
            {deskNavGroups.map((group) => {
              const links = visibleNavItems(user, group);
              if (links.length === 0) return null;
              if (!group.label) {
                return (
                  <div key={group.id} className="space-y-0.5">
                    {links.map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        className={({ isActive }) =>
                          `flex min-h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-medium transition ${
                            isActive ? 'bg-orange text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                          }`
                        }
                      >
                        {icons[item.to]}
                        {item.label}
                      </NavLink>
                    ))}
                  </div>
                );
              }
              const expanded = openGroup === group.id;
              const lead = links[0]!;
              return (
                <div key={group.id}>
                  <div className="flex items-center gap-0.5">
                    <NavLink
                      to={lead.to}
                      end={lead.end}
                      onClick={() => setOpenGroup(group.id)}
                      className={({ isActive }) =>
                        `flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 text-[13px] font-medium transition ${
                          isActive || expanded ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                        }`
                      }
                    >
                      {icons[lead.to]}
                      <span className="truncate">{group.label}</span>
                    </NavLink>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-label={expanded ? `Hide ${group.label} pages` : `Show ${group.label} pages`}
                      className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                      onClick={() => setOpenGroup((current) => (current === group.id ? '' : group.id))}
                    >
                      <ChevronDown size={14} className={`transition ${expanded ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                  {expanded ? (
                    <div className="mt-0.5 space-y-0.5 pb-1 pl-2">
                      {links.map((item) => (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          className={({ isActive }) =>
                            `flex min-h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-medium transition ${
                              isActive ? 'bg-white/12 font-semibold text-white' : 'text-slate-400 hover:bg-white/10 hover:text-white'
                            }`
                          }
                        >
                          {icons[item.to]}
                          {item.label}
                        </NavLink>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </nav>
          <div className="border-t border-white/10 p-2">
            <div className="flex items-center gap-2 px-1">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-orange text-xs font-bold text-white">{initials}</span>
              <span className="min-w-0">
                <p className="truncate text-sm font-semibold">{user?.name}</p>
                <p className="truncate text-xs text-slate-400">{user?.email}</p>
              </span>
            </div>
            <button type="button" className="mt-1 w-full rounded-lg px-3 py-1.5 text-left text-sm font-semibold text-slate-300 hover:bg-white/10 hover:text-white" onClick={() => void logout()}>
              Sign out
            </button>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-[64px] items-center gap-2 border-b border-line bg-paper/95 px-3 backdrop-blur sm:gap-3 sm:px-5">
            <button
              type="button"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-white shadow-sm lg:hidden"
              aria-label="Open menu"
              aria-controls="desk-nav"
              aria-expanded={navOpen}
              onClick={() => setNavOpen(true)}
            >
              <Menu size={18} />
            </button>
            <label className="relative hidden shrink-0 sm:block">
              <MapPin size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-orange" />
              <select
                className="appearance-none rounded-full border border-line bg-white py-2 pl-9 pr-9 text-sm font-semibold shadow-sm"
                value={branchId}
                onChange={(event) => setBranchId(event.target.value)}
                aria-label="Branch scope"
              >
                {branchOptions}
              </select>
            </label>
            <form
              className="relative mx-auto min-w-0 w-full max-w-[36rem] flex-1"
              onSubmit={(event) => {
                event.preventDefault();
                navigate(search.trim() ? `/search?q=${encodeURIComponent(search.trim())}` : '/products');
              }}
            >
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search SKU, invoice, customer or branch..."
                aria-label="Search"
                className="w-full rounded-full border border-line bg-white py-2.5 pl-10 pr-3 text-sm sm:pr-16 shadow-sm outline-none focus:border-orange"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-line bg-canvas px-1.5 py-0.5 text-[10px] font-semibold text-mute sm:inline">
                Ctrl K
              </span>
            </form>
            <button type="button" className="relative flex h-10 w-10 items-center justify-center rounded-full border border-line bg-white shadow-sm" onClick={() => navigate('/stock')} aria-label="Stock alerts">
              <Bell size={16} />
              {(alerts.data?.lowStockCount ?? 0) > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                  {alerts.data?.lowStockCount}
                </span>
              ) : null}
            </button>
            <div className="flex items-center gap-2 rounded-full border border-line bg-white py-1 pl-1 pr-3 shadow-sm">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-navyMid text-xs font-bold text-white">{initials}</span>
              <span className="hidden leading-tight sm:block">
                <span className="block text-sm font-semibold">{user?.name}</span>
                <span className="block text-[11px] text-mute">{user?.roles[0]?.name}</span>
              </span>
            </div>
          </header>
          <main className="no-scrollbar min-h-0 flex-1 overflow-auto px-3 py-3 sm:px-5 sm:py-5">
            <Outlet />
          </main>
        </div>
      </div>
    </DeskContext.Provider>
  );
}

export { allNavItems, deskNavGroups };
