import { AppError, duplicateField } from '../../core/errors';
import { writeAudit } from '../../core/audit';
import { assertBranch } from '../../core/scope';
import { withTxn } from '../../core/txn';
import type { Actor } from '../../core/types';
import { loadBranch, loadLocation } from '../organization/service';
import { Register, type RegisterDoc } from './model';

interface RequestMeta {
  ip: string | null;
}

export interface ActiveRegister {
  id: string;
  companyId: string;
  branchId: string;
  locationId: string;
  name: string;
  deviceId: string;
}

function view(doc: RegisterDoc): ActiveRegister {
  return {
    id: String(doc._id),
    companyId: String(doc.companyId),
    branchId: String(doc.branchId),
    locationId: String(doc.locationId),
    name: doc.name,
    deviceId: doc.deviceId,
  };
}

export async function createRegister(
  actor: Actor,
  input: { branchId: string; locationId: string; name: string; deviceId: string },
  meta: RequestMeta,
): Promise<ActiveRegister> {
  assertBranch(actor, input.branchId);
  const branch = await loadBranch(actor.companyId, input.branchId);
  if (branch.status !== 'active') {
    throw new AppError('CONFLICT', 'This branch is not open. Choose an active branch.', 409);
  }
  const location = await loadLocation(actor.companyId, input.locationId);
  if (String(location.branchId) !== input.branchId) {
    throw new AppError('VALIDATION', 'That stock location is not in this branch.', 400);
  }
  if (!location.sellable || location.status !== 'active') {
    throw new AppError('VALIDATION', 'A register must sit on a sellable location, such as Store Floor.', 400);
  }
  try {
    const doc = await withTxn(async (session) => {
      const [created] = await Register.create(
        [
          {
            companyId: actor.companyId,
            branchId: input.branchId,
            locationId: input.locationId,
            name: input.name,
            deviceId: input.deviceId,
            status: 'active',
            createdBy: actor.id,
          },
        ],
        { session },
      );
      if (!created) throw new AppError('INTERNAL', 'Could not create the register.', 500);
      await writeAudit(
        {
          companyId: actor.companyId,
          userId: actor.id,
          actorName: actor.name,
          role: actor.roleNames.join(', '),
          branchId: input.branchId,
          ip: meta.ip,
          action: 'create',
          entity: 'register',
          entityId: String(created._id),
          after: { name: created.name, deviceId: created.deviceId },
        },
        session,
      );
      return created;
    });
    return view(doc);
  } catch (err) {
    if (duplicateField(err) === 'deviceId') {
      throw new AppError('DUPLICATE', 'This device is already registered. Use a different device id.', 409);
    }
    throw err;
  }
}

/** Used by PIN login before we know who is signing in. Does not apply a user scope. */
export async function loadActiveRegister(input: { deviceId?: string; registerId?: string }): Promise<ActiveRegister> {
  const register = input.registerId
    ? await Register.findOne({ _id: input.registerId })
    : await Register.findOne({ deviceId: input.deviceId });
  if (!register || register.status !== 'active') {
    throw new AppError('NOT_FOUND', 'This register is not set up. Ask a manager to register the counter.', 404);
  }
  const branch = await loadBranch(String(register.companyId), String(register.branchId));
  if (branch.status !== 'active') {
    throw new AppError('CONFLICT', 'This register’s branch is not open. Ask a manager.', 409);
  }
  const location = await loadLocation(String(register.companyId), String(register.locationId));
  if (!location.sellable || location.status !== 'active') {
    throw new AppError('CONFLICT', 'This register is not on a sellable location. Ask a manager.', 409);
  }
  return view(register);
}
