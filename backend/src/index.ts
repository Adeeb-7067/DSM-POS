import './loadEnv';
import { app } from './app';
import { assertConfig, config } from './config';
import { connectDb, disconnectDb, initModels } from './core/db';
import { logger } from './core/logger';
import { startOutboxWorker } from './jobs/outboxWorker';
import { startStockCheck } from './jobs/stockCheck';

assertConfig();
const stopWorker = startOutboxWorker();
const stopStockCheck = startStockCheck();

connectDb()
  .then(() => initModels())
  .then(() => {
    const server = app.listen(config.port, () => {
      logger.info({ port: config.port }, 'DSM Enterprise API listening');
    });
    const shutdown = () => {
      stopWorker();
      stopStockCheck();
      server.close(() => {
        disconnectDb()
          .then(() => process.exit(0))
          .catch(() => process.exit(1));
      });
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  })
  .catch((err: unknown) => {
    logger.error({ err }, 'failed to start');
    process.exit(1);
  });
