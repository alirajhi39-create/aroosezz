import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { adminSessions, entries, initiatives } from "@/db/schema";
import {
  DEFAULT_BG_VOLUME,
  SCHOOL_NAME,
  SCHOOL_SLUG,
  type EntryType,
  type InitiativeInfo,
  type PublicEntry,
} from "@/lib/shared";

export type InitiativeRow = typeof initiatives.$inferSelect;
export type EntryRow = typeof entries.$inferSelect;

/* ---------- small helpers ---------- */

export function fail(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function clean(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function cleanMultiline(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

/** Public origin of the site as the browser sees it (works behind proxies and on Vercel). */
export function requestOrigin(req: Request): string {
  const origin = req.headers.get("origin");
  if (origin && /^https?:\/\/[^/]+$/i.test(origin)) return origin;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host) return new URL(req.url).origin;
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? (/^(localhost|127\.)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
}

const buckets = new Map<string, number[]>();
/** Tiny in-memory sliding-window limiter. Returns false when the caller should be refused. */
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    buckets.set(key, recent);
    return false;
  }
  recent.push(now);
  if (buckets.size > 5000) buckets.clear();
  buckets.set(key, recent);
  return true;
}

/* ---------- secrets ---------- */

export function hashPass(pass: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(pass, salt, 32).toString("hex")}`;
}

export function verifyPass(pass: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex || !pass) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(pass, Buffer.from(saltHex, "hex"), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function sha(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/* ---------- data access ---------- */

/**
 * The site serves one school. Its record is created on first use and its name is kept in sync
 * with SCHOOL_NAME, so renaming the school only needs that constant changed.
 */
function missingTablesError(err: unknown): boolean {
  const code = String((err as { code?: string } | null)?.code ?? "").toUpperCase();
  const message = err instanceof Error ? err.message : String(err);
  return code === "42P01" || /relation .* does not exist|undefined table/i.test(message);
}

/** Runs `work`; if the schema is missing it creates it once and retries. */
export async function withSchema<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (!missingTablesError(err)) throw err;
    const { ensureSchema } = await import("@/db/ddl");
    if (!(await ensureSchema())) throw err;
    return work();
  }
}

async function upsertSchool(): Promise<InitiativeRow> {
  const [row] = await db
    .insert(initiatives)
    .values({
      slug: SCHOOL_SLUG,
      ownerName: "",
      ownerRole: "",
      schoolName: SCHOOL_NAME,
      schoolKind: "school",
      city: "",
      passHash: "",
    })
    .onConflictDoUpdate({ target: initiatives.slug, set: { schoolName: SCHOOL_NAME } })
    .returning();
  return row;
}

export async function getInitiative(slug: string): Promise<InitiativeRow | null> {
  if (slug !== SCHOOL_SLUG) return null;
  return withSchema(async () => {
    await upsertSchool();
    const rows = await db.select().from(initiatives).where(eq(initiatives.slug, slug)).limit(1);
    return rows[0] ?? null;
  });
}

export async function getSchool(): Promise<InitiativeRow> {
  return withSchema(() => upsertSchool());
}

export function toInfo(row: InitiativeRow): InitiativeInfo {
  const assets = row.assets ?? {};
  // a slot holds a public storage URL, or the id of a file kept in the database
  const url = (v: string | undefined) => (v ? (/^(https?:\/\/|\/)/i.test(v) ? v : `/api/media/${v}`) : null);
  return {
    slug: row.slug,
    ownerName: row.ownerName,
    ownerRole: row.ownerRole,
    schoolName: row.schoolName,
    schoolKind: row.schoolKind === "kindergarten" ? "kindergarten" : "school",
    city: row.city,
    isDemo: row.isDemo,
    requireApproval: row.requireApproval,
    prayers: row.prayers,
    assets: {
      introAudioUrl: url(assets.introAudio),
      bgAudioUrl: url(assets.bgAudio),
      introBgUrl: url(assets.introBg),
      heroBgUrl: url(assets.heroBg),
      prayerBgUrl: url(assets.prayerBg),
      bgVolume: typeof assets.bgVolume === "number" ? assets.bgVolume : DEFAULT_BG_VOLUME,
    },
  };
}

export function toPublicEntry(row: EntryRow): PublicEntry {
  return {
    id: row.id,
    seq: row.seq,
    number: row.number,
    name: row.name,
    role: row.role,
    grade: row.grade,
    type: row.type as EntryType,
    text: row.text,
    cardStyle: row.cardStyle,
    mediaUrl: row.mediaUrl ?? (row.mediaId ? `/api/media/${row.mediaId}` : null),
    hidden: row.hidden,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listEntries(
  initiativeId: string,
  opts: { before?: number; limit?: number; includeHidden?: boolean } = {},
): Promise<PublicEntry[]> {
  const conds = [eq(entries.initiativeId, initiativeId)];
  if (!opts.includeHidden) conds.push(eq(entries.hidden, false));
  if (opts.before) conds.push(lt(entries.seq, opts.before));
  const rows = await db
    .select()
    .from(entries)
    .where(and(...conds))
    .orderBy(desc(entries.seq))
    .limit(opts.limit ?? 24);
  return rows.map(toPublicEntry);
}

export async function countEntries(initiativeId: string): Promise<number> {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(entries)
    .where(eq(entries.initiativeId, initiativeId));
  return rows[0]?.n ?? 0;
}

/** Resolves the initiative when the request carries a valid admin token for it. */
export async function requireAdmin(req: Request, slug: string): Promise<InitiativeRow | null> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const rows = await db
    .select({ ini: initiatives })
    .from(adminSessions)
    .innerJoin(initiatives, eq(adminSessions.initiativeId, initiatives.id))
    .where(
      and(
        eq(adminSessions.tokenHash, sha(token)),
        eq(initiatives.slug, slug),
        gt(adminSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return rows[0]?.ini ?? null;
}

export function bearer(req: Request): string {
  const auth = req.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
}
