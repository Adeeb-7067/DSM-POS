// Local only. Starts a temporary replica set, seeds it, and runs the API.
// The database disappears when this process stops. Do not use these secrets anywhere else.
import { spawn } from 'node:child_process';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const env = {
  ...process.env,
  MONGODB_URI: '',
  JWT_ACCESS_SECRET: 'dev-access-secret-value',
  JWT_REFRESH_SECRET: 'dev-refresh-secret-value',
  PIN_PEPPER: 'dev-pin-pepper-value',
  CLIENT_ORIGIN: 'http://localhost:3847',
  PORT: '3848',
  NODE_ENV: 'development',
  LOG_LEVEL: 'info',
};

const repl = await MongoMemoryReplSet.create({ replSet: { count: 1, dbName: 'dsm' } });
env.MONGODB_URI = repl.getUri('dsm');

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('npx', args, { env, stdio: 'inherit', shell: true });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(args.join(' ') + ' exited ' + code))));
  });
}

await run(['tsx', 'src/seed/index.ts']);
const server = spawn('npx', ['tsx', 'src/index.ts'], { env, stdio: 'inherit', shell: true });

async function stop() {
  server.kill();
  await repl.stop();
  process.exit(0);
}

process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
