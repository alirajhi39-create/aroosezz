import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  ACCESS_TOKEN_URL,
  DRIVE_API,
  DRIVE_FOLDER_NAME,
  DRIVE_SCOPE,
  type DriveEnv,
} from "@/lib/google-config";

/*
 * Google Drive as file storage, connected with a service account — two variables, like any key.
 *
 *   GOOGLE_SERVICE_ACCOUNT     the service-account key JSON (from Google Cloud → Credentials)
 *   GOOGLE_DRIVE_FOLDER_ID     a folder in YOUR Drive, shared with the service account's email
 *
 * A service account has no storage of its own on a personal account, so the school shares one
 * folder with it (about a minute, once). On a Google Workspace shared drive you may give the
 * shared drive's id as GOOGLE_DRIVE_ID instead — the app then creates its own folder there.
 *
 * The app asks only for `drive.file`: it can list and open nothing except files and folders it
 * created itself, plus the shared folder.
 */

const FORM = { "Content-Type": "application/x-www-form-urlencoded" };
const JSON_TYPE = { "Content-Type": "application/json; charset=UTF-8" };

export type DriveConnection = {
  email: string;
  privateKey: string;
  /** folder in the school's Drive shared with the service account */
  folderId: string;
  /** Workspace shared drive id; the app keeps its own folder inside it */
  driveId: string;
};

export type DriveKind = "missing" | "unreadable" | "auth" | "folder" | "drive" | "network";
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

/** Whatever newlines/escapes the hosting panel stored, turn it back into real JSON. */
function decodeJson(raw: string): { text?: string; error?: string } {
  const starters = [raw, unquote(raw)];
  const trimmed = raw.trim();
  if (/^[A-Za-z0-9+/=+\s]+$/.test(trimmed) && trimmed.length > 100) {
    try {
      starters.push(Buffer.from(trimmed, "base64").toString("utf8"));
    } catch {
      /* not base64 */
    }
  }
  for (const candidate of starters) {
    for (const attempt of [candidate, candidate.replace(/\\n/g, "\n"), candidate.replace(/\\r\\n/g, "\n")]) {
      const text = attempt.trim();
      if (!text) continue;
      try {
        JSON.parse(text);
        return { text };
      } catch {
        /* try the next variant */
      }
    }
  }
  return { error: "تعذّر قراءة المفتاح: ليست صيغة JSON صالحة. انسخه كما هو من Google Cloud (يبدأ بـ { وينتهي بـ })." };
}

const readFile = (file: string) => {
  try {
    return fs.readFileSync(path.isAbsolute(file) ? file : path.join(process.cwd(), file), "utf8");
  } catch {
    return "";
  }
};

/** Parses env into a connection or a precise problem. Pure, safe anywhere. */
export function parseDriveEnv(env: DriveEnv): DriveState {
  const inline = env.GOOGLE_SERVICE_ACCOUNT?.trim();
  const file = env.GOOGLE_SERVICE_ACCOUNT_FILE?.trim();
  const folderId = unquote(env.GOOGLE_DRIVE_FOLDER_ID ?? "");
  const driveId = unquote(env.GOOGLE_DRIVE_ID ?? "");

  if (!inline && !file) {
    return { connection: null, problem: { kind: "missing", detail: "GOOGLE_SERVICE_ACCOUNT is not set" } };
  }
  // a shared drive can host the folder; nothing else is required
  if (!folderId && !driveId) {
    return {
      connection: null,
      problem: {
        kind: "missing",
        detail: "GOOGLE_DRIVE_FOLDER_ID is not set (a folder in your Drive, shared with the service account)",
      },
    };
  }
  if (folderId && !/^[A-Za-z0-9_-]{6,180}$/.test(folderId)) {
    return { connection: null, problem: { kind: "missing", detail: "GOOGLE_DRIVE_FOLDER_ID does not look like a Drive id." } };
  }

  const raw = inline || readFile(file!);
  if (!raw.trim()) {
    return { connection: null, problem: { kind: "unreadable", detail: "تعذّر فتح ملف مفتاح الخدمة." } };
  }
  const decoded = decodeJson(raw);
  if (!decoded.text) return { connection: null, problem: { kind: "unreadable", detail: decoded.error ?? "" } };

  let parsed: { client_email?: unknown; private_key?: unknown };
  try {
    parsed = JSON.parse(decoded.text) as { client_email?: unknown; private_key?: unknown };
  } catch {
    return { connection: null, problem: { kind: "unreadable", detail: "تعذّر قراءة المفتاح: ليست صيغة JSON صالحة." } };
  }
  const email = typeof parsed.client_email === "string" ? parsed.client_email.trim() : "";
  const privateKey =
    typeof parsed.private_key === "string" ? unquote(parsed.private_key).replace(/\\n/g, "\n").replace(/\r\n/g, "\n").trim() : "";

  if (!/^[^@\s]+@[^@\s]+$/.test(email)) {
    return { connection: null, problem: { kind: "unreadable", detail: "المفتاح لا يحتوي client_email." } };
  }
  if (!privateKey.includes("BEGIN PRIVATE KEY")) {
    return { connection: null, problem: { kind: "unreadable", detail: "المفتاح لا يحتوي private_key." } };
  }
  return { connection: { email, privateKey, folderId, driveId }, problem: null };
}

