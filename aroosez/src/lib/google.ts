import {
  ACCESS_TOKEN_URL,
  DRIVE_API,
  DRIVE_FOLDER_NAME,
  DRIVE_ID,
  DRIVE_SCOPE,
  type DriveEnv,
} from "@/lib/google-config";

/*
 * Google Drive storage via an OAuth 2.0 refresh token of a personal Google account — a one-time
 * consent, then the site keeps working silently. The three variables:
 *
 *   GOOGLE_CLIENT_ID      OAuth client (Google Cloud → Credentials → OAuth client ID, Web application)
 *   GOOGLE_CLIENT_SECRET  its secret
 *   GOOGLE_REFRESH_TOKEN  obtained once via scripts/google-refresh-token.mjs
 *
 * The app uses the narrow `drive.file` scope: it can only see files and folders it created itself.
 * It creates (or re-finds) one folder — "يا مال العز - ملفات الموقع" — and stores everything inside.
 * Files stay private to the account; the site serves them to visitors through /api/drive/<id>.
 */

const FORM = { "Content-Type": "application/x-www-form-urlencoded" };
const JSON_TYPE = { "Content-Type": "application/json; charset=UTF-8" };

export type DriveConnection = {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  /** optional pre-created folder (must have been created by the app, otherwise ignored) */
  folderId: string;
};

export type DriveKind = "missing" | "unreadable" | "auth" | "folder" | "network";
export type DriveProblem = { kind: DriveKind; detail: string };
export type DriveState = { connection: DriveConnection | null; problem: DriveProblem | null };
export type DriveStatus =
  | { ok: true; account: string; folderId: string; sharedDrive: boolean }
  | { ok: false; problem: DriveProblem };

class DriveError extends Error {
  constructor(
    public status: number,
    public reason: string,
  ) {
    super(reason);
  }
}

/* ---------- reading the environment ---------- */

const unquote = (value: string) => {
  const v = value.trim();
  return v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
    ? v.slice(1, -1)
    : v;
};

const mask = (value: string) => (value.length <= 8 ? "***" : `${value.slice(0, 6)}…${value.slice(-4)}`);

/** Parses env into a connection or a precise problem. Pure, safe anywhere. */
export function parseDriveEnv(env: DriveEnv): DriveState {
  const clientId = unquote(env.GOOGLE_CLIENT_ID ?? "");
  const clientSecret = unquote(env.GOOGLE_CLIENT_SECRET ?? "");
  const refreshToken = unquote(env.GOOGLE_REFRESH_TOKEN ?? "");
  const folderId = unquote(env.GOOGLE_DRIVE_FOLDER_ID ?? "");

  if (!clientId && !clientSecret && !refreshToken) {
    return { connection: null, problem: { kind: "missing", detail: "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN are not set" } };
  }
  const missing: string[] = [];
  if (!clientId) missing.push("GOOGLE_CLIENT_ID");
  if (!clientSecret) missing.push("GOOGLE_CLIENT_SECRET");
  if (!refreshToken) missing.push("GOOGLE_REFRESH_TOKEN");
  if (missing.length) {
    return { connection: null, problem: { kind: "missing", detail: `${missing.join(" and ")} are not set` } };
  }
  if (!/^\d+-?[A-Za-z0-9_-]*\.apps\.googleusercontent\.com$/.test(clientId)) {
    return {
      connection: null,
      problem: { kind: "unreadable", detail: `GOOGLE_CLIENT_ID لا يشبه معرف OAuth (${mask(clientId)}).` },
    };
  }
  if (folderId && !DRIVE_ID.test(folderId)) {
    return { connection: null, problem: { kind: "folder", detail: "GOOGLE_DRIVE_FOLDER_ID does not look like a Drive id." } };
  }
  return { connection: { clientId, clientSecret, refreshToken, folderId }, problem: null };
}

export function driveConnection(): DriveConnection | null {
  return parseDriveEnv(process.env).connection;
}

/* ---------- access token (refresh token grant, cached) ---------- */

let cache: { key: string; token: string; exp: number } | null = null;

