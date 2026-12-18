import assert from 'node:assert/strict';
import { allNavItems, appRoutes, canSeeNavItem, groupForPath, navItemForPath, tabsFor, type DeskNavItem } from './deskNav';
import type { SessionUser } from './api';

function user(permissions: string[], role = 'Cashier'): SessionUser {
  return {
    id: '1',
    name: 'Test',
    email: 't@dsm.test',
    phone: null,
    roles: [{ id: 'r', name: role }],
    permissions,
    scope: { type: 'branches', branchIds: ['b1'], locationIds: [] },
    limits: { maxDiscountPercent: 5 },
    status: 'active',
  };
}

const invoice: DeskNavItem = {
  to: '/invoices',
  label: 'Invoices',
  permission: 'pos.bill.create',
  tab: { set: 'sell', label: 'Invoices' },
};

assert.equal(canSeeNavItem(user(['pos.bill.create']), invoice), true);
assert.equal(canSeeNavItem(user(['sales.invoice.view']), invoice), true);
assert.equal(canSeeNavItem(user(['inventory.balance.view']), invoice), false);

const cashierTabs = tabsFor(user(['pos.bill.create']), 'sell').map((tab) => tab.to);
assert.deepEqual(cashierTabs, ['/pos', '/invoices', '/registers']);

const ownerTabs = tabsFor(user([], 'Owner'), 'sell').map((tab) => tab.to);
assert.ok(ownerTabs.includes('/quotes'));
assert.ok(ownerTabs.includes('/promos'));

for (const route of appRoutes) {
  assert.ok(navItemForPath(route.permissionPath), `no permission entry for ${route.path || '/'}`);
}
for (const item of allNavItems()) {
  assert.ok(
    appRoutes.some((route) => route.permissionPath === item.to),
    `nav item ${item.to} has no route`,
  );
}
assert.equal(canSeeNavItem(user(['pos.bill.create']), navItemForPath('/orders')!), false);
assert.equal(canSeeNavItem(user([], 'Owner'), navItemForPath('/orders')!), true);

assert.equal(groupForPath('/invoices/abc'), 'sell');
assert.equal(groupForPath('/stock'), 'catalog');
assert.equal(groupForPath('/warehouse'), 'catalog');
assert.equal(groupForPath('/'), 'home');

console.log('deskNav.selftest: ok');
