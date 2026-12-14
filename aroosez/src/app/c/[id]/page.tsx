import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Certificate from "@/components/Certificate";
import SetupNotice from "@/components/SetupNotice";
import { db } from "@/db";
import { entries } from "@/db/schema";
import { getSchool } from "@/lib/server";
import { describeFailure } from "@/lib/setup";
import type { EntryType } from "@/lib/shared";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "شهادة شكر وتقدير | يا مال العز" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  try {
    const school = await getSchool();
    const [entry] = await db
      .select()
      .from(entries)
      .where(and(eq(entries.id, id), eq(entries.initiativeId, school.id)))
      .limit(1);
    if (!entry) notFound();

    return (
      <main className="min-h-screen bg-night px-5 py-10 text-sand">
        <div className="mx-auto max-w-4xl">
          <div className="mb-8 flex flex-wrap items-baseline justify-between gap-3">
            <h1 className="font-display text-4xl font-bold leading-[1.6] text-glow">شهادة {entry.name}</h1>
            <Link href="/" className="underline underline-offset-4 hover:text-glow">
              العودة إلى صفحة المبادرة
            </Link>
          </div>
          <Certificate
            data={{
              name: entry.name,
              type: entry.type as EntryType,
              number: entry.number,
              createdAt: entry.createdAt.toISOString(),
              schoolName: school.schoolName,
              ownerName: school.ownerName,
              ownerRole: school.ownerRole,
              city: school.city,
            }}
          />
        </div>
      </main>
    );
  } catch (err) {
    console.error("certificate page failed", err);
    return <SetupNotice problem={await describeFailure(err)} />;
  }
}