async function accessToken(c: DriveConnection, fresh = false): Promise<string> {
  const key = c.refreshToken;
  if (!fresh && cache && cache.key === key && cache.exp > Date.now() + 60_000) return cache.token;
  const res = await fetch(ACCESS_TOKEN_URL, {
    method: "POST",
    headers: FORM,
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: c.refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => null)) as
    | { access_token?: string; expires_in?: number; error?: string; error_description?: string }
    | null;
  if (!res.ok || !body?.access_token) {
    throw new DriveError(res.status, body?.error_description ?? body?.error ?? `HTTP ${res.status}`);
  }
  cache = { key, token: body.access_token, exp: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

async function drive(
  c: DriveConnection,
  path: string,
  init: RequestInit = {},
  timeoutMs = 15_000,
  freshToken = false,
) {
  if (freshToken) cache = null;
  return fetch(`${DRIVE_API}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${await accessToken(c, freshToken)}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

const reason = async (res: Response): Promise<string> => {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } | string } | null;
  const error = body?.error;
  return typeof error === "string" ? `${error} (HTTP ${res.status})` : error?.message ?? `HTTP ${res.status}`;
};

/* ---------- the folder the app may use (it is created and owned by the app itself) ---------- */

let appFolder: { refreshToken: string; id: string } | null = null;

async function targetFolder(c: DriveConnection): Promise<string> {
  // explicit folder wins, but only if the app can actually use it; foreign folders are skipped
  if (c.folderId) {
    const res = await drive(
      c,
      `/drive/v3/files/${encodeURIComponent(c.folderId)}?fields=id,name,mimeType,trashed&supportsAllDrives=true`,
    );
    if (res.ok) {
      const meta = (await res.json().catch(() => null)) as { mimeType?: string; trashed?: boolean } | null;
      if (meta?.mimeType === "application/vnd.google-apps.folder" && !meta.trashed) return c.folderId;
    }
  }
  if (appFolder && appFolder.refreshToken === c.refreshToken) return appFolder.id;

  const q = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
  );
  const list = await drive(c, `/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1&spaces=drive&supportsAllDrives=true`);
  let id = ((await list.json().catch(() => null)) as { files?: { id?: string }[] } | null)?.files?.[0]?.id;
  if (!id) {
    const created = await drive(c, "/drive/v3/files?fields=id", {
      method: "POST",
      headers: JSON_TYPE,
      body: JSON.stringify({ name: DRIVE_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
    });
    const body = (await created.json().catch(() => null)) as { id?: string } | null;
    id = body?.id;
    if (!created.ok || !id) throw new DriveError(created.status, await reason(created));
  }
  appFolder = { refreshToken: c.refreshToken, id };
  return id;
}

/** Link to the folder the app uses — shown in the dashboard. */
export async function driveFolderUrl(c: DriveConnection): Promise<string> {
  try {
    return `https://drive.google.com/drive/folders/${await targetFolder(c)}`;
  } catch {
    return "";
  }
}

/* ---------- files ---------- */

/** Starts a one-shot upload session; the browser then PUTs the bytes straight to the returned URL. */
export async function driveCreateUpload(
  c: DriveConnection,
  o: { name: string; contentType: string; size: number; origin: string },
): Promise<{ uploadUrl: string; id: string }> {
  const folder = await targetFolder(c);
  const ids = await drive(c, "/drive/v3/files/generateIds?count=1&space=drive&type=files");
  const id = ((await ids.json().catch(() => null)) as { ids?: string[] } | null)?.ids?.[0];
  if (!ids.ok || !id) throw new DriveError(ids.status, await reason(ids));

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
  if (!res.ok || !uploadUrl) throw new DriveError(res.status, await reason(res));
  return { uploadUrl, id };
}

export type DriveMeta = { id: string; name: string; size: number; mimeType: string };

const metaCache = new Map<string, { at: number; meta: DriveMeta }>();

/** Metadata of a file the app itself created; null when missing, trashed, or in someone else's folder. */
export async function driveMeta(c: DriveConnection, id: string, fresh = false): Promise<DriveMeta | null> {
  const cached = metaCache.get(id);
  if (!fresh && cached && Date.now() - cached.at < 5 * 60_000) return cached.meta;
  const res = await drive(c, `/drive/v3/files/${id}?fields=id,name,size,mimeType,parents,trashed`);
  if (!res.ok) return null;
  const file = (await res.json().catch(() => null)) as
    | { name?: string; size?: string; mimeType?: string; parents?: string[]; trashed?: boolean }
    | null;
  let folder: string;
  try {
    folder = await targetFolder(c);
  } catch {
    return null;
  }
  if (!file || file.trashed || !Array.isArray(file.parents) || !file.parents.includes(folder)) return null;
  const meta = {
    id,
    name: file.name ?? "",
    size: Number(file.size ?? 0),
    mimeType: (file.mimeType ?? "").toLowerCase(),
  };
  if (metaCache.size > 3000) metaCache.clear();
  metaCache.set(id, { at: Date.now(), meta });
  return meta;
}

export function driveDownload(c: DriveConnection, id: string, range?: string) {
  return drive(c, `/drive/v3/files/${id}?alt=media`, range ? { headers: { Range: range } } : {}, 60_000);
}

export async function driveDelete(c: DriveConnection, id: string) {
  metaCache.delete(id);
  await drive(c, `/drive/v3/files/${id}`, { method: "DELETE" });
}

/* ---------- the two Google calls the setup needs ---------- */

/** Full check: keys exist, Google accepts them, the app's folder is usable. */
export async function checkDrive(): Promise<DriveStatus> {
  const { connection, problem } = parseDriveEnv(process.env);
  if (!connection) return { ok: false, problem: problem ?? { kind: "missing", detail: "" } };

  let account: string;
  try {
    const res = await drive(connection, "/drive/v3/about?fields=user(emailAddress)", {}, 10_000, true);
    const body = (await res.json().catch(() => null)) as { user?: { emailAddress?: string } } | null;
    if (res.status === 401 || res.status === 400) {
      return {
        ok: false,
        problem: {
          kind: "auth",
          detail: `${res.status === 401 ? "unauthorized_client" : "invalid_grant"} (HTTP ${res.status}) — مفتاح GOOGLE_REFRESH_TOKEN غير صالح أو أُلغي، أنشئه من جديد بأداة scripts/google-refresh-token.mjs`,
        },
      };
    }
    if (!res.ok) return { ok: false, problem: { kind: "network", detail: `HTTP ${res.status}` } };
    account = body?.user?.emailAddress ?? "الحساب";
  } catch (err) {
    const api = err instanceof DriveError ? err : null;
    return {
      ok: false,
      problem: {
        kind: api && (api.status === 401 || api.status === 400 || api.status === 403) ? "auth" : "network",
        detail: api ? api.reason : err instanceof Error ? err.message : "network error",
      },
    };
  }

  try {
    const folder = await targetFolder(connection);
    return { ok: true, account, folderId: folder, sharedDrive: false };
  } catch (err) {
    const api = err instanceof DriveError ? err : null;
    return {
      ok: false,
      problem: {
        kind: "folder",
        detail: api ? api.reason : err instanceof Error ? err.message : "تعذّر إنشاء أو فتح مجلد المشروع في Drive",
      },
    };
  }
}
