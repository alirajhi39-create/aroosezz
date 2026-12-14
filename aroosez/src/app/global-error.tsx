"use client";

import { useEffect } from "react";
import "./globals.css";

/** Last resort: an error in the root layout itself (no shared fonts or navigation available here). */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error("root error", error);
  }, [error]);

  return (
    <html lang="ar" dir="rtl">
      <body className="grid min-h-screen place-items-center bg-night px-5 py-12 text-sand">
        <div className="w-full max-w-xl">
          <p className="text-[1.7rem] font-bold text-glow">يا مال العز</p>
          <h1 className="mt-5 text-[clamp(2rem,5vw,2.9rem)] font-bold leading-[1.6]">
            الموقع لم يستطع العمل في الوقت الحالي
          </h1>
          <p className="mt-2 leading-loose text-sand/85">
            غالبًا السبب إعداد ناقص في النشر. افتح صفحة التشخيص لمعرفة التفاصيل.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {/* full page load, so a broken client bundle is replaced too */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              className="inline-flex min-h-12 items-center rounded-full bg-[linear-gradient(180deg,#f8e2a2,#dcb559)] px-6 font-semibold text-[#06241b]"
            >
              أعد تحميل الصفحة
            </a>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/health" className="inline-flex min-h-12 items-center rounded-full border border-sand/40 px-6 text-sand">
              صفحة التشخيص
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
