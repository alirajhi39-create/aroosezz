import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { media } from "@/db/schema";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHUNK = 2 * 1024 * 1024;

/** Serves drawings and videos from the database, with byte-range support for video seeking. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const [meta] = await db
    .select({ contentType: media.contentType, size: media.size })
    .from(media)
    .where(eq(media.id, id))
    .limit(1);
  if (!meta) return new Response("Not found", { status: 404 });

  const base: Record<string, string> = {
    "Content-Type": meta.contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=86400",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
  };

  const range = req.headers.get("range");
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    let start = 0;
    let end = meta.size - 1;
    if (m && (m[1] || m[2])) {
      if (m[1] === "") {
        start = Math.max(0, meta.size - Number(m[2]));
      } else {
        start = Number(m[1]);
        if (m[2]) end = Math.min(Number(m[2]), meta.size - 1);
      }
    }
    if (!m || start >= meta.size || start > end) {
      return new Response(null, {
        status: 416,
        headers: { ...base, "Content-Range": `bytes */${meta.size}` },
      });
    }
    end = Math.min(end, start + CHUNK - 1);
    const length = end - start + 1;
    const [row] = await db
      .select({
        chunk: sql<Buffer>`substring(${media.data} from ${start + 1}::int for ${length}::int)`,
      })
      .from(media)
      .where(eq(media.id, id));
    if (!row) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(row.chunk), {
      status: 206,
      headers: {
        ...base,
        "Content-Range": `bytes ${start}-${end}/${meta.size}`,
        "Content-Length": String(length),
      },
    });
  }

  const [row] = await db.select({ data: media.data }).from(media).where(eq(media.id, id));
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.data), {
    status: 200,
    headers: { ...base, "Content-Length": String(meta.size) },
  });
}
