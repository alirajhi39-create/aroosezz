import { GoogleAuthError, completeGoogleAuth } from "@/lib/google";
import { requestOrigin } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Google sends the supervisor back here after they approve (or refuse) access to Drive. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (origin: string, result: string) =>
    Response.redirect(`${origin || requestOrigin(req)}/admin?drive=${result}`, 302);

  if (url.searchParams.get("error")) return back("", "denied");

  try {
    const { origin } = await completeGoogleAuth(
      url.searchParams.get("code") ?? "",
      url.searchParams.get("state") ?? "",
    );
    return back(origin, "connected");
  } catch (err) {
    if (err instanceof GoogleAuthError) return back(err.origin, err.reason);
    console.error("google callback failed", err);
    return back("", "exchange");
  }
}
