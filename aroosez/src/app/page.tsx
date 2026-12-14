import Experience from "@/components/Experience";
import { countEntries, getSchool, listEntries, toInfo } from "@/lib/server";
import { LIMITS, PAGE_SIZE } from "@/lib/shared";
import { storageProvider } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function SchoolPage() {
  const school = await getSchool();
  const [list, total] = await Promise.all([
    listEntries(school.id, { limit: PAGE_SIZE + 1 }),
    countEntries(school.id),
  ]);

  return (
    <Experience
      initiative={toInfo(school)}
      initialEntries={list.slice(0, PAGE_SIZE)}
      initialHasMore={list.length > PAGE_SIZE}
      initialTotal={total}
      videoLimitMb={Math.round((storageProvider() ? LIMITS.videoBytes : LIMITS.videoBytesDb) / 1024 / 1024)}
    />
  );
}
