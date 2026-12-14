import Experience from "@/components/Experience";
import SetupNotice from "@/components/SetupNotice";
import { countEntries, getSchool, listEntries, toInfo } from "@/lib/server";
import { describeFailure } from "@/lib/setup";
import { LIMITS, PAGE_SIZE } from "@/lib/shared";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function SchoolPage() {
  try {
    const school = await getSchool();
    const [list, total, storage] = await Promise.all([
      listEntries(school.id, { limit: PAGE_SIZE + 1 }),
      countEntries(school.id),
      getStorage().catch(() => null),
    ]);

    return (
      <Experience
        initiative={toInfo(school)}
        initialEntries={list.slice(0, PAGE_SIZE)}
        initialHasMore={list.length > PAGE_SIZE}
        initialTotal={total}
        videoLimitMb={Math.round((storage?.videoLimit ?? LIMITS.videoBytesDb) / 1024 / 1024)}
      />
    );
  } catch (err) {
    console.error("school page failed", err);
    return <SetupNotice problem={await describeFailure(err)} />;
  }
}
