import type { ClientSession } from 'mongoose';
import { Session } from './model';

/** Ends refresh sessions. `keepSessionId` is the one the person is using right now; null ends all of them. */
export async function revokeOtherSessions(
  userId: string,
  keepSessionId: string | null,
  dbSession: ClientSession,
): Promise<void> {
  await Session.updateMany(
    {
      userId,
      revokedAt: null,
      ...(keepSessionId ? { _id: { $ne: keepSessionId } } : {}),
    },
    { $set: { revokedAt: new Date(), revokedReason: 'revoked' } },
    { session: dbSession },
  );
}
