import { readFileSync } from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { beforeAll, beforeEach } from 'vitest';
import { initModels } from '../src/core/db';
import { resetLoginRateLimits } from '../src/middleware/rateLimit';

beforeAll(async () => {
  if (mongoose.connection.readyState === 1) return;
  const uri = readFileSync(path.resolve(process.cwd(), 'tests/.mongo-uri'), 'utf8').trim();
  if (new URL(uri).pathname !== '/dsm_pos_test') throw new Error('Refusing to connect: tests may only use dsm_pos_test.');
  process.env.MONGODB_URI = uri;
  await mongoose.connect(uri);
});

beforeEach(async () => {
  resetLoginRateLimits();
  await import('../src/app');
  await initModels();
  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
});
