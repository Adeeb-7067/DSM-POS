import { writeFileSync } from 'fs';
import path from 'path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let replSet: MongoMemoryReplSet;

export async function setup(): Promise<void> {
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, dbName: 'dsm-test' },
  });
  writeFileSync(path.resolve(process.cwd(), 'tests/.mongo-uri'), replSet.getUri(), 'utf8');
}

export async function teardown(): Promise<void> {
  await replSet.stop();
}
