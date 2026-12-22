import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

const globalForDb = globalThis as typeof globalThis & {
  __folioPool?: Pool;
};

export const pool =
  globalForDb.__folioPool ??
  new Pool({
    connectionString: databaseUrl || "postgresql://127.0.0.1:1/unconfigured",
    connectionTimeoutMillis: 5000,
  });

if (!pool.listenerCount("error"))
  pool.on("error", () => console.error("PostgreSQL connection lost"));
if (process.env.NODE_ENV !== "production") {
  globalForDb.__folioPool = pool;
}

export const db = drizzle(pool);
