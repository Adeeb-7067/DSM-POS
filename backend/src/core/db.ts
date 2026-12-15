import mongoose from 'mongoose';
import { config } from '../config';
import { logger } from './logger';

export async function connectDb(uri = config.mongoUri): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) return mongoose;
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  logger.info({ host: mongoose.connection.host, name: mongoose.connection.name }, 'mongodb connected');
  return mongoose;
}

/** Create collections and indexes before the first transaction. Transactions cannot create a collection. */
export async function initModels(): Promise<void> {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}
