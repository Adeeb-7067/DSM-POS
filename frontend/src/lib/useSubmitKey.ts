import { useRef } from 'react';
import { ApiError } from './api';

/**
 * Keeps one Idempotency-Key per form until the server answers. A lost response keeps the key, so pressing Save again
 * replays the first save instead of repeating it. A clear answer from the server starts a new key.
 */
export function useSubmitKey() {
  const key = useRef(crypto.randomUUID());
  return async function submit<T>(send: (headers: Record<string, string>) => Promise<T>): Promise<T> {
    try {
      const out = await send({ 'Idempotency-Key': key.current });
      key.current = crypto.randomUUID();
      return out;
    } catch (err) {
      if (err instanceof ApiError && err.code !== 'IDEMPOTENCY_IN_PROGRESS') key.current = crypto.randomUUID();
      throw err;
    }
  };
}
