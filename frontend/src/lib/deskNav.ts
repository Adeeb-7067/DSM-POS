import type { SessionUser } from './api';
import { can } from './permissions';

export type TabSet = 'sell' | 'catalog' | 'purchase';

export interface DeskNavItem {
  to: string;
  label: string;
  end?: boolean;
  permission: string | null;
  /** Reachable by address, but not shown in the sidebar. */
  hidden?: boolean;
  /** Short label when this route also appears in module tabs. */
  tab?: { set: TabSet; label: string };
}

/** Paths the app renders. Detail routes reuse the permission of `permissionPath`. */
export const appRoutes: Array<{ path: string; permissionPath: string }> = [
  { path: '', permissionPath: '/' },
  { path: 'pos', permissionPath: '/pos' },
  { path: 'products', permissionPath: '/products' },
  { path: 'images', permissionPath: '/images' },
  { path: 'stock', permissionPath: '/stock' },
  { path: 'warehouse', permissionPath: '/warehouse' },
  { path: 'invoices', permissionPath: '/invoices' },
  { path: 'invoices/:id', permissionPath: '/invoices' },
  { path: 'customers', permissionPath: '/customers' },
  { path: 'branches', permissionPath: '/branches' },
  { path: 'purchases', permissionPath: '/purchases' },
  { path: 'transfers', permissionPath: '/transfers' },
  { path: 'reports', permissionPath: '/reports' },
  { path: 'books', permissionPath: '/books' },
  { path: 'staff', permissionPath: '/staff' },
  { path: 'search', permissionPath: '/search' },
  { path: 'quotes', permissionPath: '/quotes' },
  { path: 'orders', permissionPath: '/orders' },
  { path: 'suppliers', permissionPath: '/suppliers' },
  { path: 'supplier-returns', permissionPath: '/supplier-returns' },
  { path: 'labels', permissionPath: '/labels' },
  { path: 'categories', permissionPath: '/categories' },
  { path: 'crm', permissionPath: '/crm' },
  { path: 'accounts', permissionPath: '/accounts' },
  { path: 'statements', permissionPath: '/statements' },
  { path: 'people', permissionPath: '/people' },
  { path: 'office', permissionPath: '/office' },
  { path: 'settings', permissionPath: '/settings' },
  { path: 'promos', permissionPath: '/promos' },
  { path: 'registers', permissionPath: '/registers' },
];

export interface DeskNavGroup {
  id: string;
  label: string;
  items: DeskNavItem[];
}

/** Single source for sidebar + module tabs. */
export const deskNavGroups: DeskNavGroup[] = [
  {
    id: 'home',
    label: '',
    items: [
      { to: '/', label: 'Dashboard', end: true, permission: null },
      { to: '/search', label: 'Search', permission: null, hidden: true },
    ],
  },
  {
    id: 'sell',
    label: 'Sell',
    items: [
      { to: '/pos', label: 'POS Billing', permission: 'pos.bill.create', tab: { set: 'sell', label: 'POS' } },
      { to: '/invoices', label: 'Invoices', permission: 'pos.bill.create', tab: { set: 'sell', label: 'Invoices' } },
      { to: '/quotes', label: 'Quotes', permission: 'sales.invoice.create', tab: { set: 'sell', label: 'Quotes' } },
      { to: '/registers', label: 'Registers', permission: 'pos.bill.create', tab: { set: 'sell', label: 'Registers' } },
      { to: '/promos', label: 'Promo codes', permission: 'sales.invoice.create', tab: { set: 'sell', label: 'Promos' } },
    ],
  },
  {
    id: 'catalog',
    label: 'Product & stock',
    items: [
      { to: '/warehouse', label: 'Warehouse orders', permission: 'transfer.transfer.view', tab: { set: 'catalog', label: 'Warehouse' } },
      { to: '/products', label: 'Products & QR', permission: 'product.product.view', tab: { set: 'catalog', label: 'Products' } },
      { to: '/images', label: 'Images', permission: 'product.product.view', tab: { set: 'catalog', label: 'Images' } },
      { to: '/stock', label: 'Inventory', permission: 'inventory.balance.view', tab: { set: 'catalog', label: 'Inventory' } },
      { to: '/purchases', label: 'Purchases', permission: 'purchasing.order.view', tab: { set: 'purchase', label: 'Purchases' } },
      { to: '/orders', label: 'Purchase orders', permission: 'purchasing.order.create', tab: { set: 'purchase', label: 'Orders' } },
      { to: '/suppliers', label: 'Suppliers', permission: 'purchasing.order.view', tab: { set: 'purchase', label: 'Suppliers' } },
      { to: '/supplier-returns', label: 'Supplier returns', permission: 'purchasing.grn.create', tab: { set: 'purchase', label: 'Returns' } },
      { to: '/transfers', label: 'Transfers', permission: 'transfer.transfer.view', tab: { set: 'purchase', label: 'Transfers' } },
      { to: '/labels', label: 'Label sheets', permission: 'product.product.view', tab: { set: 'catalog', label: 'Labels' } },
      { to: '/categories', label: 'Categories', permission: 'product.product.view', tab: { set: 'catalog', label: 'Categories' } },
    ],
  },
  {
    id: 'office',
    label: 'Office',
    items: [
      { to: '/reports', label: 'Reports', permission: 'report.report.view' },
      { to: '/statements', label: 'Statements', permission: 'report.report.view' },
      { to: '/books', label: 'Books', permission: 'accounting.journal.view' },
      { to: '/accounts', label: 'Accounts', permission: 'accounting.journal.view' },
      { to: '/staff', label: 'Staff', permission: 'user.user.view' },
      { to: '/people', label: 'People', permission: 'user.user.view' },
      { to: '/office', label: 'Office', permission: 'organization.branch.manage' },
      { to: '/settings', label: 'Settings', permission: 'organization.branch.manage' },
    ],
  },
  {
    id: 'relationships',
    label: 'Relationships',
    items: [
      { to: '/customers', label: 'Customers', permission: 'customer.customer.view' },
      { to: '/crm', label: 'Customer desk', permission: 'customer.customer.manage' },
    ],
  },
  {
    id: 'organization',
    label: 'Organization',
    items: [{ to: '/branches', label: 'Branches', permission: 'organization.branch.view' }],
  },
];

export function canSeeNavItem(user: SessionUser | null, item: DeskNavItem): boolean {
  if (!item.permission) return true;
  if (can(user, item.permission)) return true;
  return item.to === '/invoices' && can(user, 'sales.invoice.view');
}

export function visibleNavItems(user: SessionUser | null, group: DeskNavGroup): DeskNavItem[] {
  return group.items.filter((item) => !item.hidden && canSeeNavItem(user, item));
}

export function navItemForPath(permissionPath: string): DeskNavItem | undefined {
  return allNavItems().find((item) => item.to === permissionPath);
}

export function tabsFor(user: SessionUser | null, set: TabSet): Array<{ to: string; label: string; end?: boolean }> {
  return deskNavGroups
    .flatMap((group) => group.items)
    .filter((item) => !item.hidden && item.tab?.set === set && canSeeNavItem(user, item))
    .map((item) => ({ to: item.to, label: item.tab!.label, end: item.end }));
}

export function groupForPath(pathname: string): string {
  for (const group of deskNavGroups) {
    if (
      group.items.some((item) =>
        item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`),
      )
    ) {
      return group.id;
    }
  }
  return 'home';
}

export function allNavItems(): DeskNavItem[] {
  return deskNavGroups.flatMap((group) => group.items);
}
