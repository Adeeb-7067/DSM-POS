import { logger } from '../core/logger';
import { processOutbox, type OutboxHandler } from '../core/outbox';

const handlers: Record<string, OutboxHandler> = {};

export function registerOutboxHandler(type: string, handler: OutboxHandler): void {
  handlers[type] = handler;
}

export function startOutboxWorker(): () => void {
  const timer = setInterval(() => {
    if (Object.keys(handlers).length === 0) return;
    processOutbox(handlers).catch((err: unknown) => {
      logger.error({ err }, 'outbox worker failed');
    });
  }, 2000);
  timer.unref();
  return () => clearInterval(timer);
}
