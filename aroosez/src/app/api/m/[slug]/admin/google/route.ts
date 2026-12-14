import { disconnectGoogle, googleAuthUrl, googleClient } from "@/lib/google";
import { fail, requestOrigin, requireAdmin } from "@/lib/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ slug: string }> };

const UNAUTHORIZED = "انتهت الجلسة. أدخل رمز لوحة التحكم من جديد.";

/** Start connecting a Google account: returns the Google consent URL to open. */
export async function POST(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);
  if (!googleClient()) {
    return fail("أضف GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET إلى إعدادات الموقع أولًا.", 409);
  }
  const url = await googleAuthUrl(requestOrigin(req));
  return Response.json({ url });
}

/** Disconnect the Google account. Files already uploaded stay in Drive. */
export async function DELETE(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const ini = await requireAdmin(req, slug);
  if (!ini) return fail(UNAUTHORIZED, 401);
  await disconnectGoogle();
  return Response.json({ ok: true });
}
