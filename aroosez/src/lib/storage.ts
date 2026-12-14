import { AwsClient } from "aws4fetch";
import {
  DRIVE_ID,
  driveAbout,
  driveCreateUpload,
  driveDelete,
  driveMeta,
  googleClient,
  googleConnection,
  type GoogleConnection,
} from "@/lib/google";
import { LIMITS } from "@/lib/shared";

/*
 * File storage for uploads (photos, videos, drawings, sounds, backgrounds).
 *
 * One provider is used, in this order of preference:
 *
 *   Supabase Storage   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_BUCKET (public bucket)
 *   Cloudflare R2      R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL
 *   Google Drive       GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET + an account connected from the dashboard
 *
 * With a provider, browsers upload straight to it through a short-lived upload URL and the
 * database keeps only the file's URL. Without one, files fall back to the database.
 */

export type StorageProvider = "supabase" | "r2" | "gdrive";
export type UploadTarget = { uploadUrl: string; headers: Record<string, string>; publicUrl: string };
export type StoredInfo = { folder: string; size: number; contentType: string };

type NewUpload = {
  /** "entries" for participations, "site" for the dashboard's sounds and backgrounds */
  folder: "entries" | "site";
  name: string;
  contentType: string;
  size: number;
  /** origin of the site the browser uploads from */
  origin: string;
};

export type Storage = {
  provider: StorageProvider;
  /** largest video accepted, in bytes */
  videoLimit: number;
  createUpload(o: NewUpload): Promise<UploadTarget>;
  /** What is stored behind one of our URLs, or null when it is not ours / does not exist. */
  inspect(url: string): Promise<StoredInfo | null>;
  remove(url: string): Promise<void>;
  check(): Promise<{ ok: boolean; error?: string; account?: string }>;
};

