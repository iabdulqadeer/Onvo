import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://onvo:onvo@localhost:5432/onvo_test?schema=public',
      JWT_SECRET: 'test-secret-test-secret-test-secret-0000',
      SIM_PAYMENT_DELAY_MS: '60',
      SIM_CHAIN_DELAY_MS: '60',
      SIM_KYC_DELAY_MS: '60',
      DISABLE_JOBS: 'true',
      EXPOSE_DEV_CODES: 'true',
      AUTH_RATE_LIMIT: '1000',
    },
  },
});
