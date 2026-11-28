// Applies every migration to an in-memory Postgres (PGlite) and runs the SQL
// tests in supabase/tests (*.test.sql). Supabase's auth/storage pieces are
// stubbed by supabase/tests/_supabase_stub.sql. Usage: npm run test:sql
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const migrations = join(root, "supabase/migrations");
const testsDir = join(root, "supabase/tests");
const tests = readdirSync(testsDir).filter((f) => f.endsWith(".test.sql")).sort();

let failed = 0;
for (const test of tests) {
  // Fresh database per test file
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(readFileSync(join(testsDir, "_supabase_stub.sql"), "utf8"));
  for (const f of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    try {
      await db.exec(readFileSync(join(migrations, f), "utf8"));
    } catch (e) {
      console.error(`✗ migration ${f}: ${e.message}`);
      process.exit(1);
    }
  }
  try {
    await db.exec(readFileSync(join(testsDir, test), "utf8"));
    console.log(`✓ ${test}`);
  } catch (e) {
    console.error(`✗ ${test}: ${e.message}`);
    failed++;
  }
  await db.close();
}
process.exit(failed ? 1 : 0);
