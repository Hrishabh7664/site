import { Redis } from "ioredis";
import { Pool } from "pg";

export const redis = new Redis(process.env.REDIS_URL ?? "redis://redis:6379", { maxRetriesPerRequest: 3, lazyConnect: false });
export const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? "postgres://arcade:arcade@postgres:5432/campus_arcade" });
