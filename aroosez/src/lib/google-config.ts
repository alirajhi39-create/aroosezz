/* Shared Google endpoints and the environment shape, so tests can inject values without touching .env. */

export type DriveEnv = Record<string, string | undefined> & {
  GOOGLE_SERVICE_ACCOUNT?: string;
  GOOGLE_SERVICE_ACCOUNT_FILE?: string;
  GOOGLE_DRIVE_FOLDER_ID?: string;
  GOOGLE_DRIVE_ID?: string;
};

const api = (process.env.GOOGLE_API_BASE_URL || "https://www.googleapis.com").replace(/\/+$/, "");
export const DRIVE_API = api;
export const ACCESS_TOKEN_URL = process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
export const DRIVE_TOKEN_INFO = process.env.GOOGLE_TOKENINFO_URL || "https://oauth2.googleapis.com/tokeninfo";
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive"; // the app only touches its own folder, but Google has no narrower scope that opens a folder shared by the school
export const DRIVE_FOLDER_NAME = "يا مال العز - ملفات الموقع";
export const DRIVE_ID = /^[A-Za-z0-9_-]{6,180}$/;
