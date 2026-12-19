import { rmSync, writeFileSync } from 'fs';
import path from 'path';
import dotenv from 'dotenv';

const TEST_DB_PATH = '/dsm_pos_test';
const uriFile = path.resolve(process.cwd(), 'tests/.mongo-uri');

export async function setup(): Promise<void> {
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Missing MONGODB_URI in backend/.env; tests need it to reach dsm_pos_test.');

  const url = new URL(uri);
  url.pathname = TEST_DB_PATH;
  if (url.pathname !== TEST_DB_PATH) {
    throw new Error(`Refusing to run tests: database path resolved to "${url.pathname}", expected "${TEST_DB_PATH}".`);
  }
  writeFileSync(uriFile, url.toString(), 'utf8');
}

export async function teardown(): Promise<void> {
  rmSync(uriFile, { force: true });
}