const trim = (value: string) => value.trim().replace(/\/+$/, "");
const timeout = (ms = 15_000) => AbortSignal.timeout(ms);
const KEY = /^[a-z0-9][a-z0-9/_.-]{2,200}$/i;
const type = (res: Response) => (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();

/* ---------- Supabase Storage ---------- */

function supabase(): Storage | null {
  const env = process.env;
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const base = trim(env.SUPABASE_URL);
  const key = env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const bucket = (env.SUPABASE_STORAGE_BUCKET || "media").trim();
  const publicBase = `${base}/storage/v1/object/public/${bucket}`;
  const auth = { apikey: key, Authorization: `Bearer ${key}` };
  const keyOf = (url: string) => {
    if (!url.startsWith(`${publicBase}/`)) return null;
    const k = url.slice(publicBase.length + 1);
    return KEY.test(k) && !k.includes("..") ? k : null;
  };

  return {
    provider: "supabase",
    videoLimit: LIMITS.videoBytes,
    async createUpload(o) {
      const k = `${o.folder}/${o.name}`;
      const res = await fetch(`${base}/storage/v1/object/upload/sign/${bucket}/${k}`, {
        method: "POST",
        headers: auth,
        signal: timeout(),
      });
      const body = (await res.json().catch(() => null)) as { url?: string; message?: string } | null;
      if (!res.ok || !body?.url) throw new Error(body?.message ?? `Supabase sign failed (${res.status})`);
      return {
        uploadUrl: `${base}/storage/v1${body.url}`,
        headers: { "Content-Type": o.contentType },
        publicUrl: `${publicBase}/${k}`,
      };
    },
    async inspect(url) {
      const k = keyOf(url);
      if (!k) return null;
      const res = await fetch(`${base}/storage/v1/object/${bucket}/${k}`, { method: "HEAD", headers: auth, signal: timeout() });
      if (!res.ok) return null;
      return { folder: k.split("/")[0], size: Number(res.headers.get("content-length") ?? 0), contentType: type(res) };
    },
    async remove(url) {
      const k = keyOf(url);
      if (!k) return;
      await fetch(`${base}/storage/v1/object/${bucket}/${k}`, { method: "DELETE", headers: auth, signal: timeout() });
    },
    async check() {
      const res = await fetch(`${base}/storage/v1/bucket/${bucket}`, { headers: auth, signal: timeout(6000) });
      const body = (await res.json().catch(() => null)) as { public?: boolean; message?: string } | null;
      if (!res.ok) return { ok: false, error: body?.message ?? `HTTP ${res.status}` };
      if (body?.public === false) return { ok: false, error: "الحاوية (bucket) ليست عامة، فلن تظهر الملفات للزوار." };
      return { ok: true };
    },
  };
}

/* ---------- Cloudflare R2 ---------- */

function r2(): Storage | null {
  const env = process.env;
  if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET || !env.R2_PUBLIC_URL) {
    return null;
  }
  const endpoint = `https://${env.R2_ACCOUNT_ID.trim()}.r2.cloudflarestorage.com/${env.R2_BUCKET.trim()}`;
  const publicBase = trim(env.R2_PUBLIC_URL);
  const client = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID.trim(),
    secretAccessKey: env.R2_SECRET_ACCESS_KEY.trim(),
    service: "s3",
    region: "auto",
  });
  const keyOf = (url: string) => {
    if (!url.startsWith(`${publicBase}/`)) return null;
    const k = url.slice(publicBase.length + 1);
    return KEY.test(k) && !k.includes("..") ? k : null;
  };

  return {
    provider: "r2",
    videoLimit: LIMITS.videoBytesLarge,
    async createUpload(o) {
      const k = `${o.folder}/${o.name}`;
      const signed = await client.sign(
        new Request(`${endpoint}/${k}?X-Amz-Expires=900`, { method: "PUT", headers: { "Content-Type": o.contentType } }),
        { aws: { signQuery: true, allHeaders: true } },
      );
      return { uploadUrl: signed.url, headers: { "Content-Type": o.contentType }, publicUrl: `${publicBase}/${k}` };
    },
    async inspect(url) {
      const k = keyOf(url);
      if (!k) return null;
      const res = await client.fetch(`${endpoint}/${k}`, { method: "HEAD", signal: timeout() });
      if (!res.ok) return null;
      return { folder: k.split("/")[0], size: Number(res.headers.get("content-length") ?? 0), contentType: type(res) };
    },
    async remove(url) {
      const k = keyOf(url);
      if (!k) return;
      await client.fetch(`${endpoint}/${k}`, { method: "DELETE", signal: timeout() });
    },
    async check() {
      const res = await client.fetch(`${endpoint}?list-type=2&max-keys=1`, { signal: timeout(6000) });
      return res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}` };
    },
  };
}

/* ---------- Google Drive ---------- */

const DRIVE_URL = /^\/api\/drive\/([A-Za-z0-9_-]{10,120})$/;

function gdrive(c: GoogleConnection): Storage {
  const idOf = (url: string) => {
    const id = DRIVE_URL.exec(url)?.[1];
    return id && DRIVE_ID.test(id) ? id : null;
  };

  return {
    provider: "gdrive",
    videoLimit: LIMITS.videoBytesLarge,
    async createUpload(o) {
      // Drive has no folders-in-names: the prefix marks what the file is for.
      const { uploadUrl, id } = await driveCreateUpload(c, {
        name: `${o.folder}-${o.name}`,
        contentType: o.contentType,
        size: o.size,
        origin: o.origin,
      });
      // Files are shown through the site itself (/api/drive/<id>), so they need no public sharing.
      return { uploadUrl, headers: { "Content-Type": o.contentType }, publicUrl: `/api/drive/${id}` };
    },
    async inspect(url) {
      const id = idOf(url);
      if (!id) return null;
      const meta = await driveMeta(c, id, true);
      if (!meta) return null;
      return { folder: meta.name.split("-")[0], size: meta.size, contentType: meta.mimeType };
    },
    async remove(url) {
      const id = idOf(url);
      if (id) await driveDelete(c, id);
    },
    async check() {
      const about = await driveAbout(c);
      return { ok: true, account: about.email ?? c.email };
    },
  };
}

/* ---------- public API ---------- */

export async function getStorage(): Promise<Storage | null> {
  const direct = supabase() ?? r2();
  if (direct) return direct;
  const google = await googleConnection();
  return google ? gdrive(google) : null;
}

/** Deletes a stored file by its URL when it belongs to the active storage. Never throws. */
export async function removeByUrl(url: string | null | undefined): Promise<void> {
  if (!url) return;
  try {
    await (await getStorage())?.remove(url);
  } catch (err) {
    console.error("storage delete failed", err);
  }
}

export type StorageStatus = {
  provider: StorageProvider | null;
  ok: boolean;
  error?: string;
  /** connected Google account, when known */
  account?: string;
  /**
   * unavailable: no Google OAuth client configured
   * ready:       client configured, waiting for the supervisor to connect an account
   * connected:   an account is connected from the dashboard (can be disconnected there)
   * env:         the refresh token is provided through the environment
   */
  google: "unavailable" | "ready" | "connected" | "env";
};

/** Live status for the dashboard: which storage is active and whether it answers. */
export async function storageStatus(): Promise<StorageStatus> {
  let google: StorageStatus["google"] = "unavailable";
  try {
    if (googleClient()) {
      const connection = await googleConnection();
      google = connection ? (connection.fromEnv ? "env" : "connected") : "ready";
    }
    const storage = await getStorage();
    if (!storage) return { provider: null, ok: false, google };
    try {
      const result = await storage.check();
      return { provider: storage.provider, google, ...result };
    } catch (err) {
      return {
        provider: storage.provider,
        ok: false,
        google,
        error: err instanceof Error ? err.message : "تعذّر الاتصال",
      };
    }
  } catch (err) {
    return { provider: null, ok: false, google, error: err instanceof Error ? err.message : undefined };
  }
}
