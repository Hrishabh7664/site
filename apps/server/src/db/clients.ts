import { Redis } from "ioredis";
import { Pool } from "pg";

export const redis = new Redis(process.env.REDIS_URL ?? "redis://redis:6379", {
  maxRetriesPerRequest: 3,
  lazyConnect: false,
});
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 25,
  connectionTimeoutMillis: 5000,
});
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";
export const db = drizzle(pool, { schema });
