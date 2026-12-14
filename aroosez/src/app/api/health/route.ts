export const dynamic = "force-dynamic";

/**
 * Diagnostics: is the database reachable, are its tables there, which storage is active.
 * Everything is imported inside the handler and wrapped, so even a broken deployment
 * gets a JSON answer here instead of a build-time crash.
 */
export async function GET() {
  const checkedAt = new Date().toISOString();
  try {
    const { databaseProblem } = await import("@/lib/setup");
    const { storageStatus } = await import("@/lib/storage");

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
  } catch (err) {
    return Response.json(
      {
        ok: false,
        database: {
          ready: false,
          problem: "load",
          detail: err instanceof Error ? err.message : "module load failed",
        },
        storage: null,
        checkedAt,
      },
      { status: 503 },
    );
  }
}
