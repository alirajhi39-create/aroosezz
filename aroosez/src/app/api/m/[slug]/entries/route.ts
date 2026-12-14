import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { entries, initiatives, media } from "@/db/schema";
import {
  clean,
  cleanMultiline,
  clientIp,
  countEntries,
  fail,
  getInitiative,
  listEntries,
  rateLimit,
  toPublicEntry,
} from "@/lib/server";
import {
  CARD_STYLE_IDS,
  ENTRY_TYPES,
  LIMITS,
  PAGE_SIZE,
  ROLES,
  entryMediaType,
  type EntryType,
} from "@/lib/shared";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await getInitiative(slug);
  if (!ini) return fail("المبادرة غير موجودة.", 404);
  const before = Number(new URL(req.url).searchParams.get("before")) || undefined;
  const list = await listEntries(ini.id, { before, limit: PAGE_SIZE + 1 });
  return Response.json({ entries: list.slice(0, PAGE_SIZE), hasMore: list.length > PAGE_SIZE });
}

const isPng = (data: Buffer) =>
  data.length > 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;

export async function POST(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await getInitiative(slug);
  if (!ini) return fail("المبادرة غير موجودة.", 404);

  if (!rateLimit(`entry:${ini.id}:${clientIp(req)}`, 12, 10 * 60 * 1000)) {
    return fail("أرسلت مشاركات كثيرة خلال دقائق. انتظر قليلًا ثم أعد المحاولة.", 429);
  }

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > LIMITS.videoBytesDb + 1024 * 1024) {
    return fail("حجم الملف أكبر من ٢٥ ميجابايت. جرّب مقطعًا أقصر.", 413);
  }

  const form = await req.formData().catch(() => null);
  if (!form) return fail("تعذّرت قراءة المشاركة. أعد المحاولة.");

  const type = String(form.get("type") ?? "") as EntryType;
  if (!ENTRY_TYPES.includes(type)) return fail("نوع المشاركة غير معروف.");

  const name = clean(form.get("name"), LIMITS.name);
  if (name.length < 3) return fail("اكتب اسمك الكامل ليظهر في الشهادة.", 422);

  const roleRaw = clean(form.get("role"), 20);
  const role = ROLES.includes(roleRaw) ? roleRaw : "";
  const grade = clean(form.get("grade"), LIMITS.grade);

  let text = "";
  let cardStyle = "";
  /** file kept in the database (fallback when no object storage is configured) */
  let upload: { contentType: string; data: Buffer } | null = null;
  /** file already uploaded by the browser straight to object storage */
  let stored: { url: string; contentType: string } | null = null;

  if (type === "message") {
    text = cleanMultiline(form.get("text"), LIMITS.message);
    if (text.length < 3) return fail("اكتب رسالتك أولًا.", 422);
  } else if (type === "card") {
    text = clean(form.get("text"), LIMITS.card);
    if (text.length < 3) return fail("اكتب عبارة البطاقة أولًا.", 422);
    const style = String(form.get("cardStyle") ?? "");
    cardStyle = CARD_STYLE_IDS.includes(style) ? style : CARD_STYLE_IDS[0];
  } else {
    text = clean(form.get("text"), LIMITS.caption);
    const wantKind = type === "video" ? "video" : "image";
    const mediaUrl = String(form.get("mediaUrl") ?? "");
    const file = form.get("file");

    if (mediaUrl) {
      // the browser already sent the file straight to storage; verify what is really there
      const storage = await getStorage().catch(() => null);
      const head = storage ? await storage.inspect(mediaUrl).catch(() => null) : null;
      if (!storage || !head || head.folder !== "entries") {
        return fail("لم يكتمل رفع الملف أو أن رابطه غير صالح. أعد المحاولة.", 422);
      }
      const info = entryMediaType("", head.contentType);
      const limit = wantKind === "video" ? storage.videoLimit : LIMITS.imageBytes;
      const valid =
        info !== null &&
        info.kind === wantKind &&
        head.size > 0 &&
        head.size <= limit &&
        (type !== "drawing" || info.contentType === "image/png");
      if (!valid || !info) {
        await storage.remove(mediaUrl).catch(() => undefined);
        return fail("الملف المرفوع لا يطابق نوع المشاركة أو حجمه أكبر من المسموح.", 415);
      }
      stored = { url: mediaUrl, contentType: info.contentType };
    } else if (file instanceof File && file.size > 0) {
      const info = entryMediaType(file.name, type === "drawing" ? "image/png" : file.type);
      if (!info || info.kind !== wantKind) {
        return fail(
          wantKind === "video"
            ? "صيغة المقطع غير مدعومة. استخدم MP4 أو MOV أو M4V أو WebM أو OGG."
            : "صيغة الصورة غير مدعومة. استخدم JPG أو PNG أو WebP أو GIF أو AVIF.",
          415,
        );
      }
      const limit = wantKind === "video" ? LIMITS.videoBytesDb : LIMITS.imageBytes;
      if (file.size > limit) {
        return fail(
          wantKind === "video"
            ? "حجم المقطع أكبر من ٢٥ ميجابايت. جرّب مقطعًا أقصر."
            : "حجم الصورة أكبر من ١٠ ميجابايت. صغّرها ثم أعد المحاولة.",
          413,
        );
      }
      const data = Buffer.from(await file.arrayBuffer());
      if (type === "drawing" && !isPng(data)) return fail("صيغة الرسمة غير مدعومة.", 415);
      upload = { contentType: info.contentType, data };
    } else {
      return fail(
        type === "drawing"
          ? "لم تصل الرسمة. ارسم ثم أعد الإرسال."
          : "اختر صورة أو مقطع فيديو أولًا.",
        422,
      );
    }
  }

  const row = await db.transaction(async (tx) => {
    let mediaId: string | null = null;
    if (upload) {
      const [m] = await tx
        .insert(media)
        .values({
          initiativeId: ini.id,
          contentType: upload.contentType,
          size: upload.data.length,
          data: upload.data,
        })
        .returning({ id: media.id });
      mediaId = m.id;
    }
    const [counter] = await tx
      .update(initiatives)
      .set({ entryCounter: sql`${initiatives.entryCounter} + 1` })
      .where(eq(initiatives.id, ini.id))
      .returning({ n: initiatives.entryCounter });
    const [created] = await tx
      .insert(entries)
      .values({
        initiativeId: ini.id,
        number: counter.n,
        name,
        role,
        grade,
        type,
        text,
        cardStyle,
        mediaId,
        mediaUrl: stored?.url ?? null,
        mediaType: stored?.contentType ?? upload?.contentType ?? "",
        hidden: ini.requireApproval,
      })
      .returning();
    return created;
  });

  const total = await countEntries(ini.id);
  return Response.json({ entry: toPublicEntry(row), total }, { status: 201 });
}
