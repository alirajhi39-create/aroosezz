import type { Metadata } from "next";
import AdminDashboard from "@/components/AdminDashboard";
import SetupNotice from "@/components/SetupNotice";
import { getSchool } from "@/lib/server";
import { describeFailure } from "@/lib/setup";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "لوحة التحكم | يا مال العز",
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  try {
    const school = await getSchool();
    return (
      <AdminDashboard slug={school.slug} schoolName={school.schoolName} needsSetup={school.passHash === ""} />
    );
  } catch (err) {
    console.error("admin page failed", err);
    return <SetupNotice problem={await describeFailure(err)} />;
  }
}
