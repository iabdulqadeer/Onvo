import { execSync } from 'node:child_process';

/** Fresh schema and seed data in the test database before the suite. */
export default function setup() {
  const env = { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://onvo:onvo@localhost:5432/onvo_test?schema=public' };
  execSync('npx prisma migrate deploy', { env, stdio: 'pipe' });
  execSync('npx tsx prisma/seed.ts', { env, stdio: 'pipe' });
}
