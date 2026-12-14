import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { initiatives, media } from "@/db/schema";
import { fail, requestOrigin, requireAdmin, toInfo, type InitiativeRow } from "@/lib/server";
import { ASSET_LIMIT, ASSET_SLOTS, assetContentType, type AssetKind, type AssetSlot } from "@/lib/shared";
import { getStorage, removeByUrl } from "@/lib/storage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ slug: string }> };

const UNAUTHORIZED = "انتهت الجلسة. أدخل رمز لوحة التحكم من جديد.";

const EXTENSION: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function isSlot(value: string): value is AssetSlot {
  return Object.prototype.hasOwnProperty.call(ASSET_SLOTS, value);
}

const badType = (kind: AssetKind) =>
  kind === "audio"
    ? "صيغة الصوت غير مدعومة. استخدم MP3 أو M4A أو WAV أو OGG."
    : "صيغة الصورة غير مدعومة. استخدم JPG أو PNG أو WebP.";

const tooBig = (kind: AssetKind) =>
  kind === "audio"
    ? "حجم الملف الصوتي أكبر من ١٢ ميجابايت. اختر مقطعًا أقصر."
    : "حجم الصورة أكبر من ٦ ميجابايت. صغّرها ثم أعد الرفع.";

function looksLikeImage(data: Buffer, contentType: string): boolean {
  if (data.length < 12) return false;
  if (contentType === "image/jpeg") return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (contentType === "image/png") {
    return data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;
  }
  return data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP";
}

/** A slot holds a storage URL, or (fallback) the id of a file kept in the database. */
async function discard(previous: string | undefined) {
  if (!previous) return;
  if (/^(https?:\/\/|\/)/i.test(previous)) await removeByUrl(previous);
  else await db.delete(media).where(eq(media.id, previous));
}

/** Points the slot at its new file and removes the file it replaces. */
async function assign(ini: InitiativeRow, slot: AssetSlot, value: string | null) {
  const { row, previous } = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ assets: initiatives.assets })
      .from(initiatives)
      .where(eq(initiatives.id, ini.id))
      .for("update");
    const assets = { ...(current?.assets ?? {}) };
    const before = assets[slot];
    if (value) assets[slot] = value;
    else delete assets[slot];
    const [updated] = await tx.update(initiatives).set({ assets }).where(eq(initiatives.id, ini.id)).returning();
    return { row: updated, previous: before };
  });
  if (previous !== value) await discard(previous);
  return row;
}

/**
 * Upload (or replace) the opening sound, the background sound, or one of the site backgrounds.
 *
 * With a storage provider (JSON body):
 *   { action: "prepare", slot, fileName, contentType, size } → upload URL for the browser
 *   { action: "commit",  slot, url }                         → verify the upload and use it
 * Without one (multipart body): the file is kept in the database.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);

  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const slot = typeof body?.slot === "string" ? body.slot : "";
    if (!isSlot(slot)) return fail("موضع الملف غير معروف.");
    const kind = ASSET_SLOTS[slot];

    if (body?.action === "prepare") {
      const contentType = assetContentType(
        kind,
        typeof body.fileName === "string" ? body.fileName : "",
        typeof body.contentType === "string" ? body.contentType : "",
      );
      if (!contentType) return fail(badType(kind), 415);
      const size = typeof body.size === "number" ? body.size : 0;
      if (size <= 0 || size > ASSET_LIMIT[kind]) return fail(tooBig(kind), 413);

      const storage = await getStorage().catch(() => null);
      if (!storage) return Response.json({ mode: "database" });
      try {
        const upload = await storage.createUpload({
          folder: "site",
          name: `${slot}-${randomUUID()}.${EXTENSION[contentType] ?? "bin"}`,
          contentType,
          size,
          origin: requestOrigin(req),
        });
        return Response.json({ mode: "storage", ...upload });
      } catch (err) {
        console.error("storage upload session failed", err);
        return fail("تعذّر الاتصال بالتخزين. راجع إعدادات التخزين ثم أعد المحاولة.", 502);
      }
    }

    if (body?.action === "commit") {
      const url = typeof body.url === "string" ? body.url : "";
      const storage = await getStorage().catch(() => null);
      const info = storage && url ? await storage.inspect(url).catch(() => null) : null;
      if (!storage || !info || info.folder !== "site") return fail("لم يكتمل رفع الملف. أعد المحاولة.", 422);
      if (!assetContentType(kind, "", info.contentType) || info.size <= 0 || info.size > ASSET_LIMIT[kind]) {
        await storage.remove(url).catch(() => undefined);
        return fail(info.size > ASSET_LIMIT[kind] ? tooBig(kind) : badType(kind), 415);
      }
      return Response.json({ initiative: toInfo(await assign(ini, slot, url)) }, { status: 201 });
    }

    return fail("طلب غير معروف.");
  }

  /* ---- database fallback: the file comes through the server ---- */
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > ASSET_LIMIT.audio + 1024 * 1024) return fail("حجم الملف أكبر من المسموح. اختر ملفًا أصغر.", 413);

  const form = await req.formData().catch(() => null);
  if (!form) return fail("تعذّرت قراءة الملف. أعد المحاولة.");

  const slot = String(form.get("slot") ?? "");
  if (!isSlot(slot)) return fail("موضع الملف غير معروف.");
  const kind = ASSET_SLOTS[slot];

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("اختر ملفًا أولًا.", 422);

  const contentType = assetContentType(kind, file.name, file.type);
  if (!contentType) return fail(badType(kind), 415);
  if (file.size > ASSET_LIMIT[kind]) return fail(tooBig(kind), 413);

  const data = Buffer.from(await file.arrayBuffer());
  if (kind === "image" && !looksLikeImage(data, contentType)) {
    return fail("الملف ليس صورة صالحة. اختر صورة JPG أو PNG أو WebP.", 415);
  }

  const [stored] = await db
    .insert(media)
    .values({ initiativeId: ini.id, contentType, size: data.length, data })
    .returning({ id: media.id });

  return Response.json({ initiative: toInfo(await assign(ini, slot, stored.id)) }, { status: 201 });
}

/** Remove an uploaded file and go back to the default for that slot. */
export async function DELETE(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);

  const slot = new URL(req.url).searchParams.get("slot") ?? "";
  if (!isSlot(slot)) return fail("موضع الملف غير معروف.");

  return Response.json({ initiative: toInfo(await assign(ini, slot, null)) });
}
