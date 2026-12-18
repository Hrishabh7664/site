import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "./clients.js";
import * as tables from "./schema.js";
import { getTableName, sql } from "drizzle-orm";
import { redis } from "./clients.js";
import { z } from "zod";
redis.disconnect();
const password = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{32,128}$/)
  .parse(process.env.APP_PASSWORD);
try {
  await migrate(db, { migrationsFolder: "migrations" });
  await pool.query(
    "DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='campus_app') THEN CREATE ROLE campus_app LOGIN; END IF; END $$",
  );
  // PostgreSQL utility statements cannot bind passwords. Quote on the server.
  const { rows } = await pool.query(
    "SELECT format('ALTER ROLE campus_app PASSWORD %L', $1::text) AS ddl",
    [password],
  );
  await pool.query(rows[0].ddl);
  await pool.query("GRANT USAGE ON SCHEMA public TO campus_app");
  const names = Object.values(tables).map((t) =>
    sql.identifier(getTableName(t)),
  );
  await db.execute(
    sql`GRANT SELECT,INSERT,UPDATE,DELETE ON ${sql.join(names, sql`,`)} TO campus_app`,
  );
  await db.execute(
    sql`REVOKE UPDATE,DELETE ON moderation_audit FROM campus_app`,
  );
  await db.execute(
    sql`REVOKE INSERT,UPDATE,DELETE ON academic_records,badges,interest_tags FROM campus_app`,
  );
} finally {
  await pool.end();
}
