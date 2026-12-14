"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { useEffect } from "react";

/** Any unexpected error inside a page lands here instead of a blank English error screen. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("page error", error);
  }, [error]);

  return (
    <main className="grid min-h-screen place-items-center bg-night px-5 py-12 text-sand">
      <div className="w-full max-w-xl">
        <p className="font-display text-[1.7rem] font-bold text-glow">يا مال العز</p>
        <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-sand/10 px-4 py-1.5 text-sm font-medium text-glow">
          <AlertTriangle className="size-4" aria-hidden="true" />
          تعذّر عرض الصفحة
        </p>
        <h1 className="mt-5 font-display text-[clamp(2rem,5vw,2.9rem)] font-bold leading-[1.6]">
          حدث خطأ غير متوقع أثناء فتح الصفحة
        </h1>
        <p className="mt-1 max-w-xl leading-loose text-sand/85">
          لم تُفقد مشاركاتك. أعد المحاولة، وإن استمر الخطأ فافتح صفحة التشخيص وأرسل ما فيها لمشرف الموقع.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <button type="button" onClick={reset} className="btn btn-gold">
            <RefreshCw className="size-5" aria-hidden="true" />
            أعد المحاولة
          </button>
          <a href="/api/health" className="btn btn-line text-sand">
            صفحة التشخيص
          </a>
        </div>

        {error.digest && (
          <p dir="ltr" className="mt-6 text-start text-sm text-sand/70">
            reference: {error.digest}
          </p>
        )}
      </div>
    </main>
  );
}
