import '../loadEnv';
import '../app';
import { assertConfig } from '../config';
import { connectDb, disconnectDb, initModels } from '../core/db';
import { logger } from '../core/logger';
import { seedCli } from './run';

assertConfig();

connectDb()
  .then(() => initModels())
  .then(() => seedCli())
  .then(() => disconnectDb())
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    logger.error({ err }, 'seed failed');
    process.exit(1);
  });
