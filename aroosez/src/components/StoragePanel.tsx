"use client";

import { CheckCircle2, ExternalLink, HardDrive, XCircle } from "lucide-react";
import type { StorageStatus } from "@/lib/storage";

const NAMES = { supabase: "Supabase Storage", r2: "Cloudflare R2", gdrive: "Google Drive" } as const;

type Props = { status: StorageStatus | undefined };

/**
 * Google Drive shows its connection state and the two environment variables it needs.
 * There is no in-site wizard: keys are set once in the hosting panel, then the dashboard
 * simply reports whether they work.
 */
export default function StoragePanel({ status }: Props) {
  const provider = status?.provider ?? null;
  const active = Boolean(status?.ok && provider);
  const google = status?.google ?? "unconfigured";

  // Non-Google provider configured and healthy
  if (active && provider !== "gdrive" && provider) {
    return (
      <section aria-labelledby="storage-title" className="mt-6 rounded-2xl bg-flag/8 p-5 ring-1 ring-flag/25">
        <h2 id="storage-title" className="flex items-center gap-2 text-xl font-semibold text-palm">
          <CheckCircle2 className="size-5 text-flag" aria-hidden="true" />
          تخزين الصور والمقاطع
        </h2>
        <p className="mt-2 leading-relaxed">
          التخزين السحابي مفعّل ({NAMES[provider]}). الملفات تُرفع من جهاز المشارك مباشرة إليه، ويُحفظ في قاعدة
          البيانات الرابط فقط مع الاسم والصف والوصف.
        </p>
      </section>
    );
  }

  // Google Drive connected and healthy
  if (active && provider === "gdrive") {
    return (
      <section aria-labelledby="storage-title" className="mt-6 rounded-2xl bg-flag/8 p-5 ring-1 ring-flag/25">
        <h2 id="storage-title" className="flex items-center gap-2 text-xl font-semibold text-palm">
          <CheckCircle2 className="size-5 text-flag" aria-hidden="true" />
          Google Drive — يعمل
        </h2>
        <p className="mt-2 leading-relaxed">
          الملفات تُرفع مباشرة إلى مجلد المشروع في Google Drive، ويُحفظ في قاعدة البيانات الرابط فقط مع الاسم والصف
          والوصف. الملفات تبقى خاصة بحسابك وتُعرض للزوار عبر الموقع.
        </p>
        <p className="mt-2 text-[0.95rem] text-ink/80">
          <bdi dir="ltr">{status?.account}</bdi>
          {status?.sharedDrive ? " · قرص مشترك" : ""}
          {status?.folderUrl && (
            <>
              {" "}
              ·{" "}
              <a
                href={status.folderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-flag underline underline-offset-4"
              >
                فتح المجلد
                <ExternalLink className="size-4" aria-hidden="true" />
              </a>
            </>
          )}
        </p>
      </section>
    );
  }

  // Google Drive configured but something is wrong — show the exact reason
  if (provider === "gdrive" && !active) {
    return (
      <section aria-labelledby="storage-title" className="mt-6 rounded-2xl bg-[#fbe4da] p-5 ring-1 ring-clay/30">
        <h2 id="storage-title" className="flex items-center gap-2 text-xl font-semibold text-[#7c2d12]">
          <XCircle className="size-5" aria-hidden="true" />
          Google Drive — يحتاج إصلاحًا
        </h2>
        <p className="mt-2 leading-relaxed text-[#7c2d12]">{status?.googleDetail ?? "التخزين لا يعمل."}</p>
        <p className="mt-2 text-[0.95rem] leading-relaxed text-ink/80">
          الملفات الجديدة تُحفظ مؤقتًا في قاعدة البيانات إلى أن يُصلَح هذا. الحلول الشائعة:
        </p>
        <ul className="mt-2 list-disc space-y-1 ps-6 leading-relaxed text-ink/90">
          <li>«مفتاح الخدمة»: تأكد أن القيمة في <bdi dir="ltr">GOOGLE_SERVICE_ACCOUNT</bdi> هي محتوى ملف الـ JSON كاملًا وليست مساره.</li>
          <li>«المجلد غير متاح»: تأكد أن المجلد أُنشئ في Drive الخاص بالمدرسة، ومُشارَك مع البريد الموجود في حقل client_email داخل المفتاح بصلاحية «محرر» (Editor).</li>
          <li>«Google رفض المفتاح»: فعّل Google Drive API في المشروع، وتأكد أن المفتاح لم يُحذَف أو ينتهي صلاحيته.</li>
          <li>بعد التصحيح من لوحة Vercel (Settings ← Environment Variables ثم Redeploy) ستختفي هذه الرسالة تلقائيًا.</li>
        </ul>
      </section>
    );
  }

  // Nothing configured at all — three quiet options, no wizard
  return (
    <section aria-labelledby="storage-title" className="mt-6 rounded-2xl bg-dune/60 p-5 ring-1 ring-ink/10">
      <h2 id="storage-title" className="flex items-center gap-2 text-xl font-semibold text-palm">
        <HardDrive className="size-5" aria-hidden="true" />
        تخزين الصور والمقاطع
      </h2>
      <p className="mt-2 leading-relaxed">
        حاليًا تُحفظ الملفات داخل قاعدة البيانات — وهذا يعمل بشكل طبيعي لمدرسة واحدة. المصغّرات حتى ١٠ ميجابايت،
        والمقاطع حتى ٢٥ ميجابايت.
      </p>
      <details className="mt-3 rounded-xl bg-white/60 p-4 text-[0.95rem] leading-relaxed">
        <summary className="cursor-pointer font-semibold text-palm">أريد نقل التخزين إلى Google Drive (اختياري)</summary>
        <ol className="mt-3 list-decimal space-y-2 ps-6">
          <li>من <bdi dir="ltr">console.cloud.google.com</bdi> أنشئ مشروعًا وفعّل <bdi dir="ltr">Google Drive API</bdi>.</li>
          <li>من Credentials أنشئ Service Account ثم Key من نوع JSON. الملف ينزل تلقائيًا إلى جهازك.</li>
          <li>في Drive أنشئ مجلدًا وشاركه مع البريد الذي يبدأ بـ <bdi dir="ltr">…@….iam.gserviceaccount.com</bdi> الموجود داخل الملف بصلاحية «محرر»، وافتحه وانسخ معرّفه من الرابط (الجزء بعد /folders/).</li>
          <li>
            في Vercel ← Settings ← Environment Variables أضف متغيرين:
            <code dir="ltr" className="mt-1 block rounded bg-white px-2 py-1.5 [overflow-wrap:anywhere]">GOOGLE_SERVICE_ACCOUNT</code>
            <code dir="ltr" className="mt-1 block rounded bg-white px-2 py-1.5 [overflow-wrap:anywhere]">GOOGLE_DRIVE_FOLDER_ID</code>
          </li>
          <li>أعد النشر (Redeploy). ستظهر هنا حالة «يعمل» ورابط المجلد.</li>
        </ol>
        <p className="mt-2 text-ink/75">لا يلزم أي مفتاح آخر أو تسجيل دخول أو موافقة. Google Drive اختياري — قاعدة البيانات تكفي.</p>
      </details>
    </section>
  );
}
