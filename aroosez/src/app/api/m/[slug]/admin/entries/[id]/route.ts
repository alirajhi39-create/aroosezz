import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { entries, media } from "@/db/schema";
import { fail, requireAdmin } from "@/lib/server";
import { removeByUrl } from "@/lib/storage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ slug: string; id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNAUTHORIZED = "انتهت الجلسة. أدخل رمز لوحة التحكم من جديد.";

/** Show or hide an entry on the wall. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { slug, id } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);
  if (!UUID.test(id)) return fail("المشاركة غير موجودة.", 404);

  const body = (await req.json().catch(() => null)) as { hidden?: unknown } | null;
  if (typeof body?.hidden !== "boolean") return fail("قيمة غير صالحة.");

  const updated = await db
    .update(entries)
    .set({ hidden: body.hidden })
    .where(and(eq(entries.id, id), eq(entries.initiativeId, ini.id)))
    .returning({ id: entries.id });
  if (!updated[0]) return fail("المشاركة غير موجودة.", 404);
  return Response.json({ id, hidden: body.hidden });
}

/** Permanently delete an entry and its uploaded file. */
export async function DELETE(req: Request, { params }: Ctx) {
  const { slug, id } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);
  if (!UUID.test(id)) return fail("المشاركة غير موجودة.", 404);

  const deleted = await db
    .delete(entries)
    .where(and(eq(entries.id, id), eq(entries.initiativeId, ini.id)))
    .returning({ mediaId: entries.mediaId, mediaUrl: entries.mediaUrl });
  if (!deleted[0]) return fail("المشاركة غير موجودة.", 404);
  if (deleted[0].mediaId) await db.delete(media).where(eq(media.id, deleted[0].mediaId));
  await removeByUrl(deleted[0].mediaUrl);
  return Response.json({ ok: true });
}
