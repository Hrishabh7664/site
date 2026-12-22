import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { pool, redis } from "./clients.js";
redis.disconnect();
try { await migrate(drizzle(pool), { migrationsFolder: "migrations" }); }
finally { await pool.end(); }
