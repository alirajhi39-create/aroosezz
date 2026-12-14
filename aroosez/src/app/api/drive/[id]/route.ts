import { DRIVE_ID } from "@/lib/google-config";
import { driveConnection, driveDownload, driveMeta } from "@/lib/google";

export const dynamic = "force-dynamic";

/** Ranged responses stay well under serverless response limits (Vercel: 4.5 MB unless streamed). */
const CHUNK = 3 * 1024 * 1024;

/**
 * Shows a file kept in the school's Google Drive folder through the site itself.
 * Files stay private in Drive; only files inside the app's folder are served, and only media types.
 * Byte ranges are forwarded so videos and sounds can seek.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!DRIVE_ID.test(id)) return new Response("Not found", { status: 404 });

  const connection = driveConnection();
  if (!connection) return new Response("Storage is not connected", { status: 503 });

  let meta;
  try {
    meta = await driveMeta(connection, id);
  } catch {
    return new Response("Storage is unavailable", { status: 502 });
  }
  if (!meta || !/^(image|video|audio)\//.test(meta.mimeType) || meta.mimeType === "image/svg+xml") {
    return new Response("Not found", { status: 404 });
  }

  const headers: Record<string, string> = {
    "Content-Type": meta.mimeType,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
  };

  const range = req.headers.get("range");
  let forward: string | undefined;
  if (range && meta.size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    let start = 0;
    let end = meta.size - 1;
    if (m && (m[1] || m[2])) {
      if (m[1] === "") start = Math.max(0, meta.size - Number(m[2]));
      else {
        start = Number(m[1]);
        if (m[2]) end = Math.min(Number(m[2]), meta.size - 1);
      }
    }
    if (!m || start >= meta.size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${meta.size}` } });
    }
    end = Math.min(end, start + CHUNK - 1);
    forward = `bytes=${start}-${end}`;
    headers["Content-Range"] = `bytes ${start}-${end}/${meta.size}`;
    headers["Content-Length"] = String(end - start + 1);
    headers["Cache-Control"] = "public, max-age=86400";
  } else {
    if (meta.size > 0) headers["Content-Length"] = String(meta.size);
    // the id never points to different content, so browsers and the CDN may keep it
    headers["Cache-Control"] = "public, max-age=31536000, s-maxage=31536000, immutable";
  }

  let upstream: Response;
  try {
    upstream = await driveDownload(connection, id, forward);
  } catch {
    return new Response("Storage is unavailable", { status: 502 });
  }
  if (!upstream.ok || !upstream.body) {
    return new Response("Not found", { status: upstream.status === 404 ? 404 : 502 });
  }

  // streamed, not buffered
  return new Response(upstream.body, { status: forward ? 206 : 200, headers });
}
