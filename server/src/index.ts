import { buildApp } from './app.ts';
import { config } from './config.ts';
import { prisma } from './db.ts';
import { startJobs, stopJobs } from './services/jobs.ts';

const app = await buildApp();
await app.listen({ port: config.PORT, host: config.HOST });
startJobs();

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    stopJobs();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
