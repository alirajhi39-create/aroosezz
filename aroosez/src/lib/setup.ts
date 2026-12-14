import { hasDatabase, localUrlOnVercel, pool } from "@/db";

/*
 * Diagnoses why the database is unusable (missing settings, unreachable server, missing tables)
 * so pages can show a clear message instead of a generic error.
 */

import type { SetupProblem, SetupProblemKind } from "@/lib/shared";

export type { SetupProblem, SetupProblemKind };

/** Hides credentials before an error message is shown or logged. */
export function sanitizeError(err: unknown): string {
  const raw =
    err instanceof Error ? err.message : typeof err === "string" ? err : String((err as { message?: string })?.message ?? err);
  return raw
    .replace(/\/\/[^@\s/]*@/g, "//***@")
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "postgresql://***")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

export function classifyError(err: unknown): SetupProblem {
  const e = err as { code?: string; message?: string; errors?: { code?: string; message?: string }[] } | null;
  const rawCode = e?.code ?? e?.errors?.[0]?.code ?? "";
  const code = String(rawCode).toUpperCase();
  const message = `${e?.message ?? ""} ${(e?.errors ?? []).map((x) => x?.message ?? "").join(" ")}`;
  const detail = sanitizeError(err);

  if (code === "42P01" || /relation .* does not exist/i.test(message)) {
    return { kind: "no-schema", detail: detail || "الجداول غير موجودة" };
  }
  if (
    ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "ECONNRESET", "EPIPE", "EHOSTUNREACH", "ENETUNREACH"].includes(code) ||
    /timeout|timed out|terminat|connect|getaddrinfo|password authentication failed|does not exist/i.test(message)
  ) {
    return { kind: "unreachable", detail };
  }
  if (["28P01", "28000", "3D000", "42501"].includes(code)) {
    return { kind: "unreachable", detail };
  }
  return { kind: "unknown", detail };
}

/** Null when the database answers and the tables exist. */
export async function databaseProblem(): Promise<SetupProblem | null> {
  if (!hasDatabase) {
    return {
      kind: "no-database-url",
      detail: localUrlOnVercel
        ? "DATABASE_URL يشير إلى قاعدة بيانات محلية (127.0.0.1) ولا يمكن الوصول إليها من Vercel"
        : "DATABASE_URL is not set",
    };
  }
  try {
    await pool.query("select 1");
  } catch (err) {
    return classifyError(err);
  }
  try {
    await pool.query("select 1 from initiatives limit 1");
    await pool.query("select 1 from entries limit 1");
    return null;
  } catch (err) {
    const code = String((err as { code?: string })?.code ?? "").toUpperCase();
    if (code !== "42P01") return classifyError(err);
    // the tables are missing: create them automatically (e.g. an empty Neon database)
    try {
      const { ensureSchema } = await import("@/db/ddl");
      if (await ensureSchema()) {
        await pool.query("select 1 from initiatives limit 1");
        await pool.query("select 1 from entries limit 1");
        return null;
      }
    } catch {
      /* reported below */
    }
    return { kind: "no-schema", detail: sanitizeError(err) };
  }
}

/** Turns a failure from a page's data loading into a problem the notice can show. */
export async function describeFailure(err: unknown): Promise<SetupProblem> {
  const direct = classifyError(err);
  if (direct.kind !== "unknown") return direct;
  try {
    const diagnosed = await databaseProblem();
    if (diagnosed) return diagnosed;
  } catch {
    /* keep the direct classification */
  }
  return direct;
}
