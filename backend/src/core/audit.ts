import mongoose, { type ClientSession, type HydratedDocument } from 'mongoose';
import { insertOnly } from './insertOnly';

const SECRET_KEYS = new Set(['password', 'pin', 'passwordHash', 'pinHash', 'pinDigest', 'token', 'accessToken']);

function stripSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEYS.has(key)) continue;
      out[key] = stripSecrets(inner);
    }
    return out;
  }
  return value;
}

const auditSchema = new mongoose.Schema(
  {
    companyId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, default: null },
    actorName: { type: String, default: null },
    role: { type: String, default: null },
    branchId: { type: mongoose.Schema.Types.ObjectId, default: null },
    ip: { type: String, default: null },
    action: { type: String, required: true },
    entity: { type: String, required: true },
    entityId: { type: String, default: null },
    before: { type: mongoose.Schema.Types.Mixed, default: null },
    after: { type: mongoose.Schema.Types.Mixed, default: null },
    reason: { type: String, default: null },
    version: { type: Number, default: 1 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditSchema.index({ entity: 1, entityId: 1, createdAt: -1 });
auditSchema.index({ userId: 1, createdAt: -1 });
insertOnly(auditSchema, 'Audit log');

export interface AuditDoc {
  companyId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId | null;
  actorName: string | null;
  role: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  reason: string | null;
  createdAt: Date;
}

export const AuditLog: mongoose.Model<AuditDoc> =
  mongoose.models.AuditLog ?? mongoose.model<AuditDoc>('AuditLog', auditSchema);

export interface AuditInput {
  companyId: string;
  userId?: string | null;
  actorName?: string | null;
  role?: string | null;
  branchId?: string | null;
  ip?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

export async function writeAudit(input: AuditInput, session?: ClientSession | null): Promise<void> {
  await AuditLog.create(
    [
      {
        companyId: input.companyId,
        userId: input.userId ?? null,
        actorName: input.actorName ?? null,
        role: input.role ?? null,
        branchId: input.branchId ?? null,
        ip: input.ip ?? null,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ?? null,
        before: input.before === undefined ? null : stripSecrets(input.before),
        after: input.after === undefined ? null : stripSecrets(input.after),
        reason: input.reason ?? null,
      },
    ],
    session ? { session } : undefined,
  );
}

export async function lastEditorName(entity: string, entityId: string): Promise<string | null> {
  const row: HydratedDocument<AuditDoc> | null = await AuditLog.findOne({ entity, entityId }).sort({ createdAt: -1 });
  return row?.actorName ?? null;
}
