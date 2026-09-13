// Canonical deployment entry point. --ignore-scripts cannot skip this guard.
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { checkMigrationSafety } = require('./check-migration-safety.cjs');
async function main() {
  if (process.env.NODE_ENV !== 'production') require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
  let prisma;
  try {
    let url;
    try { url = new URL(process.env.DATABASE_URL); } catch { throw new Error('DATABASE_URL must be a valid MySQL connection URL.'); }
    if (url.protocol !== 'mysql:' || !url.hostname || !/^\/[A-Za-z0-9_-]+$/.test(url.pathname)) throw new Error('DATABASE_URL must select a MySQL database.');
    prisma = new (require('@prisma/client').PrismaClient)({ log: [] });
    console.log(`Migration preflight passed: ${await checkMigrationSafety(prisma)}.`);
    await prisma.$disconnect(); prisma = null;
  } catch (error) {
    console.error(`Migration deployment blocked: ${error.message.startsWith('DATABASE_URL') || error.constructor.name === 'MigrationSafetyError' ? error.message : 'Could not initialize database inspection.'} See backend/docs/release-safeguards.md. No migration was executed.`);
    process.exitCode = 1;
    return;
  } finally { if (prisma) await prisma.$disconnect(); }
  const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema=' + path.resolve(__dirname, '../../prisma/schema.prisma')], {
    cwd: path.resolve(__dirname, '..'), env: process.env, stdio: 'inherit',
  });
  process.exitCode = result.status ?? 1;
}
main().catch(() => { console.error('Migration deployment failed during cleanup. Investigate before retrying.'); process.exitCode = 1; });
