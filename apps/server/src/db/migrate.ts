import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { pool, redis } from "./clients.js";

redis.disconnect();
try {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(59852, 1)");
    await migrate(drizzle(client), { migrationsFolder: "migrations" });
  } finally {
    // End this connection to release the session-level lock even when a migration fails.
    client.release(true);
  }
} finally {
  await pool.end();
}
