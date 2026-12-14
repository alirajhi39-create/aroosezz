import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { initiatives } from "@/db/schema";
import { SCHOOL_SLUG, type SiteSecrets } from "@/lib/shared";

/*
 * Google Drive as file storage.
 *
 * Environment:
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   OAuth client (type "Web application")
 *   GOOGLE_REFRESH_TOKEN                     optional — otherwise the dashboard's
 *                                            "ربط Google Drive" button stores one in the database
 *
 * The app asks only for the `drive.file` scope: it can see nothing in the account except the
 * folder and files it creates itself.
 */

const env = process.env;
const API = (env.GOOGLE_API_BASE_URL || "https://www.googleapis.com").replace(/\/+$/, "");
const TOKEN_URL = env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
const AUTH_URL = env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth";
const REVOKE_URL = env.GOOGLE_REVOKE_URL || "https://oauth2.googleapis.com/revoke";

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const DRIVE_FOLDER_NAME = "يا مال العز - ملفات الموقع";
export const DRIVE_ID = /^[A-Za-z0-9_-]{10,120}$/;

const FORM = { "Content-Type": "application/x-www-form-urlencoded" };
const JSON_TYPE = { "Content-Type": "application/json; charset=UTF-8" };

/* ---------- secrets kept in the database (never sent to browsers) ---------- */

let secretsCache: { at: number; value: SiteSecrets } | null = null;

async function readSecrets(fresh = false): Promise<SiteSecrets> {
  if (!fresh && secretsCache && Date.now() - secretsCache.at < 30_000) return secretsCache.value;
  const rows = await db
    .select({ secrets: initiatives.secrets })
    .from(initiatives)
    .where(eq(initiatives.slug, SCHOOL_SLUG))
    .limit(1);
  const value = rows[0]?.secrets ?? {};
  secretsCache = { at: Date.now(), value };
  return value;
}

async function patchSecrets(patch: { [K in keyof SiteSecrets]?: SiteSecrets[K] | undefined }) {
  const next: SiteSecrets = { ...(await readSecrets(true)) };
  for (const key of Object.keys(patch) as (keyof SiteSecrets)[]) {
    const value = patch[key];
    if (value === undefined) delete next[key];
    else (next as Record<string, unknown>)[key] = value;
  }
  await db.update(initiatives).set({ secrets: next }).where(eq(initiatives.slug, SCHOOL_SLUG));
  secretsCache = { at: Date.now(), value: next };
}

/* ---------- connection ---------- */

export type GoogleConnection = {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  folderId?: string;
  email?: string;
  /** true when the refresh token comes from the environment rather than the dashboard */
  fromEnv: boolean;
};

