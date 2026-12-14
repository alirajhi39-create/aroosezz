"use client";

import { Check, HardDrive, Link2 } from "lucide-react";
import { useEffect, useState } from "react";

export type StorageStatus = {
  provider: "supabase" | "r2" | "gdrive" | null;
  ok: boolean;
  error?: string;
  account?: string;
  google: "unavailable" | "ready" | "connected" | "env";
};

type Props = {
  slug: string;
  token: string;
  status: StorageStatus | undefined;
  onExpired: () => void;
};

const NAMES = { supabase: "Supabase Storage", r2: "Cloudflare R2", gdrive: "Google Drive" } as const;

const RESULT: Record<string, { good: boolean; text: string }> = {
  connected: { good: true, text: "تم ربط Google Drive. الملفات الجديدة تُرفع إليه مباشرة." },
  denied: { good: false, text: "لم تُمنح الصلاحية من Google، فلم يكتمل الربط. أعد المحاولة ووافق على الطلب." },
  state: { good: false, text: "انتهت مهلة الربط قبل إكماله. اضغط «ربط Google Drive» من جديد." },
  norefresh: {
    good: false,
    text: "لم يُرجِع Google مفتاح الوصول الدائم. احذف صلاحية التطبيق من إعدادات حساب Google ثم أعد الربط.",
  },
  exchange: {
    good: false,
    text: "رفض Google إكمال الربط. تحقق من GOOGLE_CLIENT_SECRET ومن أن عنوان إعادة التوجيه مسجّل في Google Cloud كما هو أدناه.",
  },
  config: { good: false, text: "مفاتيح Google غير مضافة في إعدادات الموقع." },
};

