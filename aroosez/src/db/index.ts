import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const rawUrl = process.env.DATABASE_URL?.trim() ?? "";
const loopback = /^postgres(?:ql)?:\/\/[^@/]*@(?:localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(rawUrl);
/** Vercel cannot reach a database on the developer's own machine. */
const localUrlOnVercel = Boolean(process.env.VERCEL) && loopback;
const databaseUrl = localUrlOnVercel ? "" : rawUrl;

/** False when DATABASE_URL has not been configured for this deployment. */
export const hasDatabase = Boolean(databaseUrl);
export { localUrlOnVercel };

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

/**
 * Without DATABASE_URL the pool points at a closed port, so any query fails quickly and the
 * pages can explain what is missing instead of crashing on import.
 */
export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl || "postgresql://unconfigured@127.0.0.1:1/unconfigured",
    max: 5,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 30_000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool);
