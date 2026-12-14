import type { Metadata } from "next";
import AdminDashboard from "@/components/AdminDashboard";
import { getSchool } from "@/lib/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "لوحة التحكم | يا مال العز",
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  const school = await getSchool();
  return (
    <AdminDashboard slug={school.slug} schoolName={school.schoolName} needsSetup={school.passHash === ""} />
  );
}
