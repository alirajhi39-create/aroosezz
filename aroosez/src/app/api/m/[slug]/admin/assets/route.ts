import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { initiatives, media } from "@/db/schema";
import { fail, requireAdmin, toInfo } from "@/lib/server";
import { ASSET_LIMIT, ASSET_SLOTS, assetContentType, type AssetSlot } from "@/lib/shared";
import { deleteByUrl, putObject, storageProvider } from "@/lib/storage";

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

function looksLikeImage(data: Buffer, contentType: string): boolean {
  if (data.length < 12) return false;
  if (contentType === "image/jpeg") return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (contentType === "image/png") {
    return data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;
  }
  return data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP";
}

/** A slot holds either a public storage URL or (fallback) the id of a file kept in the database. */
async function discard(previous: string | undefined) {
  if (!previous) return;
  if (/^https?:\/\//i.test(previous)) await deleteByUrl(previous);
  else await db.delete(media).where(eq(media.id, previous));
}

/** Upload (or replace) the opening sound, the background sound, or one of the site backgrounds. */
export async function POST(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > ASSET_LIMIT.audio + 1024 * 1024) {
    return fail("حجم الملف أكبر من المسموح. اختر ملفًا أصغر.", 413);
  }

  const form = await req.formData().catch(() => null);
  if (!form) return fail("تعذّرت قراءة الملف. أعد المحاولة.");

  const slot = String(form.get("slot") ?? "");
  if (!isSlot(slot)) return fail("موضع الملف غير معروف.");
  const kind = ASSET_SLOTS[slot];

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("اختر ملفًا أولًا.", 422);

  const contentType = assetContentType(kind, file.name, file.type);
  if (!contentType) {
    return fail(
      kind === "audio"
        ? "صيغة الصوت غير مدعومة. استخدم MP3 أو M4A أو WAV أو OGG."
        : "صيغة الصورة غير مدعومة. استخدم JPG أو PNG أو WebP.",
      415,
    );
  }
  if (file.size > ASSET_LIMIT[kind]) {
    return fail(
      kind === "audio"
        ? "حجم الملف الصوتي أكبر من ١٢ ميجابايت. اختر مقطعًا أقصر."
        : "حجم الصورة أكبر من ٦ ميجابايت. صغّرها ثم أعد الرفع.",
      413,
    );
  }

  const data = Buffer.from(await file.arrayBuffer());
  if (kind === "image" && !looksLikeImage(data, contentType)) {
    return fail("الملف ليس صورة صالحة. اختر صورة JPG أو PNG أو WebP.", 415);
  }

  // Object storage when configured (only the URL is saved); otherwise the database.
  let value: string;
  if (storageProvider()) {
    try {
      value = await putObject(`site/${slot}-${randomUUID()}.${EXTENSION[contentType] ?? "bin"}`, data, contentType);
    } catch (err) {
      console.error("storage upload failed", err);
      return fail("تعذّر رفع الملف إلى التخزين السحابي. راجع إعدادات التخزين ثم أعد المحاولة.", 502);
    }
  } else {
    const [stored] = await db
      .insert(media)
      .values({ initiativeId: ini.id, contentType, size: data.length, data })
      .returning({ id: media.id });
    value = stored.id;
  }

  const { row, previous } = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ assets: initiatives.assets })
      .from(initiatives)
      .where(eq(initiatives.id, ini.id))
      .for("update");
    const assets = current?.assets ?? {};
    const [updated] = await tx
      .update(initiatives)
      .set({ assets: { ...assets, [slot]: value } })
      .where(eq(initiatives.id, ini.id))
      .returning();
    return { row: updated, previous: assets[slot] };
  });
  await discard(previous);

  return Response.json({ initiative: toInfo(row) }, { status: 201 });
}

/** Remove an uploaded file and go back to the default for that slot. */
export async function DELETE(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);

  const slot = new URL(req.url).searchParams.get("slot") ?? "";
  if (!isSlot(slot)) return fail("موضع الملف غير معروف.");

  const { row, previous } = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ assets: initiatives.assets })
      .from(initiatives)
      .where(eq(initiatives.id, ini.id))
      .for("update");
    const assets = { ...(current?.assets ?? {}) };
    const before = assets[slot];
    delete assets[slot];
    const [updated] = await tx
      .update(initiatives)
      .set({ assets })
      .where(eq(initiatives.id, ini.id))
      .returning();
    return { row: updated, previous: before };
  });
  await discard(previous);

  return Response.json({ initiative: toInfo(row) });
}
