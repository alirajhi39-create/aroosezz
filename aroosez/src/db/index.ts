import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const rawUrl = process.env.DATABASE_URL?.trim() ?? "";

/** False when DATABASE_URL has not been configured for this deployment. */
export const hasDatabase = Boolean(rawUrl);

const host = /^postgres(?:ql)?:\/\/[^@/]*@([^:/\?]+)/i.exec(rawUrl)?.[1]?.toLowerCase() ?? "";
/** Vercel cannot reach a database on the developer's own machine. */
export const localUrlOnVercel = Boolean(process.env.VERCEL) && (host === "localhost" || host === "127.0.0.1" || host === "[::1]");
/** Neon (and most hosted Postgres) require TLS; node-pg does not honor sslmode in the string. */
const isNeon = /\.neon\.tech$/.test(host) || /neon/i.test(rawUrl);
const isLocal = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "";
/** SSL to be used unless the URL explicitly sets sslmode=disable. */
const wantsSsl = !/sslmode=disable/i.test(rawUrl);

const databaseUrl = localUrlOnVercel ? "" : rawUrl;

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

/**
 * Without DATABASE_URL the pool points at a closed port, so any query fails quickly and the
 * pages can explain what is missing instead of crashing on import.
 * When the URL points at a hosted database (e.g. Neon), TLS is enabled automatically.
 */
export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl || "postgresql://unconfigured@127.0.0.1:1/unconfigured",
    max: 5,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 30_000,
    ssl: databaseUrl && !isLocal && wantsSsl ? { rejectUnauthorized: !isNeon } : undefined,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool);
