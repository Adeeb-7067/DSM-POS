import type { Request } from 'express';

declare global {
  namespace Express {
    interface Request {
      actor?: import('../core/types').Actor;
    }
  }
}

export type { Request };
