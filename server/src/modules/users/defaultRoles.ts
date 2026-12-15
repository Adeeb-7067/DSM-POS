import { ALL_PERMISSIONS, P, type Permission } from '../../core/permissions';
import type { RoleLimits } from '../../core/types';

export const ROLE = {
  owner: 'Owner',
  companyAdmin: 'Company Admin',
  branchManager: 'Branch Manager',
  warehouseManager: 'Warehouse Manager',
  inventoryManager: 'Inventory Manager',
  purchaseManager: 'Purchase Manager',
  salesManager: 'Sales Manager',
  salesExecutive: 'Sales Executive',
  cashier: 'Cashier',
  accountant: 'Accountant',
  hrManager: 'HR Manager',
  employee: 'Employee',
} as const;

export interface RoleSeed extends RoleLimits {
  name: string;
  permissions: Permission[];
}

const all = [...ALL_PERMISSIONS];

export const DEFAULT_ROLES: RoleSeed[] = [
  { name: ROLE.owner, permissions: all, maxDiscountPercent: null, maxRefundPaise: null, canSellBelowCost: true, maxAdjustmentValuePaise: null },
  { name: ROLE.companyAdmin, permissions: all, maxDiscountPercent: null, maxRefundPaise: null, canSellBelowCost: true, maxAdjustmentValuePaise: null },
  {
    name: ROLE.branchManager,
    permissions: [
      P.branchView, P.locationView, P.productView, P.costView, P.stockView, P.customerView, P.customerManage,
      P.invoiceView, P.invoiceCreate, P.invoiceCancel, P.posBill, P.posReturn, P.shiftManage, P.discountOverride,
      P.belowCost, P.transferView, P.transferCreate, P.approve, P.labelPrint, P.userView, P.reportView,
      P.adjustmentCreate, P.priceView, P.poView, P.grnCreate, P.journalView, P.auditView,
    ],
    maxDiscountPercent: 20,
    maxRefundPaise: 2_000_000,
    canSellBelowCost: true,
    maxAdjustmentValuePaise: 1_000_000,
  },
  {
    name: ROLE.warehouseManager,
    permissions: [
      P.branchView, P.locationView, P.locationManage, P.productView, P.stockView, P.grnCreate, P.poView,
      P.transferView, P.transferCreate, P.labelPrint, P.adjustmentCreate, P.countManage, P.poView, P.poCreate,
    ],
    maxDiscountPercent: 0,
    maxRefundPaise: 0,
    canSellBelowCost: false,
    maxAdjustmentValuePaise: 200_000,
  },
  {
    name: ROLE.inventoryManager,
    permissions: [
      P.branchView, P.locationView, P.productView, P.costView, P.stockView, P.adjustmentCreate,
      P.adjustmentApprove, P.countManage, P.labelPrint, P.transferView, P.reportView,
    ],
    maxDiscountPercent: 0,
    maxRefundPaise: 0,
    canSellBelowCost: false,
    maxAdjustmentValuePaise: 1_000_000,
  },
  {
    name: ROLE.purchaseManager,
    permissions: [
      P.branchView, P.locationView, P.productView, P.costView, P.poView, P.poCreate, P.poApprove,
      P.grnCreate, P.stockView, P.reportView,
    ],
    maxDiscountPercent: 0,
    maxRefundPaise: 0,
    canSellBelowCost: false,
    maxAdjustmentValuePaise: 0,
  },
  {
    name: ROLE.salesManager,
    permissions: [
      P.branchView, P.locationView, P.productView, P.costView, P.priceView, P.priceManage, P.stockView,
      P.customerView, P.customerManage, P.invoiceView, P.invoiceCreate, P.invoiceCancel, P.discountOverride,
      P.belowCost, P.reportView, P.approve,
    ],
    maxDiscountPercent: 15,
    maxRefundPaise: 1_000_000,
    canSellBelowCost: true,
    maxAdjustmentValuePaise: 0,
  },
  {
    name: ROLE.salesExecutive,
    permissions: [
      P.branchView, P.locationView, P.productView, P.stockView, P.priceView, P.customerView, P.customerManage,
      P.invoiceView, P.invoiceCreate,
    ],
    maxDiscountPercent: 5,
    maxRefundPaise: 0,
    canSellBelowCost: false,
    maxAdjustmentValuePaise: 0,
  },
  {
    name: ROLE.cashier,
    permissions: [P.branchView, P.locationView, P.productView, P.customerView, P.posBill, P.posReturn],
    maxDiscountPercent: 5,
    maxRefundPaise: 50_000,
    canSellBelowCost: false,
    maxAdjustmentValuePaise: 0,
  },
  {
    name: ROLE.accountant,
    permissions: [
      P.branchView, P.locationView, P.productView, P.costView, P.invoiceView, P.poView, P.journalView,
      P.journalManage, P.periodManage, P.reportView, P.reportExport, P.auditView, P.customerView,
    ],
    maxDiscountPercent: 0,
    maxRefundPaise: 0,
    canSellBelowCost: false,
    maxAdjustmentValuePaise: 0,
  },
  {
    name: ROLE.hrManager,
    permissions: [P.branchView, P.locationView, P.userView, P.userManage, P.roleView],
    maxDiscountPercent: 0,
    maxRefundPaise: 0,
    canSellBelowCost: false,
    maxAdjustmentValuePaise: 0,
  },
  {
    name: ROLE.employee,
    permissions: [P.branchView, P.locationView],
    maxDiscountPercent: 0,
    maxRefundPaise: 0,
    canSellBelowCost: false,
    maxAdjustmentValuePaise: 0,
  },
];
