import { AwsClient } from "aws4fetch";
import { DRIVE_ID } from "@/lib/google-config";
import { checkDrive, driveConnection, driveCreateUpload, driveDelete, driveFolderUrl, driveMeta, parseDriveEnv, type DriveConnection } from "@/lib/google";
import { LIMITS } from "@/lib/shared";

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

/* ---------- Google Drive (service account, shared folder) ---------- */

const DRIVE_URL = /^\/api\/drive\/([A-Za-z0-9_-]{6,180})$/;

function gdrive(c: DriveConnection): Storage {
  const idOf = (url: string) => {
    const id = DRIVE_URL.exec(url)?.[1];
    return id && DRIVE_ID.test(id) ? id : null;
  };

  return {
    provider: "gdrive",
    videoLimit: LIMITS.videoBytesLarge,
    async createUpload(o) {
      const { uploadUrl, id } = await driveCreateUpload(c, {
        name: `${o.folder}-${o.name}`,
        contentType: o.contentType,
        size: o.size,
        origin: o.origin,
      });
      // Files are shown through the site itself (/api/drive/<id>): they stay private in Drive.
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
      const status = await checkDrive();
      if (status.ok) return { ok: true as const, account: status.account };
      return { ok: false as const, error: `${status.problem.kind}: ${status.problem.detail}` };
    },
  };
}

/* ---------- public API ---------- */

export async function getStorage(): Promise<Storage | null> {
  const direct = supabase() ?? r2();
  if (direct) return direct;
  const google = driveConnection();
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

export type GoogleState = "unconfigured" | "misconfigured" | "connected" | "failed";

export type StorageStatus = {
  provider: StorageProvider | null;
  ok: boolean;
  error?: string;
  /** Google service account email when Drive is the provider; Google account state otherwise */
  google: GoogleState;
  account?: string;
  /** truthful Arabic explanation of what is missing or broken */
  googleDetail?: string;
  /** direct link to the folder the app uses, when reachable */
  folderUrl?: string;
  sharedDrive?: boolean;
};

const KIND_TEXT: Record<string, string> = {
  missing: "مفاتيح Google غير مضافة",
  unreadable: "مفتاح الخدمة غير صالح",
  auth: "Google رفض المفتاح",
  folder: "المجلد غير متاح",
  drive: "القرص المشترك غير متاح",
  network: "تعذّر الاتصال بـ Google",
};

/** Live status for the dashboard: which storage is active and whether it answers. */
export async function storageStatus(): Promise<StorageStatus> {
  // if a direct provider (Supabase / R2) is configured it wins, as before
  const direct = supabase() ?? r2();
  if (direct) {
    try {
      const result = await direct.check();
      return { provider: direct.provider, google: "unconfigured", ...result };
    } catch (err) {
      return {
        provider: direct.provider,
        ok: false,
        google: "unconfigured",
        error: err instanceof Error ? err.message : "تعذّر الاتصال",
      };
    }
  }

  const hasKey = Boolean(process.env.GOOGLE_SERVICE_ACCOUNT?.trim() || process.env.GOOGLE_SERVICE_ACCOUNT_FILE?.trim());
  const parsed = parseDriveEnv(process.env);
  if (!parsed.connection) {
    const kind = parsed.problem?.kind ?? "missing";
    if (kind === "missing" && !hasKey) {
      return { provider: null, ok: false, google: "unconfigured" };
    }
    const label = kind === "missing" && hasKey ? "معرّف المجلد غير مضاف" : (KIND_TEXT[kind] ?? kind);
    return {
      provider: "gdrive",
      ok: false,
      google: "misconfigured",
      googleDetail: `${label}: ${parsed.problem?.detail ?? ""}`,
    };
  }

  const status = await checkDrive().catch((err: unknown) => ({
    ok: false as const,
    problem: { kind: "network" as const, detail: err instanceof Error ? err.message : "network error" },
  }));

  if (status.ok) {
    let folderUrl: string | undefined;
    try {
      const c = driveConnection();
      if (c) folderUrl = await driveFolderUrl(c);
    } catch {
      /* link is helpful, not essential */
    }
    return {
      provider: "gdrive",
      ok: true,
      google: "connected",
      account: status.account,
      folderUrl,
      sharedDrive: status.sharedDrive,
    };
  }

  const kind = status.problem.kind;
  return {
    provider: "gdrive",
    ok: false,
    google: "misconfigured",
    googleDetail: `${KIND_TEXT[kind] ?? kind}: ${status.problem.detail}`,
  };
}
