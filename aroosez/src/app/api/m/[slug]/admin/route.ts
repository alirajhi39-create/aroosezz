import { and, eq, lt } from "drizzle-orm";
import { db } from "@/db";
import { adminSessions, initiatives } from "@/db/schema";
import {
  bearer,
  clean,
  clientIp,
  fail,
  getInitiative,
  hashPass,
  listEntries,
  newToken,
  rateLimit,
  requireAdmin,
  sha,
  toInfo,
  verifyPass,
} from "@/lib/server";
import { storageStatus } from "@/lib/storage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ slug: string }> };

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const UNAUTHORIZED = "انتهت الجلسة. أدخل رمز لوحة التحكم من جديد.";

async function issueToken(initiativeId: string) {
  const token = newToken();
  await db.delete(adminSessions).where(lt(adminSessions.expiresAt, new Date()));
  await db.insert(adminSessions).values({
    tokenHash: sha(token),
    initiativeId,
    expiresAt: new Date(Date.now() + SESSION_MS),
  });
  return token;
}

/**
 * Sign in with the dashboard passcode, or — the first time only — choose it.
 * Returns a bearer token kept by the browser tab.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await getInitiative(slug);
  if (!ini) return fail("المبادرة غير موجودة.", 404);

  if (!rateLimit(`login:${clientIp(req)}`, 20, 10 * 60 * 1000)) {
    return fail("محاولات كثيرة خلال دقائق. انتظر قليلًا ثم أعد المحاولة.", 429);
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const passcode = typeof body?.passcode === "string" ? body.passcode : "";

  /* ---- first run: nobody has chosen a passcode yet ---- */
  if (ini.passHash === "") {
    if (body?.setup !== true) {
      return Response.json(
        { error: "لم يُضبط رمز لوحة التحكم بعد. اختر الرمز أولًا.", needsSetup: true },
        { status: 409 },
      );
    }
    if (passcode.length < 6 || passcode.length > 64) {
      return fail("اختر رمزًا من ٦ خانات على الأقل.", 422);
    }
    const claimed = await db
      .update(initiatives)
      .set({
        passHash: hashPass(passcode),
        ownerName: clean(body.ownerName, 60),
        ownerRole: clean(body.ownerRole, 30),
        city: clean(body.city, 40),
      })
      .where(and(eq(initiatives.id, ini.id), eq(initiatives.passHash, "")))
      .returning({ id: initiatives.id });
    if (!claimed[0]) {
      return Response.json(
        { error: "سبق ضبط رمز اللوحة. ادخل بالرمز المحفوظ.", needsSetup: false },
        { status: 409 },
      );
    }
    return Response.json({ token: await issueToken(ini.id) }, { status: 201 });
  }

  if (body?.setup === true) {
    return Response.json(
      { error: "سبق ضبط رمز اللوحة. ادخل بالرمز المحفوظ.", needsSetup: false },
      { status: 409 },
    );
  }

  /* ---- normal sign in ---- */
  if (ini.lockedUntil && ini.lockedUntil > new Date()) {
    return fail("محاولات خاطئة كثيرة. حاول مجددًا بعد عشر دقائق.", 429);
  }

  if (!verifyPass(passcode, ini.passHash)) {
    const failed = ini.failedLogins + 1;
    await db
      .update(initiatives)
      .set(
        failed >= 5
          ? { failedLogins: 0, lockedUntil: new Date(Date.now() + 10 * 60 * 1000) }
          : { failedLogins: failed },
      )
      .where(eq(initiatives.id, ini.id));
    return fail("رمز لوحة التحكم غير صحيح.", 401);
  }

  await db
    .update(initiatives)
    .set({ failedLogins: 0, lockedUntil: null })
    .where(eq(initiatives.id, ini.id));

  return Response.json({ token: await issueToken(ini.id) });
}

/** Dashboard data: school info and every entry (including hidden ones). */
export async function GET(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);
  const [list, storage] = await Promise.all([
    listEntries(ini.id, { includeHidden: true, limit: 1000 }),
    storageStatus(),
  ]);
  return Response.json({ initiative: toInfo(ini), entries: list, storage });
}

/** Update settings: approval mode, supervisor details on certificates, background volume. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const set: Partial<typeof initiatives.$inferInsert> = {};
  if (typeof body?.requireApproval === "boolean") set.requireApproval = body.requireApproval;
  if (typeof body?.ownerName === "string") set.ownerName = clean(body.ownerName, 60);
  if (typeof body?.ownerRole === "string") set.ownerRole = clean(body.ownerRole, 30);
  if (typeof body?.city === "string") set.city = clean(body.city, 40);
  if (typeof body?.bgVolume === "number" && Number.isFinite(body.bgVolume)) {
    set.assets = { ...(ini.assets ?? {}), bgVolume: Math.max(0, Math.min(100, Math.round(body.bgVolume))) };
  }
  if (Object.keys(set).length === 0) return fail("لا توجد بيانات للحفظ.");

  const [row] = await db.update(initiatives).set(set).where(eq(initiatives.id, ini.id)).returning();
  return Response.json({ initiative: toInfo(row) });
}

/** Sign out. */
export async function DELETE(req: Request, { params }: Ctx) {
  await params;
  const token = bearer(req);
  if (token) await db.delete(adminSessions).where(eq(adminSessions.tokenHash, sha(token)));
  return Response.json({ ok: true });
}
