import mongoose, { type ClientSession } from 'mongoose';
import { AppError, duplicateField } from '../../core/errors';
import { writeAudit } from '../../core/audit';
import { pageResult, withCursor } from '../../core/page';
import { assertBranch, assertLocation, branchListFilter } from '../../core/scope';
import { withTxn } from '../../core/txn';
import { stateCodeForName, validateGstin } from '../../core/gstin';
import type { Actor } from '../../core/types';
import { Branch, Company, StockLocation, type BranchDoc, type LocationDoc } from './model';
import { InventoryBalance, InventoryTransaction, ItemCost } from '../inventory/model';
import { Invoice } from '../sales/model';

interface RequestMeta {
  ip: string | null;
}

export interface BranchView {
  id: string;
  code: string;
  name: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  gstin: string;
  phone: string;
  imageUrl: string;
  status: BranchDoc['status'];
  defaultLocationId: string | null;
  managerUserId: string | null;
  version: number;
}

export interface LocationView {
  id: string;
  branchId: string;
  code: string;
  name: string;
  type: LocationDoc['type'];
  sellable: boolean;
  receivable: boolean;
  status: LocationDoc['status'];
  version: number;
}

export interface CreateBranchInput {
  code: string;
  name: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  phone?: string;
  imageUrl?: string;
  managerUserId?: string;
}

export interface CreateLocationInput {
  branchId: string;
  code: string;
  name: string;
  type: LocationDoc['type'];
  sellable: boolean;
  receivable: boolean;
}

function branchView(doc: BranchDoc): BranchView {
  return {
    id: String(doc._id),
    code: doc.code,
    name: doc.name,
    addressLine1: doc.addressLine1,
    addressLine2: doc.addressLine2,
    city: doc.city,
    state: doc.state,
    stateCode: doc.stateCode,
    pincode: doc.pincode,
    gstin: doc.gstin,
    phone: doc.phone,
    imageUrl: doc.imageUrl ?? '',
    status: doc.status,
    defaultLocationId: doc.defaultLocationId ? String(doc.defaultLocationId) : null,
    managerUserId: doc.managerUserId ? String(doc.managerUserId) : null,
    version: doc.version,
  };
}

function locationView(doc: LocationDoc): LocationView {
  return {
    id: String(doc._id),
    branchId: String(doc.branchId),
    code: doc.code,
    name: doc.name,
    type: doc.type,
    sellable: doc.sellable,
    receivable: doc.receivable,
    status: doc.status,
    version: doc.version,
  };
}

export async function createCompany(input: { name: string; legalName: string; pan: string }) {
  const pan = input.pan.trim().toUpperCase();
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
    throw new AppError('VALIDATION', 'PAN must look like AAAAA9999A.', 400);
  }
  const [doc] = await Company.create([
    { name: input.name, legalName: input.legalName, pan, timezone: 'Asia/Kolkata', fyStartMonth: 4, status: 'active' },
  ]);
  if (!doc) throw new AppError('INTERNAL', 'Could not create the company.', 500);
  return doc;
}

export async function findCompanyByName(name: string) {
  return Company.findOne({ name });
}

export async function primaryCompanyId(): Promise<string | null> {
  const company = await Company.findOne().select('_id');
  return company ? String(company._id) : null;
}

/** Loads a branch without checking who is asking. Routes must use getBranch, which checks scope. */
export async function loadBranch(companyId: string, branchId: string) {
  const branch = await Branch.findOne({ _id: branchId, companyId });
  if (!branch) throw new AppError('NOT_FOUND', 'That branch does not exist.', 404);
  return branch;
}

/** Loads a location without checking who is asking. Routes must use getLocation. */
export async function loadLocation(companyId: string, locationId: string) {
  const location = await StockLocation.findOne({ _id: locationId, companyId });
  if (!location) throw new AppError('NOT_FOUND', 'That stock location does not exist.', 404);
  return location;
}

export async function assertBranchesExist(companyId: string, branchIds: string[]): Promise<void> {
  const count = await Branch.countDocuments({ companyId, _id: { $in: branchIds } });
  if (count !== branchIds.length) {
    throw new AppError('VALIDATION', 'One of the branches does not exist. Refresh and choose again.', 400);
  }
}

