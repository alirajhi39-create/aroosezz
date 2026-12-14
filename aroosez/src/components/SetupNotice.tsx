"use client";

import { AlertTriangle, ArrowLeft, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SetupProblem } from "@/lib/shared";

const TITLES: Record<SetupProblem["kind"], string> = {
  "no-database-url": "لم تُضبط قاعدة البيانات في هذا النشر",
  unreachable: "تعذّر الاتصال بقاعدة البيانات",
  "no-schema": "قاعدة البيانات جاهزة لكن جداولها غير منشأة",
  unknown: "حدث خطأ غير متوقع في الخادم",
};

const STEPS: Record<SetupProblem["kind"], string[]> = {
  "no-database-url": [
    "أنشئ قاعدة بيانات PostgreSQL مجانية (مثل Neon أو Supabase) واحصل على رابط الاتصال.",
    "في Vercel: Settings ← Environment Variables، أضف المتغير DATABASE_URL برابط الاتصال.",
    "أعد النشر: Deployments ← ⋯ ← Redeploy حتى يقرأ النشر الجديد المتغير.",
    "بعدها شغّل أمر إنشاء الجداول من الخطوة التالية.",
  ],
  unreachable: [
    "تأكد أن الرابط في DATABASE_URL صحيح وكامل، وأن كلمة المرور لا تحتوي رموزًا غير مشفّرة.",
    "بعض المزوّدين يطلبون SSL: أضف ‎?sslmode=require‎ إلى نهاية الرابط، وبعضهم يطلب رابط الـ Pooler للاتصال من خارج الشبكة.",
    "بعد تعديل المتغير أعد النشر، ثم أعد المحاولة.",
  ],
  "no-schema": [
    "حدّث الصفحة. الجداول تُنشأ تلقائيًا عند أول زيارة.",
    "إن استمرت الرسالة، تأكد أن المستخدم في الرابط يملك صلاحية الكتابة على قاعدة البيانات.",
    "أو أعد إدخال DATABASE_URL بصلاحية كاملة ثم أعد النشر.",
  ],
  unknown: ["أعد المحاولة، وإن تكرّر الخطأ افتح صفحة التشخيص أدناه وأرسل محتواها لمن يدير الموقع."],
};

const COMMAND = 'npx drizzle-kit push --dialect=postgresql --schema=./src/db/schema.ts --url="DATABASE_URL"';

export default function SetupNotice({ problem }: { problem: SetupProblem }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const retry = () => {
    setBusy(true);
    router.refresh();
    window.setTimeout(() => setBusy(false), 1800);
  };

  return (
    <main className="grid min-h-screen place-items-center bg-night px-5 py-12 text-sand">
      <div className="w-full max-w-2xl">
        <p className="font-display text-[1.7rem] font-bold text-glow">يا مال العز</p>
        <p className="inline-flex items-center gap-2 rounded-full bg-sand/10 px-4 py-1.5 text-sm font-medium text-glow">
          <AlertTriangle className="size-4" aria-hidden="true" />
          الموقع يحتاج إعدادًا قبل استقبال المشاركات
        </p>
        <h1 className="mt-5 font-display text-[clamp(2rem,5vw,2.9rem)] font-bold leading-[1.6]">
          {TITLES[problem.kind]}
        </h1>
        <p className="mt-1 max-w-xl leading-loose text-sand/85">
          صفحة المبادرة لم تُفتح لأن الخادم لم يستطع قراءة البيانات. المشاركات المحفوظة سليمة، والحل في خطوات
          قصيرة ينفّذها مشرف الموقع مرة واحدة.
        </p>

        <ol className="mt-7 space-y-4">
          {STEPS[problem.kind].map((step, i) => (
            <li key={step} className="flex gap-4">
              <span
                aria-hidden="true"
                className="grid size-9 shrink-0 place-items-center rounded-full border border-glow/50 font-semibold text-glow"
              >
                {i + 1}
              </span>
              <span className="pt-1 leading-loose text-sand/90">{step}</span>
            </li>
          ))}
        </ol>

        {(problem.kind === "no-schema" || problem.kind === "no-database-url") && (
          <div className="mt-6 rounded-2xl bg-night/70 p-4 ring-1 ring-sand/20">
            <p className="mb-2 text-[0.95rem] text-sand/80">أمر إنشاء الجداول</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <code
                dir="ltr"
                className="flex-1 rounded-lg bg-black/40 px-3 py-2 text-[0.85rem] leading-relaxed text-sand [overflow-wrap:anywhere]"
              >
                {COMMAND}
              </code>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(COMMAND);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 2000);
                  } catch {
                    setCopied(false);
                  }
                }}
                className="btn btn-line !min-h-11 !px-4 shrink-0 text-sand"
              >
                {copied ? "تم النسخ" : "انسخ الأمر"}
              </button>
            </div>
          </div>
        )}

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <button type="button" onClick={retry} disabled={busy} className="btn btn-gold">
            <RefreshCw className={`size-5 ${busy ? "spin" : ""}`} aria-hidden="true" />
            {busy ? "جارٍ إعادة المحاولة…" : "أعد المحاولة"}
          </button>
          <a href="/api/health" className="btn btn-line text-sand">
            صفحة التشخيص
            <ArrowLeft className="size-5" aria-hidden="true" />
          </a>
        </div>

        <details className="mt-8 rounded-2xl bg-sand/5 p-4 text-[0.95rem]">
          <summary className="cursor-pointer font-medium text-sand/90">تفاصيل فنية للمشرف</summary>
          <p dir="ltr" className="mt-3 text-start leading-relaxed text-sand/80 [overflow-wrap:anywhere]">
            {problem.kind}: {problem.detail || "—"}
          </p>
          <p className="mt-2 leading-relaxed text-sand/75">
            المتغيرات المطلوبة: <bdi dir="ltr">DATABASE_URL</bdi> لتشغيل الموقع، وملفات الصور والمقاطع تحتاج
            التخزين السحابي (Google Drive أو Supabase Storage أو Cloudflare R2).
          </p>
        </details>
      </div>
    </main>
  );
}
