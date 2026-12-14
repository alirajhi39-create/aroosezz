"use client";

import { ImagePlus, RotateCcw, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  ASSET_LIMIT,
  ASSET_SLOTS,
  arNum,
  assetContentType,
  type AssetSlot,
  type InitiativeInfo,
} from "@/lib/shared";

type Props = {
  slug: string;
  token: string;
  initiative: InitiativeInfo;
  onChange: (initiative: InitiativeInfo) => void;
  onExpired: () => void;
};

const AUDIO: { slot: AssetSlot; title: string; text: string; empty: string }[] = [
  {
    slot: "introAudio",
    title: "صوت الافتتاحية",
    text: "يُشغَّل عند ضغط الزائر «ابدأ الافتتاحية»، مثل مقطع من نشيد أو كلمة مسجّلة.",
    empty: "لم يُرفع ملف. يُستخدم اللحن الافتتاحي الافتراضي.",
  },
  {
    slot: "bgAudio",
    title: "الصوت الخلفي",
    text: "يبدأ بعد انتهاء صوت الافتتاحية ويتكرّر طوال التصفّح، ويتوقف مؤقتًا عند تشغيل مقطع فيديو.",
    empty: "لم يُرفع ملف. الموقع بلا صوت خلفي.",
  },
];

const IMAGES: { slot: AssetSlot; title: string; text: string; fallback: string | null }[] = [
  {
    slot: "introBg",
    title: "خلفية الافتتاحية",
    text: "الشاشة الأولى قبل الدخول.",
    fallback: "/images/intro.jpg",
  },
  {
    slot: "heroBg",
    title: "خلفية الواجهة",
    text: "خلف العنوان وخريطة المملكة.",
    fallback: null,
  },
  {
    slot: "prayerBg",
    title: "خلفية قسم الدعاء",
    text: "خلف الدعاء في نهاية الصفحة.",
    fallback: "/images/intro.jpg",
  },
];

const URL_KEY = {
  introAudio: "introAudioUrl",
  bgAudio: "bgAudioUrl",
  introBg: "introBgUrl",
  heroBg: "heroBgUrl",
  prayerBg: "prayerBgUrl",
} as const;

