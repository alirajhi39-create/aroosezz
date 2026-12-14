import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { initiatives } from "@/db/schema";
import { clientIp, fail, getInitiative, rateLimit } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ini = await getInitiative(slug);
  if (!ini) return fail("المبادرة غير موجودة.", 404);

  if (!rateLimit(`prayer:${ini.id}:${clientIp(req)}`, 5, 10 * 60 * 1000)) {
    return Response.json({ prayers: ini.prayers });
  }

  const [row] = await db
    .update(initiatives)
    .set({ prayers: sql`${initiatives.prayers} + 1` })
    .where(eq(initiatives.id, ini.id))
    .returning({ prayers: initiatives.prayers });
  return Response.json({ prayers: row?.prayers ?? ini.prayers });
}
