import { pool } from "@/db";

/*
 * Creates the schema if it is missing. Runs automatically on first use, so pointing DATABASE_URL
 * at an empty Neon database is enough — no migration command is needed.
 * Idempotent: every statement uses IF NOT EXISTS.
 */

export const SCHEMA_SQL: string[] = [
  `CREATE TABLE IF NOT EXISTS initiatives (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     slug text NOT NULL UNIQUE,
     owner_name text NOT NULL,
     owner_role text NOT NULL,
     school_name text NOT NULL,
     school_kind text NOT NULL DEFAULT 'school',
     city text NOT NULL DEFAULT '',
     pass_hash text NOT NULL,
     require_approval boolean NOT NULL DEFAULT false,
     prayers integer NOT NULL DEFAULT 0,
     entry_counter integer NOT NULL DEFAULT 0,
     is_demo boolean NOT NULL DEFAULT false,
     assets jsonb NOT NULL DEFAULT '{}'::jsonb,
     failed_logins integer NOT NULL DEFAULT 0,
     locked_until timestamptz,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS media (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     initiative_id uuid NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
     content_type text NOT NULL,
     size integer NOT NULL,
     data bytea NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS entries (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     seq serial NOT NULL,
     number integer NOT NULL DEFAULT 0,
     initiative_id uuid NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
     name text NOT NULL,
     role text NOT NULL DEFAULT '',
     type text NOT NULL,
     text text NOT NULL DEFAULT '',
     card_style text NOT NULL DEFAULT '',
     grade text NOT NULL DEFAULT '',
     media_id uuid REFERENCES media(id) ON DELETE SET NULL,
     media_url text,
     media_type text NOT NULL DEFAULT '',
     hidden boolean NOT NULL DEFAULT false,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS entries_initiative_seq_idx ON entries (initiative_id, seq)`,
  `CREATE TABLE IF NOT EXISTS admin_sessions (
     token_hash text PRIMARY KEY,
     initiative_id uuid NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
     expires_at timestamptz NOT NULL
   )`,
];

/** Ensures the schema exists. Returns true when it is ready afterwards, false on failure (logged). */
export async function ensureSchema(): Promise<boolean> {
  const client = await pool.connect().catch((err) => {
    console.error("schema ensure: could not get a client", err);
    return null;
  });
  if (!client) return false;
  try {
    for (const statement of SCHEMA_SQL) {
      await client.query(statement);
    }
    return true;
  } catch (err) {
    console.error("schema ensure failed", err);
    return false;
  } finally {
    client.release();
  }
}