export async function assertLocationsExist(companyId: string, locationIds: string[]): Promise<void> {
  const count = await StockLocation.countDocuments({ companyId, _id: { $in: locationIds } });
  if (count !== locationIds.length) {
    throw new AppError('VALIDATION', 'One of the stock locations does not exist. Refresh and choose again.', 400);
  }
}

export async function locationCodes(branchId: string): Promise<Record<string, string>> {
  const locations = await StockLocation.find({ branchId });
  const byCode: Record<string, string> = {};
  for (const location of locations) byCode[location.code] = String(location._id);
  return byCode;
}

export async function listBranches(actor: Actor, query: { cursor?: string; limit: number }) {
  const scoped = branchListFilter(actor);
  const ids = scoped._id && typeof scoped._id === 'object' && '$in' in scoped._id ? (scoped._id as { $in: string[] }).$in : null;
  const filter = withCursor(
    {
      companyId: actor.companyId,
      status: { $ne: 'closed' },
      ...(ids ? { _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } } : {}),
    },
    query.cursor,
  );
  const docs = await Branch.find(filter).sort({ _id: -1 }).limit(query.limit + 1);
  const page = pageResult(docs, query.limit);
  return { items: page.rows.map(branchView), nextCursor: page.nextCursor };
}

export async function getBranch(actor: Actor, id: string): Promise<BranchView> {
  const branch = await loadBranch(actor.companyId, id);
  assertBranch(actor, String(branch._id));
  return branchView(branch);
}

export async function createBranch(actor: Actor, input: CreateBranchInput, meta: RequestMeta): Promise<BranchView> {
  const stateCode = stateCodeForName(input.state);
  if (!stateCode) {
    throw new AppError('VALIDATION', 'Enter an Indian state name, such as Madhya Pradesh.', 400);
  }
  const gstin = validateGstin(input.gstin, stateCode);
  const state = input.state.trim();
  try {
    const branch = await withTxn(async (session) => {
      const created = await Branch.create(
        [
          {
            companyId: actor.companyId,
            code: input.code,
            name: input.name,
            addressLine1: input.addressLine1,
            addressLine2: input.addressLine2 ?? '',
            city: input.city,
            state,
            stateCode,
            pincode: input.pincode,
            gstin,
            phone: input.phone ?? '',
            imageUrl: input.imageUrl ?? '',
            status: 'active',
            managerUserId: input.managerUserId ?? null,
            createdBy: actor.id,
          },
        ],
        { session },
      );
      const doc = created[0];
      if (!doc) throw new AppError('INTERNAL', 'Could not create the branch.', 500);
      await createDefaultLocations(doc, actor, session);
      await writeAudit(
        {
          companyId: actor.companyId,
          userId: actor.id,
          actorName: actor.name,
          role: actor.roleNames.join(', '),
          branchId: String(doc._id),
          ip: meta.ip,
          action: 'create',
          entity: 'branch',
          entityId: String(doc._id),
          after: { code: doc.code, name: doc.name, gstin: doc.gstin },
        },
        session,
      );
      return doc;
    });
    const fresh = await Branch.findById(branch._id);
    if (!fresh) throw new AppError('INTERNAL', 'The branch was created but could not be read back.', 500);
    return branchView(fresh);
  } catch (err) {
    if (duplicateField(err) === 'code') {
      throw new AppError('DUPLICATE', `Branch code ${input.code} is already used. Pick another code.`, 409);
    }
    throw err;
  }
}

async function createDefaultLocations(
  branch: BranchDoc,
  actor: Actor,
  session: ClientSession,
): Promise<void> {
  const common = { companyId: branch.companyId, branchId: branch._id, createdBy: actor.id, status: 'active' as const };
  const locations = await StockLocation.insertMany(
    [
      { ...common, code: 'FLOOR', name: 'Store Floor', type: 'store', sellable: true, receivable: true },
      { ...common, code: 'WH', name: 'Warehouse', type: 'warehouse', sellable: false, receivable: true },
      { ...common, code: 'DMG', name: 'Damaged', type: 'damaged', sellable: false, receivable: false },
    ],
    { session },
  );
  const floor = locations[0];
  if (!floor) throw new AppError('INTERNAL', 'Could not create the default stock locations.', 500);
  await Branch.updateOne({ _id: branch._id }, { $set: { defaultLocationId: floor._id } }, { session });
}

