export type ScopeType = 'all' | 'branches' | 'locations';

export interface RoleLimits {
  /** null means no cap. 0 means this role cannot discount. */
  maxDiscountPercent: number | null;
  maxRefundPaise: number | null;
  canSellBelowCost: boolean;
  maxAdjustmentValuePaise: number | null;
}

export interface Actor {
  id: string;
  companyId: string;
  name: string;
  email: string;
  roleNames: string[];
  permissions: Set<string>;
  limits: RoleLimits;
  scopeType: ScopeType;
  /** Resolved branch ids. `all` is the whole company. */
  branchIds: 'all' | string[];
  /** `all` means every location inside the allowed branches, not the whole company. */
  locationIds: 'all' | string[];
  tokenVersion: number;
  sessionId: string | null;
}

export interface StoredScope {
  type: ScopeType;
  branchIds?: string[];
  locationIds?: string[];
}
