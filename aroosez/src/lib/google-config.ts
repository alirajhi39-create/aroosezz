/* Shared Google endpoints and the environment shape, so tests can inject values without touching .env. */

export type DriveEnv = Record<string, string | undefined> & {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN?: string;
  GOOGLE_DRIVE_FOLDER_ID?: string;
};

const api = (process.env.GOOGLE_API_BASE_URL || "https://www.googleapis.com").replace(/\/+$/, "");
export const DRIVE_API = api;
export const ACCESS_TOKEN_URL = process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
export const AUTH_URL = process.env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth";
export const DRIVE_FOLDER_NAME = "يا مال العز - ملفات الموقع";
export const DRIVE_ID = /^[A-Za-z0-9_-]{6,180}$/;
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
