import type { SessionUser } from './api';
import { can } from './permissions';

export type TabSet = 'sell' | 'catalog' | 'purchase';

export interface DeskNavItem {
  to: string;
  label: string;
  end?: boolean;
  permission: string | null;
  /** Short label when this route also appears in module tabs. */
  tab?: { set: TabSet; label: string };
}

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
    items: [{ to: '/', label: 'Dashboard', end: true, permission: null }],
  },
  {
    id: 'sell',
    label: 'Sell',
    items: [
      { to: '/pos', label: 'POS Billing', permission: 'pos.bill.create', tab: { set: 'sell', label: 'POS' } },
      { to: '/invoices', label: 'Invoices', permission: 'pos.bill.create', tab: { set: 'sell', label: 'Invoices' } },
      { to: '/quotes', label: 'Quotes', permission: 'sales.invoice.view', tab: { set: 'sell', label: 'Quotes' } },
      { to: '/registers', label: 'Registers', permission: 'pos.bill.create', tab: { set: 'sell', label: 'Registers' } },
      { to: '/promos', label: 'Promo codes', permission: 'sales.invoice.view', tab: { set: 'sell', label: 'Promos' } },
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
      { to: '/orders', label: 'Purchase orders', permission: 'purchasing.order.view', tab: { set: 'purchase', label: 'Orders' } },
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
      { to: '/office', label: 'Office', permission: null },
      { to: '/settings', label: 'Settings', permission: null },
    ],
  },
  {
    id: 'relationships',
    label: 'Relationships',
    items: [
      { to: '/customers', label: 'Customers', permission: 'customer.customer.view' },
      { to: '/crm', label: 'Customer desk', permission: 'customer.customer.view' },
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
  return group.items.filter((item) => canSeeNavItem(user, item));
}

export function tabsFor(user: SessionUser | null, set: TabSet): Array<{ to: string; label: string; end?: boolean }> {
  return deskNavGroups
    .flatMap((group) => group.items)
    .filter((item) => item.tab?.set === set && canSeeNavItem(user, item))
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
