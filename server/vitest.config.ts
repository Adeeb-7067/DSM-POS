import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    globalSetup: ['./tests/globalSetup.ts'],
    fileParallelism: false,
    sequence: { concurrent: false },
    hookTimeout: 300_000,
    testTimeout: 120_000,
    poolOptions: {
      forks: { singleFork: true },
    },
    env: {
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: 'test-access-secret-value',
      JWT_REFRESH_SECRET: 'test-refresh-secret-value',
      PIN_PEPPER: 'test-pin-pepper-value',
      CLIENT_ORIGIN: 'http://localhost:3847',
      LOG_LEVEL: 'silent',
    },
  },
});
