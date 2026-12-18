import { logger } from '../core/logger';
import { buildGstin } from '../core/gstin';
import { createBranch, createCompany, findCompanyByName, locationCodes } from '../modules/organization/service';
import { createRegister } from '../modules/pos/service';
import { ROLE } from '../modules/users/defaultRoles';
import { actorForUser, createInitialOwner, createUser, seedRoles } from '../modules/users/service';
import { seedCatalog } from './catalog';

const PAN = 'AADSM1234E';

export interface SeedResult {
  companyId: string;
  branches: Record<'BPL' | 'IND' | 'NGP', { id: string; code: string; locations: Record<string, string> }>;
  users: Record<'owner' | 'manager' | 'cashier' | 'store' | 'accountant', string>;
  registers: Record<'BPL' | 'IND' | 'NGP', { id: string; deviceId: string }>;
}

export async function seed(): Promise<SeedResult> {
  const existing = await findCompanyByName('DSM');
  if (existing) {
    logger.info('DSM is already seeded. Drop the database if you want to seed again.');
    throw new Error('ALREADY_SEEDED');
  }

  const company = await createCompany({ name: 'DSM', legalName: 'DSM', pan: PAN });
  const companyId = String(company._id);
  const roles = await seedRoles(companyId);
  const ownerRole = roles.get(ROLE.owner);
  const managerRole = roles.get(ROLE.branchManager);
  const cashierRole = roles.get(ROLE.cashier);
  const warehouseRole = roles.get(ROLE.warehouseManager);
  const accountantRole = roles.get(ROLE.accountant);
  if (!ownerRole || !managerRole || !cashierRole || !warehouseRole || !accountantRole) {
    throw new Error('Default roles were not created.');
  }

  const owner = await createInitialOwner({
    companyId,
    name: 'DSM Owner',
    email: 'owner@dsm.test',
    phone: '9000000001',
    password: 'Owner@123',
    roleIds: [ownerRole],
    scope: { type: 'all' },
  });
  const actor = await actorForUser(owner);
  const mpGstin = buildGstin('23', PAN);
  const mhGstin = buildGstin('27', PAN);

  const bpl = await createBranch(
    actor,
    {
      code: 'BPL',
      name: 'DSM Bhopal',
      addressLine1: '12 Hamidia Road',
      city: 'Bhopal',
      state: 'Madhya Pradesh',
      pincode: '462001',
      gstin: mpGstin,
      phone: '7554000001',
    },
    { ip: null },
  );
  const ind = await createBranch(
    actor,
    {
      code: 'IND',
      name: 'DSM Indore',
      addressLine1: '45 MG Road',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      gstin: mpGstin,
      phone: '7314000001',
    },
    { ip: null },
  );
  const ngp = await createBranch(
    actor,
    {
      code: 'NGP',
      name: 'DSM Nagpur',
      addressLine1: '8 Sitabuldi',
      city: 'Nagpur',
      state: 'Maharashtra',
      pincode: '440012',
      gstin: mhGstin,
      phone: '7124000001',
    },
    { ip: null },
  );

  const manager = await createUser(
    actor,
    {
      name: 'Bhopal Manager',
      email: 'bpl.manager@dsm.test',
      phone: '9000000002',
      password: 'Manager@123',
      pin: '5678',
      roleIds: [managerRole],
      scope: { type: 'branches', branchIds: [bpl.id] },
    },
    { ip: null },
  );
  const cashier = await createUser(
    actor,
    {
      name: 'Bhopal Cashier',
      email: 'bpl.cashier@dsm.test',
      phone: '9000000003',
      password: 'Cashier@123',
      pin: '1234',
      roleIds: [cashierRole],
      scope: { type: 'branches', branchIds: [bpl.id] },
    },
    { ip: null },
  );
  const store = await createUser(
    actor,
    {
      name: 'Bhopal Store',
      email: 'store@dsm.test',
      phone: '9000000004',
      password: 'Store@123',
      roleIds: [warehouseRole],
      scope: { type: 'branches', branchIds: [bpl.id] },
    },
    { ip: null },
  );
  const accountant = await createUser(
    actor,
    {
      name: 'DSM Accountant',
      email: 'accounts@dsm.test',
      phone: '9000000005',
      password: 'Accounts@123',
      roleIds: [accountantRole],
      scope: { type: 'all' },
    },
    { ip: null },
  );

  async function openCounter(branch: { id: string; code: string; defaultLocationId: string | null }, deviceId: string) {
    if (!branch.defaultLocationId) throw new Error(`Branch ${branch.code} has no store floor.`);
    const register = await createRegister(
      actor,
      { branchId: branch.id, locationId: branch.defaultLocationId, name: 'Counter 1', deviceId },
      { ip: null },
    );
    return { id: register.id, deviceId: register.deviceId };
  }

  const registers = {
    BPL: await openCounter(bpl, 'bpl-counter-1'),
    IND: await openCounter(ind, 'ind-counter-1'),
    NGP: await openCounter(ngp, 'ngp-counter-1'),
  };

  const branches = {
    BPL: { id: bpl.id, code: 'BPL' as const, locations: await locationCodes(bpl.id) },
    IND: { id: ind.id, code: 'IND' as const, locations: await locationCodes(ind.id) },
    NGP: { id: ngp.id, code: 'NGP' as const, locations: await locationCodes(ngp.id) },
  };

  await seedCatalog(actor, branches);

  return {
    companyId,
    branches,
    users: {
      owner: String(owner._id),
      manager: manager.id,
      cashier: cashier.id,
      store: store.id,
      accountant: accountant.id,
    },
    registers,
  };
}

export async function seedCli(): Promise<void> {
  try {
    const result = await seed();
    logger.info(
      {
        branches: Object.keys(result.branches),
        logins: [
          'owner@dsm.test / Owner@123',
          'bpl.manager@dsm.test / Manager@123',
          'bpl.cashier@dsm.test / Cashier@123 pin 1234',
          'store@dsm.test / Store@123',
          'accounts@dsm.test / Accounts@123',
        ],
      },
      'seed complete',
    );
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_SEEDED') return;
    throw err;
  }
}
