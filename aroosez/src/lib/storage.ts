import { AwsClient } from "aws4fetch";

/*
 * Object storage for uploaded files (photos, videos, drawings, sounds, backgrounds).
 *
 * Configure ONE provider through environment variables:
 *
 *   Supabase Storage
 *     SUPABASE_URL                 https://<project>.supabase.co
 *     SUPABASE_SERVICE_ROLE_KEY    service-role (secret) key — server side only
 *     SUPABASE_STORAGE_BUCKET      public bucket name (default: "media")
 *
 *   Cloudflare R2
 *     R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
 *     R2_PUBLIC_URL                public base URL of the bucket (r2.dev or custom domain)
 *
 * When configured, browsers upload straight to the bucket with a short-lived signed URL and the
 * database keeps only the public URL. Without configuration the site falls back to the database.
 */

export type StorageProvider = "supabase" | "r2";

type Supabase = { provider: "supabase"; base: string; key: string; bucket: string; publicBase: string };
type R2 = { provider: "r2"; endpoint: string; bucket: string; publicBase: string; client: AwsClient };

const trim = (value: string) => value.trim().replace(/\/+$/, "");

function config(): Supabase | R2 | null {
  const env = process.env;
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    const base = trim(env.SUPABASE_URL);
    const bucket = (env.SUPABASE_STORAGE_BUCKET || "media").trim();
    return {
      provider: "supabase",
      base,
      key: env.SUPABASE_SERVICE_ROLE_KEY.trim(),
      bucket,
      publicBase: `${base}/storage/v1/object/public/${bucket}`,
    };
  }
  if (env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET && env.R2_PUBLIC_URL) {
    return {
      provider: "r2",
      endpoint: `https://${env.R2_ACCOUNT_ID.trim()}.r2.cloudflarestorage.com`,
      bucket: env.R2_BUCKET.trim(),
      publicBase: trim(env.R2_PUBLIC_URL),
      client: new AwsClient({
        accessKeyId: env.R2_ACCESS_KEY_ID.trim(),
        secretAccessKey: env.R2_SECRET_ACCESS_KEY.trim(),
        service: "s3",
        region: "auto",
      }),
    };
  }
  return null;
}

const supabaseAuth = (c: Supabase) => ({ apikey: c.key, Authorization: `Bearer ${c.key}` });
const timeout = () => AbortSignal.timeout(15000);

export function storageProvider(): StorageProvider | null {
  return config()?.provider ?? null;
}

export function publicUrl(key: string): string {
  const c = config();
  if (!c) throw new Error("Storage is not configured");
  return `${c.publicBase}/${key}`;
}

/** The object key when the URL points into our bucket, otherwise null. */
export function storageKeyFromUrl(url: string): string | null {
  const c = config();
  if (!c || !url.startsWith(`${c.publicBase}/`)) return null;
  const key = url.slice(c.publicBase.length + 1);
  return /^[a-z0-9][a-z0-9/_.-]{2,200}$/i.test(key) && !key.includes("..") ? key : null;
}

/** A short-lived URL the browser can PUT the file to, plus the public URL it will have. */
export async function createUpload(
  key: string,
  contentType: string,
): Promise<{ uploadUrl: string; headers: Record<string, string>; publicUrl: string }> {
  const c = config();
  if (!c) throw new Error("Storage is not configured");

  if (c.provider === "supabase") {
    const res = await fetch(`${c.base}/storage/v1/object/upload/sign/${c.bucket}/${key}`, {
      method: "POST",
      headers: supabaseAuth(c),
      signal: timeout(),
    });
    const body = (await res.json().catch(() => null)) as { url?: string; message?: string } | null;
    if (!res.ok || !body?.url) throw new Error(body?.message ?? `Supabase sign failed (${res.status})`);
    return {
      uploadUrl: `${c.base}/storage/v1${body.url}`,
      headers: { "Content-Type": contentType },
      publicUrl: `${c.publicBase}/${key}`,
    };
  }

  const signed = await c.client.sign(
    new Request(`${c.endpoint}/${c.bucket}/${key}?X-Amz-Expires=900`, {
      method: "PUT",
      headers: { "Content-Type": contentType },
    }),
    { aws: { signQuery: true, allHeaders: true } },
  );
  return {
    uploadUrl: signed.url,
    headers: { "Content-Type": contentType },
    publicUrl: `${c.publicBase}/${key}`,
  };
}

