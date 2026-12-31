import { Redis } from "ioredis";
import { Pool } from "pg";

const { DATABASE_URL, REDIS_URL, NODE_ENV } = process.env;
if (NODE_ENV === "production" && (!DATABASE_URL || !REDIS_URL)) {
  throw new Error("DATABASE_URL and REDIS_URL must be configured in production");
}

export const redis = new Redis(REDIS_URL ?? "redis://redis:6379", {
  connectTimeout: 3_000,
  commandTimeout: 4_000,
  maxRetriesPerRequest: 3,
});
export const pool = new Pool({
  connectionString: DATABASE_URL ?? "postgres://arcade:arcade@postgres:5432/campus_arcade",
  connectionTimeoutMillis: 3_000,
});