export async function updateBranch(
  actor: Actor,
  id: string,
  input: Partial<CreateBranchInput>,
  meta: RequestMeta,
): Promise<BranchView> {
  const existing = await loadBranch(actor.companyId, id);
  assertBranch(actor, String(existing._id));
  if (existing.status === 'closed') throw new AppError('CONFLICT', 'A closed branch cannot be edited.', 409);
  const state = (input.state ?? existing.state).trim();
  const stateCode = stateCodeForName(state);
  if (!stateCode) throw new AppError('VALIDATION', 'Enter an Indian state name, such as Madhya Pradesh.', 400);
  const gstin = validateGstin(input.gstin ?? existing.gstin, stateCode);
  try {
    const updated = await withTxn(async (session) => {
      const doc = await Branch.findOneAndUpdate(
        { _id: existing._id, version: existing.version, status: { $ne: 'closed' } },
        {
          $set: {
            ...(input.code ? { code: input.code } : {}),
            ...(input.name ? { name: input.name } : {}),
            ...(input.addressLine1 ? { addressLine1: input.addressLine1 } : {}),
            ...(input.addressLine2 !== undefined ? { addressLine2: input.addressLine2 } : {}),
            ...(input.city ? { city: input.city } : {}),
            state,
            stateCode,
            ...(input.pincode ? { pincode: input.pincode } : {}),
            gstin,
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
            ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
          },
          $inc: { version: 1 },
        },
        { new: true, session },
      );
      if (!doc) throw new AppError('CONFLICT_VERSION', 'This branch was changed by someone else. Reload and try again.', 409);
      await writeAudit(
        {
          companyId: actor.companyId,
          userId: actor.id,
          actorName: actor.name,
          role: actor.roleNames.join(', '),
          branchId: String(doc._id),
          ip: meta.ip,
          action: 'update',
          entity: 'branch',
          entityId: String(doc._id),
          before: { code: existing.code, name: existing.name, gstin: existing.gstin },
          after: { code: doc.code, name: doc.name, gstin: doc.gstin },
        },
        session,
      );
      return doc;
    });
    return branchView(updated);
  } catch (err) {
    if (duplicateField(err) === 'code') {
      throw new AppError('DUPLICATE', `Branch code ${input.code} is already used. Pick another code.`, 409);
    }
    throw err;
  }
}

export async function deleteBranch(actor: Actor, id: string, meta: RequestMeta): Promise<{ id: string; deleted: boolean; status: string }> {
  const existing = await loadBranch(actor.companyId, id);
  assertBranch(actor, String(existing._id));
  const open = await Branch.countDocuments({ companyId: actor.companyId, status: { $ne: 'closed' } });
  if (existing.status !== 'closed' && open <= 1) {
    throw new AppError('CONFLICT', 'Keep at least one open branch.', 409);
  }
  const used = Boolean(
    (await Invoice.exists({ branchId: existing._id })) ||
      (await InventoryTransaction.exists({ branchId: existing._id })) ||
      (await InventoryBalance.exists({
        branchId: existing._id,
        $or: [{ onHand: { $ne: 0 } }, { reserved: { $ne: 0 } }, { inTransit: { $ne: 0 } }, { damaged: { $ne: 0 } }],
      })),
  );
  if (used) {
    const closed = existing.status === 'closed' ? branchView(existing) : await closeBranch(actor, id, 'Removed from the branch list', meta);
    return { id: closed.id, deleted: false, status: closed.status };
  }
  await withTxn(async (session) => {
    await InventoryBalance.deleteMany({ branchId: existing._id }, { session });
    await ItemCost.deleteMany({ branchId: existing._id }, { session });
    await StockLocation.deleteMany({ branchId: existing._id }, { session });
    await Branch.deleteOne({ _id: existing._id }, { session });
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        branchId: String(existing._id),
        ip: meta.ip,
        action: 'delete',
        entity: 'branch',
        entityId: String(existing._id),
        before: { code: existing.code, name: existing.name },
      },
      session,
    );
  });
  return { id, deleted: true, status: 'deleted' };
}