export default function StoragePanel({ slug, token, status, onExpired }: Props) {
  const [origin, setOrigin] = useState("");
  const [result, setResult] = useState<{ good: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get("drive");
    if (outcome) {
      setResult(RESULT[outcome] ?? null);
      url.searchParams.delete("drive");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }, []);

  const call = async (method: "POST" | "DELETE") => {
    let res: Response;
    try {
      res = await fetch(`/api/m/${slug}/admin/google`, { method, headers: { Authorization: `Bearer ${token}` } });
    } catch {
      throw new Error("انقطع الاتصال. تحقق من الإنترنت ثم أعد المحاولة.");
    }
    const body = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
    if (res.status === 401) {
      onExpired();
      throw new Error("انتهت الجلسة. ادخل من جديد ثم أعد المحاولة.");
    }
    if (!res.ok) throw new Error(body?.error ?? "تعذّر تنفيذ العملية. أعد المحاولة.");
    return body;
  };

  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      const body = await call("POST");
      if (!body?.url) throw new Error("تعذّر تجهيز رابط الربط.");
      window.location.assign(body.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر بدء الربط.");
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      await call("DELETE");
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر إلغاء الربط.");
      setBusy(false);
    }
  };

  const provider = status?.provider ?? null;
  const active = Boolean(status?.ok && provider);
  const failing = Boolean(provider && !status?.ok);
  const canConnect = !active && (status?.google === "ready" || (provider === "gdrive" && status?.google === "connected"));
  const redirect = `${origin}/api/google/callback`;

  return (
    <section
      aria-labelledby="storage-title"
      className={`mt-6 rounded-2xl p-5 ring-1 ${
        active ? "bg-flag/8 ring-flag/25" : failing ? "bg-[#fbe4da] ring-clay/30" : "bg-dune/60 ring-ink/10"
      }`}
    >
      <h2 id="storage-title" className="flex items-center gap-2 text-xl font-semibold text-palm">
        <HardDrive className="size-5" aria-hidden="true" />
        تخزين الصور والمقاطع
      </h2>

      {result && (
        <p
          role={result.good ? "status" : "alert"}
          className={`mt-3 flex items-start gap-2 rounded-xl px-4 py-3 font-medium ${
            result.good ? "bg-flag/15 text-flag" : "bg-white/70 text-[#7c2d12]"
          }`}
        >
          {result.good && <Check className="mt-1 size-5 shrink-0" aria-hidden="true" />}
          {result.text}
        </p>
      )}

      {active && provider === "gdrive" && (
        <p className="mt-2 leading-relaxed">
          Google Drive مرتبط{status?.account ? " بالحساب " : ""}
          {status?.account && <bdi className="font-semibold">{status.account}</bdi>}. الملفات تُرفع من جهاز المشارك
          مباشرة إلى مجلد «يا مال العز - ملفات الموقع» في Drive، ويُحفظ في قاعدة البيانات الرابط فقط مع الاسم والصف
          والوصف. تبقى الملفات خاصة في حسابك وتُعرض للزوار عبر الموقع.
        </p>
      )}

      {active && provider !== "gdrive" && provider && (
        <p className="mt-2 leading-relaxed">
          التخزين السحابي مفعّل ({NAMES[provider]}). الملفات تُرفع من جهاز المشارك مباشرة إليه، ويُحفظ في قاعدة
          البيانات الرابط فقط مع الاسم والصف والوصف.
        </p>
      )}

      {failing && provider && (
        <p className="mt-2 leading-relaxed text-[#7c2d12]">
          {provider === "gdrive" ? "تعذّر الوصول إلى Google Drive" : `مفاتيح ${NAMES[provider]} مضافة لكن الاتصال لم ينجح`}
          {status?.error ? ` (${status.error})` : ""}. إلى أن يُصحَّح ذلك تُحفظ الملفات الجديدة في قاعدة البيانات
          {provider === "gdrive" ? "، والملفات المحفوظة في Drive لا تظهر للزوار" : ""}.
        </p>
      )}

      {!provider && status?.google === "ready" && (
        <p className="mt-2 leading-relaxed">
          مفاتيح Google مضافة. اضغط الزر وسجّل الدخول بحساب Google الذي تريد حفظ الملفات فيه. الموقع يطلب صلاحية
          محدودة: يرى فقط المجلد والملفات التي ينشئها هو، ولا يطّلع على بقية ملفاتك.
        </p>
      )}

      {!provider && status?.google !== "ready" && (
        <p className="mt-2 leading-relaxed">
          التخزين السحابي غير مفعّل بعد، فتُحفظ الملفات في قاعدة البيانات (والمقاطع حتى ٢٥ ميجابايت). لاستخدام Google
          Drive أضف <code dir="ltr">GOOGLE_CLIENT_ID</code> و<code dir="ltr">GOOGLE_CLIENT_SECRET</code> إلى إعدادات
          الموقع ثم ارجع إلى هنا لربط الحساب. يدعم الموقع أيضًا Supabase Storage و Cloudflare R2.
        </p>
      )}

      {(canConnect || (!provider && status?.google !== "ready")) && origin && (
        <p className="mt-3 text-[0.95rem] text-ink/80">
          عنوان إعادة التوجيه الذي يُسجَّل في Google Cloud:{" "}
          <code dir="ltr" className="rounded bg-white/70 px-2 py-0.5 [overflow-wrap:anywhere]">
            {redirect}
          </code>
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {canConnect && (
          <button type="button" onClick={connect} disabled={busy} className="btn btn-green">
            <Link2 className="size-5" aria-hidden="true" />
            {busy ? "جارٍ التحويل إلى Google…" : failing ? "أعد ربط Google Drive" : "ربط Google Drive"}
          </button>
        )}

        {provider === "gdrive" && status?.google === "connected" && active && !confirming && (
          <button type="button" onClick={() => setConfirming(true)} className="btn btn-line !min-h-11 !px-4 text-palm">
            إلغاء الربط
          </button>
        )}

        {confirming && (
          <div role="group" aria-label="تأكيد إلغاء ربط Google Drive" className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#7c2d12]">
              الملفات المحفوظة في Drive ستتوقف عن الظهور إلى أن يُعاد ربط الحساب نفسه. متأكد؟
            </span>
            <button
              type="button"
              autoFocus
              onClick={disconnect}
              disabled={busy}
              className="btn !min-h-11 bg-clay !px-4 text-white hover:bg-[#8a3a20]"
            >
              {busy ? "جارٍ الإلغاء…" : "نعم، ألغِ الربط"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="btn btn-line !min-h-11 !px-4">
              تراجع
            </button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-3 font-medium text-[#7c2d12]">
          {error}
        </p>
      )}
    </section>
  );
}