export default function AssetsPanel({ slug, token, initiative, onChange, onExpired }: Props) {
  const assets = initiative.assets;
  const [busy, setBusy] = useState<AssetSlot | null>(null);
  const [errors, setErrors] = useState<Partial<Record<AssetSlot, string>>>({});
  const [volume, setVolume] = useState(assets.bgVolume);
  const [volumeState, setVolumeState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const request = async <T,>(url: string, init: RequestInit, json = false): Promise<T> => {
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(json ? { "Content-Type": "application/json" } : {}),
        },
      });
    } catch {
      throw new Error("انقطع الاتصال قبل اكتمال العملية. تحقق من الإنترنت ثم أعد المحاولة.");
    }
    const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (res.status === 401) {
      onExpired();
      throw new Error("انتهت الجلسة. ادخل من جديد ثم أعد المحاولة.");
    }
    if (!res.ok || !body) throw new Error(body?.error ?? "تعذّر حفظ التغيير. أعد المحاولة بعد لحظات.");
    return body;
  };

  const send = async (url: string, init: RequestInit, json = false): Promise<InitiativeInfo> => {
    const body = await request<{ initiative?: InitiativeInfo }>(url, init, json);
    if (!body.initiative) throw new Error("تعذّر حفظ التغيير. أعد المحاولة بعد لحظات.");
    return body.initiative;
  };

  const setError = (slot: AssetSlot, message?: string) => setErrors((e) => ({ ...e, [slot]: message }));

  const upload = async (slot: AssetSlot, file: File | undefined) => {
    if (!file) return;
    const kind = ASSET_SLOTS[slot];
    if (!assetContentType(kind, file.name, file.type)) {
      setError(
        slot,
        kind === "audio"
          ? "صيغة الملف غير مدعومة. اختر ملفًا صوتيًا بصيغة MP3 أو M4A أو WAV أو OGG."
          : "صيغة الملف غير مدعومة. اختر صورة بصيغة JPG أو PNG أو WebP.",
      );
      return;
    }
    if (file.size > ASSET_LIMIT[kind]) {
      const size = arNum(Math.ceil(file.size / 1024 / 1024));
      setError(
        slot,
        kind === "audio"
          ? `حجم الملف ${size} ميجابايت، والحد الأعلى ١٢. اختر مقطعًا أقصر.`
          : `حجم الصورة ${size} ميجابايت، والحد الأعلى ٦. صغّرها ثم أعد الرفع.`,
      );
      return;
    }
    setBusy(slot);
    setError(slot);
    try {
      const endpoint = `/api/m/${slug}/admin/assets`;
      const prepared = await request<{
        mode: "storage" | "database";
        uploadUrl?: string;
        headers?: Record<string, string>;
        publicUrl?: string;
      }>(
        endpoint,
        {
          method: "POST",
          body: JSON.stringify({ action: "prepare", slot, fileName: file.name, contentType: file.type, size: file.size }),
        },
        true,
      );

      if (prepared.mode === "storage" && prepared.uploadUrl && prepared.publicUrl) {
        // straight from this browser to storage; the server only records the resulting URL
        let put: Response;
        try {
          put = await fetch(prepared.uploadUrl, { method: "PUT", headers: prepared.headers, body: file });
        } catch {
          throw new Error("لم يكتمل رفع الملف إلى التخزين. تحقق من الاتصال ثم أعد المحاولة.");
        }
        if (!put.ok) throw new Error("رفض التخزين الملف. أعد المحاولة، وإن تكرّر راجع إعدادات التخزين.");
        onChange(
          await send(
            endpoint,
            { method: "POST", body: JSON.stringify({ action: "commit", slot, url: prepared.publicUrl }) },
            true,
          ),
        );
      } else {
        const form = new FormData();
        form.set("slot", slot);
        form.set("file", file);
        onChange(await send(endpoint, { method: "POST", body: form }));
      }
    } catch (err) {
      setError(slot, err instanceof Error ? err.message : "تعذّر رفع الملف.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (slot: AssetSlot) => {
    setBusy(slot);
    setError(slot);
    try {
      onChange(await send(`/api/m/${slug}/admin/assets?slot=${slot}`, { method: "DELETE" }));
    } catch (err) {
      setError(slot, err instanceof Error ? err.message : "تعذّر حذف الملف.");
    } finally {
      setBusy(null);
    }
  };

  const changeVolume = (value: number) => {
    setVolume(value);
    setVolumeState("idle");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      setVolumeState("saving");
      try {
        onChange(
          await send(
            `/api/m/${slug}/admin`,
            { method: "PATCH", body: JSON.stringify({ bgVolume: value }) },
            true,
          ),
        );
        setVolumeState("saved");
      } catch {
        setVolumeState("error");
      }
    }, 600);
  };

  const picker = (slot: AssetSlot, label: string, Icon: typeof Upload) => (
    <label
      className={`btn btn-green !min-h-11 !px-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brass ${
        busy === slot ? "pointer-events-none opacity-60" : "cursor-pointer"
      }`}
    >
      <Icon className="size-5" aria-hidden="true" />
      {busy === slot ? "جارٍ الرفع…" : label}
      <input
        type="file"
        className="sr-only"
        disabled={busy !== null}
        accept={
          ASSET_SLOTS[slot] === "audio"
            ? "audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/ogg,.mp3,.m4a,.aac,.wav,.ogg"
            : "image/jpeg,image/png,image/webp"
        }
        onChange={(e) => {
          void upload(slot, e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );

  const slotError = (slot: AssetSlot) =>
    errors[slot] ? (
      <p role="alert" className="mt-3 font-medium text-clay">
        {errors[slot]}
      </p>
    ) : null;

  return (
    <section aria-labelledby="assets-title" className="mt-10">
      <h2 id="assets-title" className="font-display text-4xl font-bold leading-[1.6] text-palm">
        الأصوات والخلفيات
      </h2>

      <h3 className="mt-2 text-xl font-semibold text-palm">الأصوات</h3>
      <p className="max-w-3xl text-[0.95rem] text-ink/75">
        MP3 أو M4A أو WAV أو OGG، حتى ١٢ ميجابايت للملف. المتصفحات تمنع تشغيل أي صوت قبل أن يضغط الزائر، لذلك
        يبدأ الصوت عند ضغطه «ابدأ الافتتاحية»، ويستطيع كتمه من زر الصوت أعلى الصفحة.
      </p>

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        {AUDIO.map(({ slot, title, text, empty }) => {
          const url = assets[URL_KEY[slot]];
          return (
            <div key={slot} className="rounded-2xl bg-paper p-5 ring-1 ring-ink/10">
              <h4 className="text-lg font-semibold text-palm">{title}</h4>
              <p className="text-[0.95rem] text-ink/75">{text}</p>

              {url ? (
                <audio controls preload="none" src={url} aria-label={`معاينة ${title}`} className="mt-4 w-full" />
              ) : (
                <p className="mt-4 rounded-xl bg-dune/50 px-4 py-3 text-[0.95rem]">{empty}</p>
              )}

              {slot === "bgAudio" && (
                <div className="mt-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <label htmlFor="bg-volume" className="font-semibold">
                      مستوى الصوت الخلفي
                    </label>
                    <span className="text-sm text-ink/75" aria-live="polite">
                      {arNum(volume)}٪
                      {volumeState === "saving" && " · جارٍ الحفظ…"}
                      {volumeState === "saved" && " · حُفظ"}
                      {volumeState === "error" && " · تعذّر الحفظ، حرّك المؤشر مجددًا"}
                    </span>
                  </div>
                  <input
                    id="bg-volume"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={volume}
                    onChange={(e) => changeVolume(Number(e.target.value))}
                    className="mt-2 h-11 w-full cursor-pointer accent-flag"
                  />
                  <p className="text-sm text-ink/70">يُنصح بمستوى هادئ (٢٠–٤٠٪) حتى لا يزاحم القراءة.</p>
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                {picker(slot, url ? "استبدال الملف" : "رفع ملف صوتي", Upload)}
                {url && (
                  <button
                    type="button"
                    onClick={() => remove(slot)}
                    disabled={busy !== null}
                    className="btn btn-line !min-h-11 !px-4 text-[#7c2d12]"
                  >
                    <Trash2 className="size-5" aria-hidden="true" />
                    حذف الملف
                  </button>
                )}
              </div>
              {slotError(slot)}
            </div>
          );
        })}
      </div>

      <h3 className="mt-9 text-xl font-semibold text-palm">الخلفيات</h3>
      <p className="max-w-3xl text-[0.95rem] text-ink/75">
        JPG أو PNG أو WebP، حتى ٦ ميجابايت للصورة، ويُفضَّل أن تكون عرضية. تُضاف فوق الصورة طبقة داكنة تلقائيًا
        ليبقى النص واضحًا.
      </p>

      <div className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {IMAGES.map(({ slot, title, text, fallback }) => {
          const url = assets[URL_KEY[slot]];
          const shown = url ?? fallback;
          return (
            <div key={slot} className="overflow-hidden rounded-2xl bg-paper ring-1 ring-ink/10">
              <div
                role="img"
                aria-label={url ? `${title} الحالية (صورة مرفوعة)` : `${title} الافتراضية`}
                className="relative grid aspect-video place-items-center bg-night bg-cover bg-center text-sand"
                style={
                  shown
                    ? { backgroundImage: `url(${shown})` }
                    : { backgroundImage: "radial-gradient(60% 70% at 30% 45%, rgba(44,154,99,0.45), transparent 72%)" }
                }
              >
                <span
                  className={`absolute start-3 top-3 rounded-full px-3 py-1 text-sm font-medium ${
                    url ? "bg-glow text-night" : "bg-night/75 text-sand"
                  }`}
                >
                  {url ? "صورة مرفوعة" : "افتراضية"}
                </span>
                {!shown && <span className="text-[0.95rem] text-sand/85">الخلفية الخضراء</span>}
              </div>
              <div className="p-5">
                <h4 className="text-lg font-semibold text-palm">{title}</h4>
                <p className="text-[0.95rem] text-ink/75">{text}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {picker(slot, url ? "تغيير الصورة" : "رفع صورة", ImagePlus)}
                  {url && (
                    <button
                      type="button"
                      onClick={() => remove(slot)}
                      disabled={busy !== null}
                      className="btn btn-line !min-h-11 !px-4 text-palm"
                    >
                      <RotateCcw className="size-5" aria-hidden="true" />
                      الافتراضية
                    </button>
                  )}
                </div>
                {slotError(slot)}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