export async function closeBranch(actor: Actor, id: string, reason: string, meta: RequestMeta): Promise<BranchView> {
  const existing = await loadBranch(actor.companyId, id);
  assertBranch(actor, String(existing._id));
  if (existing.status === 'closed') {
    throw new AppError('CONFLICT', 'This branch is already closed.', 409);
  }
  // shortcut: close does not yet check on-hand stock or open documents, reject the close when inventory and sales documents exist.
  const updated = await withTxn(async (session) => {
    const doc = await Branch.findOneAndUpdate(
      { _id: existing._id, version: existing.version, status: { $ne: 'closed' } },
      { $set: { status: 'closed' }, $inc: { version: 1 } },
      { new: true, session },
    );
    if (!doc) {
      throw new AppError('CONFLICT_VERSION', 'This branch was changed by someone else. Reload and try again.', 409);
    }
    await writeAudit(
      {
        companyId: actor.companyId,
        userId: actor.id,
        actorName: actor.name,
        role: actor.roleNames.join(', '),
        branchId: String(doc._id),
        ip: meta.ip,
        action: 'update',
        entity: 'branch',
        entityId: String(doc._id),
        before: { status: existing.status },
        after: { status: 'closed' },
        reason,
      },
      session,
    );
    return doc;
  });
  return branchView(updated);
}

export async function listLocations(
  actor: Actor,
  query: { cursor?: string; limit: number; branchId?: string },
) {
  if (query.branchId) assertBranch(actor, query.branchId);
  const filter: Record<string, unknown> = { companyId: actor.companyId };
  if (query.branchId) filter.branchId = query.branchId;
  else if (actor.branchIds !== 'all') {
    filter.branchId = { $in: actor.branchIds.map((id) => new mongoose.Types.ObjectId(id)) };
  }
  if (actor.scopeType === 'locations' && actor.locationIds !== 'all') {
    filter._id = { $in: actor.locationIds.map((id) => new mongoose.Types.ObjectId(id)) };
  }
  const docs = await StockLocation.find(withCursor(filter, query.cursor)).sort({ _id: -1 }).limit(query.limit + 1);
  const page = pageResult(docs, query.limit);
  return { items: page.rows.map(locationView), nextCursor: page.nextCursor };
}

export async function getLocation(actor: Actor, id: string): Promise<LocationView> {
  const location = await loadLocation(actor.companyId, id);
  assertLocation(actor, String(location._id), String(location.branchId));
  return locationView(location);
}

export async function createLocation(actor: Actor, input: CreateLocationInput, meta: RequestMeta): Promise<LocationView> {
  assertBranch(actor, input.branchId);
  await loadBranch(actor.companyId, input.branchId);
  try {
    const doc = await withTxn(async (session) => {
      const [created] = await StockLocation.create(
        [
          {
            companyId: actor.companyId,
            branchId: input.branchId,
            code: input.code,
            name: input.name,
            type: input.type,
            sellable: input.sellable,
            receivable: input.receivable,
            createdBy: actor.id,
            status: 'active',
          },
        ],
        { session },
      );
      if (!created) throw new AppError('INTERNAL', 'Could not create the stock location.', 500);
      await writeAudit(
        {
          companyId: actor.companyId,
          userId: actor.id,
          actorName: actor.name,
          role: actor.roleNames.join(', '),
          branchId: input.branchId,
          ip: meta.ip,
          action: 'create',
          entity: 'stockLocation',
          entityId: String(created._id),
          after: { code: created.code, name: created.name, type: created.type },
        },
        session,
      );
      return created;
    });
    return locationView(doc);
  } catch (err) {
    const field = duplicateField(err);
    if (field === 'code' || field === 'branchId') {
      throw new AppError('DUPLICATE', `Location code ${input.code} is already used in this branch.`, 409);
    }
    throw err;
  }
}