/** Size and type of a stored object, or null when it does not exist. */
export async function headObject(key: string): Promise<{ size: number; contentType: string } | null> {
  const c = config();
  if (!c) return null;
  const res =
    c.provider === "supabase"
      ? await fetch(`${c.base}/storage/v1/object/${c.bucket}/${key}`, {
          method: "HEAD",
          headers: supabaseAuth(c),
          signal: timeout(),
        })
      : await c.client.fetch(`${c.endpoint}/${c.bucket}/${key}`, { method: "HEAD", signal: timeout() });
  if (!res.ok) return null;
  return {
    size: Number(res.headers.get("content-length") ?? 0),
    contentType: (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(),
  };
}

/** Server-side upload (used for the dashboard's sounds and backgrounds). Returns the public URL. */
export async function putObject(key: string, data: Buffer, contentType: string): Promise<string> {
  const c = config();
  if (!c) throw new Error("Storage is not configured");
  const body = new Uint8Array(data);
  const res =
    c.provider === "supabase"
      ? await fetch(`${c.base}/storage/v1/object/${c.bucket}/${key}`, {
          method: "POST",
          headers: { ...supabaseAuth(c), "Content-Type": contentType, "x-upsert": "true" },
          body,
          signal: AbortSignal.timeout(60000),
        })
      : await c.client.fetch(`${c.endpoint}/${c.bucket}/${key}`, {
          method: "PUT",
          headers: { "Content-Type": contentType },
          body,
          signal: AbortSignal.timeout(60000),
        });
  if (!res.ok) throw new Error(`Storage upload failed (${res.status})`);
  return `${c.publicBase}/${key}`;
}

export async function deleteObject(key: string): Promise<void> {
  const c = config();
  if (!c) return;
  if (c.provider === "supabase") {
    await fetch(`${c.base}/storage/v1/object/${c.bucket}/${key}`, {
      method: "DELETE",
      headers: supabaseAuth(c),
      signal: timeout(),
    });
  } else {
    await c.client.fetch(`${c.endpoint}/${c.bucket}/${key}`, { method: "DELETE", signal: timeout() });
  }
}

/** Removes a file by its public URL if it lives in our bucket. Never throws. */
export async function deleteByUrl(url: string | null | undefined): Promise<void> {
  if (!url) return;
  const key = storageKeyFromUrl(url);
  if (!key) return;
  try {
    await deleteObject(key);
  } catch (err) {
    console.error("storage delete failed", err);
  }
}

export type StorageStatus = { provider: StorageProvider | null; ok: boolean; error?: string };

/** Live check shown in the dashboard: are the keys present and does the bucket answer? */
export async function checkStorage(): Promise<StorageStatus> {
  const c = config();
  if (!c) return { provider: null, ok: false };
  try {
    if (c.provider === "supabase") {
      const res = await fetch(`${c.base}/storage/v1/bucket/${c.bucket}`, {
        headers: supabaseAuth(c),
        signal: AbortSignal.timeout(6000),
      });
      const body = (await res.json().catch(() => null)) as { public?: boolean; message?: string } | null;
      if (!res.ok) return { provider: c.provider, ok: false, error: body?.message ?? `HTTP ${res.status}` };
      if (body?.public === false) {
        return { provider: c.provider, ok: false, error: "الحاوية (bucket) ليست عامة، فلن تظهر الملفات للزوار." };
      }
      return { provider: c.provider, ok: true };
    }
    const res = await c.client.fetch(`${c.endpoint}/${c.bucket}?list-type=2&max-keys=1`, {
      signal: AbortSignal.timeout(6000),
    });
    return res.ok ? { provider: c.provider, ok: true } : { provider: c.provider, ok: false, error: `HTTP ${res.status}` };
  } catch (err) {
    return { provider: c.provider, ok: false, error: err instanceof Error ? err.message : "تعذّر الاتصال" };
  }
}
