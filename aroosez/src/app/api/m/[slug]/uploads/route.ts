import { randomUUID } from "node:crypto";
import { clientIp, fail, getInitiative, rateLimit, requestOrigin } from "@/lib/server";
import { LIMITS, arNum, entryMediaType } from "@/lib/shared";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * Step 1 of a media participation: the browser asks where to put the file.
 * With a storage provider it gets a short-lived upload URL and sends the file straight there;
 * the entry is then created with the file's URL only.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ini = await getInitiative(slug);
  if (!ini) return fail("المبادرة غير موجودة.", 404);

  if (!rateLimit(`upload:${ini.id}:${clientIp(req)}`, 20, 10 * 60 * 1000)) {
    return fail("رفعت ملفات كثيرة خلال دقائق. انتظر قليلًا ثم أعد المحاولة.", 429);
  }

  const body = (await req.json().catch(() => null)) as
    | { fileName?: unknown; contentType?: unknown; size?: unknown }
    | null;
  const fileName = typeof body?.fileName === "string" ? body.fileName : "";
  const contentType = typeof body?.contentType === "string" ? body.contentType : "";
  const size = typeof body?.size === "number" ? body.size : 0;

  const info = entryMediaType(fileName, contentType);
  if (!info) {
    return fail("صيغة الملف غير مدعومة. الصور: JPG أو PNG أو WebP أو GIF أو AVIF. المقاطع: MP4 أو MOV أو M4V أو WebM أو OGG.", 415);
  }

  const storage = await getStorage().catch(() => null);
  const limit = info.kind === "image" ? LIMITS.imageBytes : (storage?.videoLimit ?? LIMITS.videoBytesDb);
  if (size <= 0 || size > limit) {
    const mb = arNum(Math.round(limit / 1024 / 1024));
    return fail(
      info.kind === "image"
        ? `حجم الصورة أكبر من ${mb} ميجابايت. صغّرها ثم أعد المحاولة.`
        : `حجم المقطع أكبر من ${mb} ميجابايت. جرّب مقطعًا أقصر.`,
      413,
    );
  }

  if (storage) {
    try {
      const upload = await storage.createUpload({
        folder: "entries",
        name: `${randomUUID()}.${info.ext}`,
        contentType: info.contentType,
        size,
        origin: requestOrigin(req),
      });
      return Response.json({ mode: "storage", kind: info.kind, ...upload });
    } catch (err) {
      // Storage is configured but not answering: keep participation working through the database.
      console.error("storage upload session failed", err);
      if (info.kind === "video" && size > LIMITS.videoBytesDb) {
        return fail("تعذّر الاتصال بالتخزين الآن. أعد المحاولة بعد لحظات.", 502);
      }
    }
  }

  return Response.json({ mode: "database", kind: info.kind });
}
