#!/usr/bin/env node
/*
 * One-time tool to mint the refresh token the site needs.
 *
 *   GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... node scripts/google-refresh-token.mjs
 *
 * 1. Opens (or prints) the Google consent page for YOUR account.
 * 2. Starts a temporary local listener on http://localhost:8787/callback.
 * 3. Exchanges the returned code for a refresh token and prints it.
 *
 * Register exactly `http://localhost:8787/callback` as an authorized redirect URI
 * of the OAuth client in Google Cloud, then put the three values in Vercel:
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN
 */
import http from "node:http";
import { exec } from "node:child_process";

const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("شغّل الأداة مع المتغيرين: GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET");
  process.exit(1);
}

const REDIRECT = "http://localhost:8787/callback";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const url = new URL(process.env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth");
url.searchParams.set("client_id", clientId);
url.searchParams.set("redirect_uri", REDIRECT);
url.searchParams.set("response_type", "code");
url.searchParams.set("scope", SCOPE);
url.searchParams.set("access_type", "offline");
url.searchParams.set("prompt", "consent");

console.log("\n1) أضف عنوان إعادة التوجيه هذا في Google Cloud (Authorized redirect URIs):\n   " + REDIRECT);
console.log("\n2) افتح الرابط التالي بحساب Google الذي تريد حفظ الملفات فيه:\n\n   " + url.toString() + "\n");

try {
  exec(process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open", [url.toString()]);
} catch {
  /* opening the browser is best effort */
}

const server = http.createServer(async (req, res) => {
  if (!req.url?.startsWith("/callback")) {
    res.writeHead(404).end("not found");
    return;
  }
  const code = new URL(req.url, REDIRECT).searchParams.get("code");
  if (!code) {
    res.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end("لم يأتِ رمز الموافقة. أعد المحاولة.");
    return;
  }
  try {
    const token = await fetch(process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: REDIRECT,
        grant_type: "authorization_code",
      }),
    }).then((r) => r.json());

    if (!token.refresh_token) {
      res.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end("لم يرجع Google رمز تحديث. تأكد أنك وافقت على الشاشة (consent) ولم تتجاوز prompt=consent.");
      console.error("\nلم يرجع Google رمز تحديث:", token);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(
      "<html lang='ar' dir='rtl'><meta charset='utf-8'><body style='font-family:sans-serif;padding:2rem'><h1>تم الربط ✅</h1><p>يمكنك إغلاق هذه النافذة والعودة إلى الطرفية.</p></body></html>",
    );
    console.log("\nتم! انسخ القيم الثلاثة وضعها في Vercel ← Settings ← Environment Variables:\n");
    console.log("GOOGLE_CLIENT_ID=" + clientId);
    console.log("GOOGLE_CLIENT_SECRET=" + clientSecret);
    console.log("GOOGLE_REFRESH_TOKEN=" + token.refresh_token);
    console.log("\nملاحظة: اجعل التطبيق في وضع Production في شاشة الموافقة، وإلا انتهى الرمز خلال ٧ أيام.\n");
  } catch (err) {
    res.writeHead(500, { "content-type": "text/html; charset=utf-8" }).end("فشل تبادل الرمز.");
    console.error(err);
  } finally {
    server.close();
    process.exit(0);
  }
});

server.listen(8787, () => console.log("بانتظار موافقتك من المتصفح على المنفذ 8787…\n"));