export function googleClient(): { id: string; secret: string } | null {
  const id = env.GOOGLE_CLIENT_ID?.trim();
  const secret = env.GOOGLE_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

export async function googleConnection(): Promise<GoogleConnection | null> {
  const client = googleClient();
  if (!client) return null;
  const secrets = await readSecrets();
  const fromEnv = env.GOOGLE_REFRESH_TOKEN?.trim();
  const refreshToken = fromEnv || secrets.googleRefreshToken;
  if (!refreshToken) return null;
  return {
    clientId: client.id,
    clientSecret: client.secret,
    refreshToken,
    folderId: secrets.googleFolderId,
    email: secrets.googleEmail,
    fromEnv: Boolean(fromEnv),
  };
}

let tokenCache: { key: string; token: string; exp: number } | null = null;

async function accessToken(c: GoogleConnection): Promise<string> {
  if (tokenCache && tokenCache.key === c.refreshToken && tokenCache.exp > Date.now() + 60_000) {
    return tokenCache.token;
  }
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: FORM,
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: c.refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as
    | { access_token?: string; expires_in?: number; error?: string; error_description?: string }
    | null;
  if (!res.ok || !body?.access_token) {
    throw new Error(body?.error_description ?? body?.error ?? `Google token error ${res.status}`);
  }
  tokenCache = { key: c.refreshToken, token: body.access_token, exp: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

async function drive(c: GoogleConnection, path: string, init: RequestInit = {}, timeoutMs = 15_000) {
  const token = await accessToken(c);
  return fetch(`${API}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/* ---------- the app's own folder ---------- */

async function folderId(c: GoogleConnection): Promise<string> {
  if (c.folderId) return c.folderId;
  const q = `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const list = await drive(c, `/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive&pageSize=1`);
  let id = ((await list.json().catch(() => null)) as { files?: { id?: string }[] } | null)?.files?.[0]?.id;
  if (!id) {
    const created = await drive(c, "/drive/v3/files?fields=id", {
      method: "POST",
      headers: JSON_TYPE,
      body: JSON.stringify({ name: DRIVE_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
    });
    id = ((await created.json().catch(() => null)) as { id?: string } | null)?.id;
    if (!created.ok || !id) throw new Error(`تعذّر إنشاء مجلد الملفات في Google Drive (${created.status})`);
  }
  await patchSecrets({ googleFolderId: id });
  c.folderId = id;
  return id;
}

/* ---------- files ---------- */

/**
 * Starts a resumable upload session. The browser then PUTs the bytes straight to the returned
 * URL — the session URL is the only credential it gets, and it can upload this one file only.
 * `origin` must be the site's origin: Google ties the session's CORS headers to it.
 */
export async function driveCreateUpload(
  c: GoogleConnection,
  o: { name: string; contentType: string; size: number; origin: string },
  retry = true,
): Promise<{ uploadUrl: string; id: string }> {
  const folder = await folderId(c);
  const ids = await drive(c, "/drive/v3/files/generateIds?count=1&space=drive&type=files");
  const id = ((await ids.json().catch(() => null)) as { ids?: string[] } | null)?.ids?.[0];
  if (!ids.ok || !id) throw new Error(`Drive generateIds failed (${ids.status})`);

  const res = await drive(c, "/upload/drive/v3/files?uploadType=resumable", {
    method: "POST",
    headers: {
      ...JSON_TYPE,
      "X-Upload-Content-Type": o.contentType,
      "X-Upload-Content-Length": String(o.size),
      Origin: o.origin,
    },
    body: JSON.stringify({ id, name: o.name, parents: [folder], mimeType: o.contentType }),
  });
  const uploadUrl = res.headers.get("location");
  if (res.status === 404 && retry) {
    // the folder was removed from Drive: forget it and create a new one
    await patchSecrets({ googleFolderId: undefined });
    c.folderId = undefined;
    return driveCreateUpload(c, o, false);
  }
  if (!res.ok || !uploadUrl) {
    throw new Error(`Drive upload session failed (${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
  }
  return { uploadUrl, id };
}

export type DriveMeta = { id: string; name: string; size: number; mimeType: string };

const metaCache = new Map<string, { at: number; meta: DriveMeta }>();

/** Metadata of a file in the app's folder; null when missing, trashed, or outside that folder. */
export async function driveMeta(c: GoogleConnection, id: string, fresh = false): Promise<DriveMeta | null> {
  const cached = metaCache.get(id);
  if (!fresh && cached && Date.now() - cached.at < 10 * 60_000) return cached.meta;
  const res = await drive(c, `/drive/v3/files/${id}?fields=id,name,size,mimeType,parents,trashed`);
  if (!res.ok) return null;
  const file = (await res.json().catch(() => null)) as
    | { name?: string; size?: string; mimeType?: string; parents?: string[]; trashed?: boolean }
    | null;
  const folder = await folderId(c);
  if (!file || file.trashed || !Array.isArray(file.parents) || !file.parents.includes(folder)) return null;
  const meta: DriveMeta = {
    id,
    name: file.name ?? "",
    size: Number(file.size ?? 0),
    mimeType: (file.mimeType ?? "").toLowerCase(),
  };
  if (metaCache.size > 3000) metaCache.clear();
  metaCache.set(id, { at: Date.now(), meta });
  return meta;
}

export function driveDownload(c: GoogleConnection, id: string, range?: string) {
  return drive(c, `/drive/v3/files/${id}?alt=media`, range ? { headers: { Range: range } } : {}, 60_000);
}

export async function driveDelete(c: GoogleConnection, id: string) {
  metaCache.delete(id);
  await drive(c, `/drive/v3/files/${id}`, { method: "DELETE" });
}

export async function driveAbout(c: GoogleConnection): Promise<{ email?: string }> {
  const res = await drive(c, "/drive/v3/about?fields=user(emailAddress)", {}, 8_000);
  const body = (await res.json().catch(() => null)) as
    | { user?: { emailAddress?: string }; error?: { message?: string } }
    | null;
  if (!res.ok) throw new Error(body?.error?.message ?? `Google Drive error ${res.status}`);
  return { email: body?.user?.emailAddress };
}

/* ---------- connecting an account from the dashboard ---------- */

export class GoogleAuthError extends Error {
  constructor(
    public reason: "state" | "exchange" | "norefresh" | "config",
    public origin: string,
  ) {
    super(reason);
  }
}

/** Step 1: where to send the supervisor so they can approve access to their Drive. */
export async function googleAuthUrl(origin: string): Promise<string> {
  const client = googleClient();
  if (!client) throw new GoogleAuthError("config", origin);
  const state = randomBytes(24).toString("base64url");
  const redirect = `${origin}/api/google/callback`;
  await patchSecrets({ oauthState: state, oauthStateExp: Date.now() + 10 * 60_000, oauthRedirect: redirect });
  const query = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirect,
    response_type: "code",
    scope: DRIVE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${AUTH_URL}?${query}`;
}

/** Step 2 (callback): trade the code for a long-lived refresh token and remember it. */
export async function completeGoogleAuth(code: string, state: string): Promise<{ origin: string }> {
  const client = googleClient();
  const secrets = await readSecrets(true);
  const origin = secrets.oauthRedirect ? new URL(secrets.oauthRedirect).origin : "";
  if (!client) throw new GoogleAuthError("config", origin);
  if (
    !code ||
    !state ||
    !secrets.oauthState ||
    !secrets.oauthRedirect ||
    secrets.oauthState !== state ||
    (secrets.oauthStateExp ?? 0) < Date.now()
  ) {
    throw new GoogleAuthError("state", origin);
  }

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: FORM,
    body: new URLSearchParams({
      code,
      client_id: client.id,
      client_secret: client.secret,
      redirect_uri: secrets.oauthRedirect,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as
    | { access_token?: string; refresh_token?: string; expires_in?: number }
    | null;
  if (!res.ok || !body?.access_token) throw new GoogleAuthError("exchange", origin);
  if (!body.refresh_token) throw new GoogleAuthError("norefresh", origin);

  tokenCache = { key: body.refresh_token, token: body.access_token, exp: Date.now() + (body.expires_in ?? 3600) * 1000 };
  let email: string | undefined;
  try {
    email = (
      await driveAbout({
        clientId: client.id,
        clientSecret: client.secret,
        refreshToken: body.refresh_token,
        fromEnv: false,
      })
    ).email;
  } catch {
    email = undefined;
  }

  await patchSecrets({
    googleRefreshToken: body.refresh_token,
    googleEmail: email,
    googleFolderId: undefined,
    oauthState: undefined,
    oauthStateExp: undefined,
    oauthRedirect: undefined,
  });
  metaCache.clear();
  return { origin };
}

/** Forget the connected account. Files already in Drive stay there. */
export async function disconnectGoogle(): Promise<void> {
  const secrets = await readSecrets(true);
  if (secrets.googleRefreshToken) {
    await fetch(`${REVOKE_URL}?token=${encodeURIComponent(secrets.googleRefreshToken)}`, {
      method: "POST",
      headers: FORM,
      signal: AbortSignal.timeout(8_000),
    }).catch(() => undefined);
  }
  await patchSecrets({ googleRefreshToken: undefined, googleEmail: undefined, googleFolderId: undefined });
  tokenCache = null;
  metaCache.clear();
}
