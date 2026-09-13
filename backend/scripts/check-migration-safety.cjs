const path = require("node:path");

const migrationName = "20260424164727_chg_pswd_field_name";
class MigrationSafetyError extends Error {}

async function checkMigrationSafety(prisma) {
  try {
    const [database] = await prisma.$queryRaw`SELECT DATABASE() AS database_name`;
    if (!database?.database_name) {
      throw new MigrationSafetyError("No database is selected. Verify the migration connection's target database.");
    }
    // Only schema metadata and migration bookkeeping are read, never application rows.
    const tables = await prisma.$queryRaw`
      SELECT TABLE_NAME AS table_name FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
    `;
    const hasLedger = tables.some((table) => table.table_name === "_prisma_migrations");
    if (hasLedger) {
      const records = await prisma.$queryRaw`
        SELECT finished_at, rolled_back_at FROM _prisma_migrations
        WHERE migration_name = ${migrationName}
      `;
      const active = records.filter((record) => !record.rolled_back_at);
      if (active.length === 1 && active[0].finished_at) {
        const unresolved = await prisma.$queryRaw`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL`;
        if (unresolved.length) throw new MigrationSafetyError('Unfinished migration history requires investigation of the actual DDL outcome before deploying.');
        const columns = await prisma.$queryRaw`
          SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type
          FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('User', 'Payment')
        `;
        const has = (table, column, type) => columns.some(c => c.table_name === table && c.column_name === column && c.data_type === type);
        const [relationship] = await prisma.$queryRaw`
          SELECT COUNT(*) AS relation_count FROM information_schema.KEY_COLUMN_USAGE
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Payment' AND COLUMN_NAME = 'userId'
            AND REFERENCED_TABLE_NAME = 'User' AND REFERENCED_COLUMN_NAME = 'id'
        `;
        if (!has('User','id','int') || !has('User','passwordHash','varchar') || !has('Payment','userId','int') ||
            columns.some(c => c.table_name === 'User' && c.column_name === 'hashedPassword') || String(relationship?.relation_count) !== '1') {
          throw new MigrationSafetyError('Historical migration ledger and User/Payment schema disagree. Verify the actual DDL outcome and backup integrity before deploying.');
        }
        // Prisma deploy skips successfully applied migrations. Leave checksum and
        // history compatibility to Prisma; do not introduce a second checksum policy.
        return "historical migration already applied";
      }
      if (records.length) {
        throw new MigrationSafetyError("Historical migration has failed, rolled-back, unfinished, or ambiguous history. Verify its actual DDL outcome and backup integrity before deploying; partial changes may remain.");
      }
    }
    const applicationTables = tables.filter((table) => table.table_name !== "_prisma_migrations");
    if (!applicationTables.length) {
      if (hasLedger) {
        const [history] = await prisma.$queryRaw`SELECT COUNT(*) AS record_count FROM _prisma_migrations`;
        if (String(history?.record_count) !== "0") {
          throw new MigrationSafetyError("Migration history exists but application tables are absent. Verify whether this database was partially restored or altered before deploying.");
        }
      }
      return "new database with no application tables or migration history";
    }
    const columns = await prisma.$queryRaw`
      SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('User', 'Payment')
    `;
    const predecessor = columns.some((column) =>
      (column.table_name === "User" && column.column_name === "hashedPassword") ||
      ((column.table_name === "User" && column.column_name === "id" ||
        column.table_name === "Payment" && column.column_name === "userId") &&
        ["varchar", "char", "text"].includes(column.data_type)));
    if (predecessor) {
      throw new MigrationSafetyError("Dangerous historical migration is pending against predecessor User/Payment schema. Stop and verify backups and a rehearsed data-preserving upgrade; the migration can discard account fields and destructively convert IDs.");
    }
    throw new MigrationSafetyError("Database contains existing tables without successful historical migration evidence. Verify schema provenance, migration history, and whether account/payment data needs preservation before deploying. Missing history is not proof of a new database.");
  } catch (error) {
    if (error instanceof MigrationSafetyError) throw error;
    // Never surface provider errors, connection strings, or SQL diagnostic contents.
    throw new MigrationSafetyError("Could not inspect database metadata or migration history. Verify connectivity, the target database, and metadata/ledger read permissions before deploying.");
  }
}

async function main() {
  if (process.env.NODE_ENV !== 'production') require("dotenv").config({ path: path.resolve(__dirname, "../.env"), quiet: true });
  let prisma;
  try {
    if (!process.env.DATABASE_URL) throw new MigrationSafetyError("DATABASE_URL is missing. Configure the intended migration database.");
    const { PrismaClient } = require("@prisma/client");
    prisma = new PrismaClient({ log: [] });
    const state = await checkMigrationSafety(prisma);
    console.log(`Migration containment preflight passed: ${state}.`);
  } catch (error) {
    const reason = error instanceof MigrationSafetyError ? error.message : "Could not initialize database inspection. Verify the Prisma client and connection configuration.";
    console.error(`Migration deployment blocked: ${reason} See backend/docs/immediate-containment.md. No migration was executed by this preflight.`);
    process.exitCode = 1;
  } finally {
    if (prisma) await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error("Migration containment preflight failed during database cleanup.");
    process.exitCode = 1;
  });
}

module.exports = { checkMigrationSafety };
