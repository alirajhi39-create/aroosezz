import { databaseProblem } from "@/lib/setup";
import { storageStatus } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Diagnostics: is the database reachable, are its tables there, which storage is active. */
export async function GET() {
  const checkedAt = new Date().toISOString();
  let problem = null;
  try {
    problem = await databaseProblem();
  } catch (err) {
    problem = { kind: "unknown" as const, detail: err instanceof Error ? err.message : "unknown" };
  }
  const storage = await storageStatus().catch(() => null);

  return Response.json(
    {
      ok: !problem,
      database: problem
        ? { ready: false, problem: problem.kind, detail: problem.detail }
        : { ready: true, problem: null },
      storage: storage
        ? {
            provider: storage.provider,
            ready: storage.ok,
            error: storage.error ?? null,
            google: storage.google,
            account: storage.account ?? null,
            detail: storage.googleDetail ?? null,
            folderUrl: storage.folderUrl ?? null,
          }
        : null,
      checkedAt,
    },
    { status: problem ? 503 : 200 },
  );
}