export function driveConnection(): DriveConnection | null {
  return parseDriveEnv(process.env).connection;
}

/* ---------- access token (JWT bearer, cached) ---------- */

const b64url = (input: string | Buffer) =>
  Buffer.from(input).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

function signJwt(c: DriveConnection): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({ iss: c.email, scope: DRIVE_SCOPE, aud: ACCESS_TOKEN_URL, iat: now, exp: now + 3600 }),
  );
  const signature = crypto.sign("sha256", Buffer.from(`${header}.${claims}`), { key: c.privateKey });
  return `${header}.${claims}.${b64url(signature)}`;
}

let cache: { email: string; token: string; exp: number } | null = null;

async function token(c: DriveConnection): Promise<string> {
  if (cache && cache.email === c.email && cache.exp > Date.now() + 60_000) return cache.token;
  const res = await fetch(ACCESS_TOKEN_URL, {
    method: "POST",
    headers: FORM,
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signJwt(c) }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => null)) as
    | { access_token?: string; expires_in?: number; error?: string; error_description?: string }
    | null;
  if (!res.ok || !body?.access_token) {
    throw new DriveError(res.status, body?.error_description ?? body?.error ?? `HTTP ${res.status}`);
  }
  cache = { email: c.email, token: body.access_token, exp: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

const drivesParam = (c: DriveConnection) =>
  c.driveId ? "supportsAllDrives=true&includeItemsFromAllDrives=true" : "supportsAllDrives=true";

async function drive(c: DriveConnection, path: string, init: RequestInit = {}, timeoutMs = 15_000, freshToken = false) {
  if (freshToken) cache = null;
  const res = await fetch(`${DRIVE_API}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${await token(c)}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  return res;
}

const reason = async (res: Response): Promise<string> => {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } | string } | null;
  const error = body?.error;
  return typeof error === "string" ? `${error} (HTTP ${res.status})` : error?.message ?? `HTTP ${res.status}`;
};

/* ---------- the folder the app may use ---------- */

let appFolder: { key: string; id: string } | null = null;

async function targetFolder(c: DriveConnection): Promise<string> {
  if (c.folderId) return c.folderId;
  if (appFolder && appFolder.key === c.driveId) return appFolder.id;

  const q = encodeURIComponent(`name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false and '${c.driveId}' in parents`);
  const list = await drive(
    c,
    `/drive/v3/files?q=${q}&fields=files(id)&pageSize=1&driveId=${encodeURIComponent(c.driveId)}&corpora=drive&supportsAllDrives=true&includeItemsFromAllDrives=true`,
  );
  let id = ((await list.json().catch(() => null)) as { files?: { id?: string }[] } | null)?.files?.[0]?.id;
  if (!id) {
    const created = await drive(c, "/drive/v3/files?fields=id&supportsAllDrives=true", {
      method: "POST",
      headers: JSON_TYPE,
      body: JSON.stringify({ name: DRIVE_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder", parents: [c.driveId] }),
    });
    const body = (await created.json().catch(() => null)) as { id?: string } | null;
    id = body?.id;
    if (!created.ok || !id) throw new DriveError(created.status, await reason(created));
  }
  appFolder = { key: c.driveId, id };
  return id;
}

/** Link to the folder the app is allowed to use — shown in the dashboard. */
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

  const res = await drive(c, `/upload/drive/v3/files?uploadType=resumable&${drivesParam(c)}`, {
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

/** Metadata of a file inside the app's folder; null when it is missing, trashed, or somewhere else. */
export async function driveMeta(c: DriveConnection, id: string, fresh = false): Promise<DriveMeta | null> {
  const cached = metaCache.get(id);
  if (!fresh && cached && Date.now() - cached.at < 5 * 60_000) return cached.meta;
  const res = await drive(c, `/drive/v3/files/${id}?fields=id,name,size,mimeType,parents,trashed&${drivesParam(c)}`);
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
  return drive(
    c,
    `/drive/v3/files/${id}?alt=media&${drivesParam(c)}`,
    range ? { headers: { Range: range } } : {},
    60_000,
  );
}

export async function driveDelete(c: DriveConnection, id: string) {
  metaCache.delete(id);
  await drive(c, `/drive/v3/files/${id}?${drivesParam(c)}`, { method: "DELETE" });
}

/* ---------- the two Google calls the setup needs ---------- */

/** Whether Google accepts the key, and the email of the service account. */
export async function checkDriveAccount(
  c: DriveConnection,
): Promise<DriveStatus> {
  try {
    const res = await drive(c, "/drive/v3/about?fields=user(emailAddress)", {}, 10_000, true);
    const body = (await res.json().catch(() => null)) as { user?: { emailAddress?: string } } | null;
    if (res.status === 401 || res.status === 403) {
      return { ok: false, problem: { kind: "auth", detail: `${res.status === 401 ? "unauthorized_client" : "insufficientPermissions"} (HTTP ${res.status})` } };
    }
    if (!res.ok) return { ok: false, problem: { kind: "network", detail: `HTTP ${res.status}` } };
    return { ok: true, account: body?.user?.emailAddress ?? c.email, folderId: "", sharedDrive: false };
  } catch (err) {
    const api = err instanceof DriveError ? err : null;
    return {
      ok: false,
      problem: {
        kind: api && (api.status === 401 || api.status === 403 || api.status === 400) ? "auth" : "network",
        detail: api ? api.reason : err instanceof Error ? err.message : "network error",
      },
    };
  }
}

/** Whether the shared folder exists, is a folder, is not trashed, and is writable by the service account. */
export async function checkDriveFolder(c: DriveConnection): Promise<DriveProblem | null> {
  if (c.driveId) {
    const res = await drive(
      c,
      `/drive/v3/drives/${encodeURIComponent(c.driveId)}?fields=id,name&supportsAllDrives=true`,
    );
    if (res.status === 404) return { kind: "drive", detail: "لم يُعثر على هذا القرص المشترك. تحقق من المعرف ومن أن حساب الخدمة عضو فيه بصلاحية Editor." };
    if (!res.ok) return { kind: "drive", detail: `HTTP ${res.status}` };
    return null;
  }

  const folder = c.folderId;
  const res = await drive(
    c,
    `/drive/v3/files/${encodeURIComponent(folder)}?fields=id,name,trashed,mimeType,capabilities(canAddChildren)&${drivesParam(c)}`,
  );
  if (res.status === 404) {
    return { kind: "folder", detail: "لم يُعثر على المجلد. تحقق من المعرف، وأن المجلد مُشارَك مع حساب الخدمة." };
  }
  if (!res.ok) return { kind: "network", detail: `HTTP ${res.status}` };

  const meta = (await res.json().catch(() => null)) as
    | { trashed?: boolean; mimeType?: string; name?: string; capabilities?: { canAddChildren?: boolean } }
    | null;
  if (!meta) return { kind: "network", detail: "استجابة غير مفهومة من Google." };
  if (meta.trashed) return { kind: "folder", detail: "المجلد في المهملات. استرجعه من Google Drive ثم أعد المحاولة." };
  if (meta.mimeType !== "application/vnd.google-apps.folder") {
    return { kind: "folder", detail: "هذا المعرف لعنصر ليس مجلدًا. أنشئ مجلدًا وشاركه مع حساب الخدمة." };
  }
  if (meta.capabilities?.canAddChildren === false) {
    return { kind: "folder", detail: "المجلد مُشارَك بصلاحية قراءة فقط. اجعل حساب الخدمة Editor." };
  }
  return null;
}

/** Full check used by the dashboard: key parses, Google accepts it, the folder is usable. */
export async function checkDrive(): Promise<DriveStatus> {
  const { connection, problem } = parseDriveEnv(process.env);
  if (!connection) return { ok: false, problem: problem ?? { kind: "missing", detail: "" } };

  const account = await checkDriveAccount(connection);
  if (!account.ok) return account;

  const folderProblem = await checkDriveFolder(connection).catch((err: unknown) => ({
    kind: "network" as const,
    detail: err instanceof Error ? err.message : "network error",
  }));
  if (folderProblem) return { ok: false, problem: folderProblem };

  return { ok: true, account: account.account, folderId: await targetFolder(connection), sharedDrive: Boolean(connection.driveId) };
}
