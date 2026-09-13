const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { checkMigrationSafety } = require("../../scripts/check-migration-safety.cjs");
const name = "20260424164727_chg_pswd_field_name";
const applied = { finished_at: new Date(), rolled_back_at: null };

function database({ tables = [], records = [], columns = [], historyCount = 0, unresolved = [], relationCount = 1 } = {}) {
  return { async $queryRaw(sql, ...values) {
    const query = sql.join("?").replace(/\s+/g, " ").trim();
    // Exact allowlist proves no application rows, hashes, payment values, ledger
    // logs, or checksums are requested by the production implementation.
    switch (query) {
      case "SELECT DATABASE() AS database_name": return [{ database_name: "synthetic" }];
      case "SELECT TABLE_NAME AS table_name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()":
        return tables.map((table_name) => ({ table_name }));
      case "SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = ?":
        assert.deepEqual(values, [name]);
        return records;
      case "SELECT COUNT(*) AS record_count FROM _prisma_migrations": return [{ record_count: BigInt(historyCount) }];
      case "SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name, DATA_TYPE AS data_type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('User', 'Payment')":
        return columns.length ? columns : [
          {table_name:'User',column_name:'id',data_type:'int'},
          {table_name:'User',column_name:'passwordHash',data_type:'varchar'},
          {table_name:'Payment',column_name:'userId',data_type:'int'},
        ];
      case "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL": return unresolved;
      case "SELECT COUNT(*) AS relation_count FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Payment' AND COLUMN_NAME = 'userId' AND REFERENCED_TABLE_NAME = 'User' AND REFERENCED_COLUMN_NAME = 'id'": return [{relation_count:relationCount}];
      default: assert.fail(`Unexpected query: ${query}`);
    }
  } };
}

test("genuinely new database without a migration ledger is allowed", async () => {
  assert.match(await checkMigrationSafety(database()), /new database/);
});
test("database with only an empty migration ledger is allowed", async () => {
  assert.match(await checkMigrationSafety(database({ tables: ["_prisma_migrations"] })), /new database/);
});
test("missing ledger plus populated predecessor schema is blocked without reading its rows", async () => {
  await assert.rejects(checkMigrationSafety(database({ tables: ["User", "Payment"], columns: [
    { table_name: "User", column_name: "hashedPassword", data_type: "varchar" },
  ] })), /pending against predecessor.*data-preserving upgrade/);
});
test("pending historical migration with string payment IDs is blocked", async () => {
  await assert.rejects(checkMigrationSafety(database({ tables: ["_prisma_migrations", "Payment"], columns: [
    { table_name: "Payment", column_name: "userId", data_type: "varchar" },
  ] })), /pending against predecessor/);
});
test("successfully applied historical migration permits future pending migrations without checksum policy", async () => {
  // The only ledger query filters this historical migration. Future migrations
  // deliberately have no records; the preflight cannot require their application.
  assert.match(await checkMigrationSafety(database({ tables: ["_prisma_migrations", "User", "Payment"], records: [applied] })), /already applied/);
});
for (const [scenario, records] of [
  ["failed", [{ finished_at: null, rolled_back_at: null }]],
  ["rolled back", [{ ...applied, rolled_back_at: new Date() }]],
  ["unresolved attempt", [applied, { finished_at: null, rolled_back_at: null }]],
  ["ambiguous", [applied, applied]],
]) {
  test(`${scenario} history fails safely`, async () => {
    await assert.rejects(checkMigrationSafety(database({ tables: ["_prisma_migrations"], records })), /Verify its actual DDL outcome and backup integrity/);
  });
}
test("older rolled-back attempt followed by success follows applied migration semantics", async () => {
  await checkMigrationSafety(database({ tables: ["_prisma_migrations", "User"], records: [{ ...applied, finished_at: null, rolled_back_at: new Date() }, applied] }));
});
test("uncertain existing schema has useful operator guidance", async () => {
  await assert.rejects(checkMigrationSafety(database({ tables: ["User"] })), /Verify schema provenance, migration history/);
});
test("absent application tables with other history are not considered new", async () => {
  await assert.rejects(checkMigrationSafety(database({ tables: ["_prisma_migrations"], historyCount: 1 })), /partially restored or altered/);
});
test("database inspection failures omit sensitive provider diagnostics", async () => {
  await assert.rejects(checkMigrationSafety({ $queryRaw: async () => { throw new Error("password-secret payment-secret mysql://credentials"); } }), (error) => {
    assert.match(error.message, /Verify connectivity.*read permissions/);
    assert.doesNotMatch(error.message, /secret|mysql:/);
    return true;
  });
});
test("no selected database fails safely", async () => {
  await assert.rejects(checkMigrationSafety({ $queryRaw: async () => [{ database_name: null }] }), /No database is selected/);
});
test("npm migration lifecycle hooks actual safety check and resolves repository schema", () => {
  const pkg = require("../../package.json");
  assert.equal(pkg.scripts["preprisma:migrate"], undefined);
  assert.equal(pkg.scripts["prisma:migrate"], "node scripts/migrate-deploy.cjs");
  const backend = path.resolve(__dirname, "../..");
  assert.equal(fs.realpathSync(path.resolve(backend, "../prisma/schema.prisma")), path.resolve(backend, "../prisma/schema.prisma"));
});
