"use client";

import { Brush, ImagePlus, PenLine, StickyNote, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import CardFace from "@/components/CardFace";
import DrawingPad, { type PadApi } from "@/components/DrawingPad";
import FingerprintButton from "@/components/FingerprintButton";
import {
  CARD_STYLES,
  LIMITS,
  ROLES,
  arNum,
  entryMediaType,
  type EntryType,
  type PublicEntry,
} from "@/lib/shared";

type Mode = "message" | "card" | "drawing" | "media";

const MODES: { id: Mode; label: string; hint: string; Icon: typeof PenLine }[] = [
  { id: "message", label: "رسالة", hint: "كلمات من القلب", Icon: PenLine },
  { id: "card", label: "بطاقة", hint: "عبارة بتصميم جاهز", Icon: StickyNote },
  { id: "drawing", label: "رسمة", hint: "ارسم بإصبعك", Icon: Brush },
  { id: "media", label: "صورة أو فيديو", hint: "من جهازك أو الكاميرا", Icon: ImagePlus },
];

const ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/x-m4v,video/quicktime,video/webm,video/ogg";

type Props = {
  slug: string;
  /** Largest video accepted, in megabytes (depends on where files are stored). */
  videoLimitMb: number;
  onSuccess: (entry: PublicEntry, total: number) => void;
};

type Errors = { body?: string; name?: string };
type Prepared =
  | { mode: "storage"; uploadUrl: string; headers: Record<string, string>; publicUrl: string }
  | { mode: "database" };

/** PUT a file straight to object storage, reporting progress. */
function putWithProgress(
  url: string,
  headers: Record<string, string>,
  body: Blob,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("upload")));
    xhr.onerror = () => reject(new Error("upload"));
    xhr.onabort = () => reject(new Error("upload"));
    xhr.send(body);
  });
}

export default function ParticipateForm({ slug, videoLimitMb, onSuccess }: Props) {
  const [mode, setMode] = useState<Mode>("message");
  const [message, setMessage] = useState("");
  const [cardText, setCardText] = useState("");
  const [cardStyle, setCardStyle] = useState<string>(CARD_STYLES[0].id);
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKind, setFileKind] = useState<"image" | "video" | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const [padKey, setPadKey] = useState(0);
  const [name, setName] = useState("");
  const [role, setRole] = useState(ROLES[0]);
  const [grade, setGrade] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [serverError, setServerError] = useState("");

  const padRef = useRef<PadApi | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const videoLimit = videoLimitMb * 1024 * 1024;

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const chooseMode = (next: Mode) => {
    setMode(next);
    setErrors((e) => ({ ...e, body: undefined }));
    setServerError("");
  };

  const pickFile = (picked: File | undefined) => {
    if (!picked) return;
    const info = entryMediaType(picked.name, picked.type);
    const reject = (body: string) => {
      setFile(null);
      setFileKind(null);
      setErrors((e) => ({ ...e, body }));
    };
    if (!info) {
      reject("صيغة الملف غير مدعومة. الصور: JPG أو PNG أو WebP أو GIF أو AVIF. المقاطع: MP4 أو MOV أو M4V أو WebM أو OGG.");
      return;
    }
    const sizeMb = arNum(Math.ceil(picked.size / 1024 / 1024));
    if (info.kind === "image" && picked.size > LIMITS.imageBytes) {
      reject(`حجم الصورة ${sizeMb} ميجابايت، والحد الأعلى ١٠. صغّرها ثم أعد الاختيار.`);
      return;
    }
    if (info.kind === "video" && picked.size > videoLimit) {
      reject(`حجم المقطع ${sizeMb} ميجابايت، والحد الأعلى ${arNum(videoLimitMb)}. جرّب مقطعًا أقصر.`);
      return;
    }
    setFile(picked);
    setFileKind(info.kind);
    setErrors((e) => ({ ...e, body: undefined }));
  };

  const validate = () => {
    const next: Errors = {};
    if (mode === "message" && message.trim().length < 3) next.body = "اكتب رسالتك أولًا، ولو بجملة واحدة.";
    if (mode === "card" && cardText.trim().length < 3) next.body = "اكتب عبارة البطاقة أولًا.";
    if (mode === "drawing" && !hasInk) next.body = "اللوحة فارغة. ارسم شيئًا لحماة الوطن ثم ضع بصمتك.";
    if (mode === "media" && !file) next.body = "اختر صورة أو مقطع فيديو من جهازك، أو التقط واحدًا الآن.";
    if (name.trim().length < 3) next.name = "اكتب اسمك الكامل ليظهر في شهادتك.";
    setErrors(next);
    setServerError("");
    if (next.body) {
      bodyRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      bodyRef.current?.querySelector<HTMLElement>("textarea, input[type=file]")?.focus({ preventScroll: true });
    } else if (next.name) {
      nameRef.current?.focus();
    }
    return !next.body && !next.name;
  };

  /** Uploads the file (directly to object storage when available) and fills the form fields. */
  const attach = async (fd: FormData, blob: Blob, fileName: string, contentType: string) => {
    let prepared: Prepared;
    try {
      const res = await fetch(`/api/m/${slug}/uploads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName, contentType, size: blob.size }),
      });
      const data = (await res.json().catch(() => null)) as (Prepared & { error?: string }) | null;
      if (!res.ok || !data) throw new Error(data?.error ?? "تعذّر تجهيز رفع الملف. أعد المحاولة بعد لحظات.");
      prepared = data;
    } catch (err) {
      if (err instanceof TypeError) {
        throw new Error("انقطع الاتصال قبل رفع الملف. تحقق من الإنترنت ثم أعد الضغط على البصمة.");
      }
      throw err;
    }

    if (prepared.mode === "storage") {
      setProgress(0);
      try {
        await putWithProgress(prepared.uploadUrl, prepared.headers, blob, setProgress);
      } catch {
        throw new Error("لم يكتمل رفع الملف. تحقق من الاتصال ثم أعد الضغط على البصمة.");
      }
      fd.set("mediaUrl", prepared.publicUrl);
    } else {
      fd.set("file", blob, fileName);
    }
  };

  const submit = async () => {
    setBusy(true);
    setServerError("");
    setProgress(null);
    try {
      const fd = new FormData();
      let type: EntryType = "message";
      fd.set("name", name.trim());
      fd.set("role", role);
      fd.set("grade", grade.trim());

      if (mode === "message") {
        fd.set("text", message);
      } else if (mode === "card") {
        type = "card";
        fd.set("text", cardText);
        fd.set("cardStyle", cardStyle);
      } else if (mode === "drawing") {
        type = "drawing";
        const blob = await padRef.current?.toBlob();
        if (!blob) throw new Error("تعذّر حفظ الرسمة. أعد المحاولة.");
        fd.set("text", caption);
        await attach(fd, blob, "drawing.png", "image/png");
      } else if (file && fileKind) {
        type = fileKind;
        fd.set("text", caption);
        await attach(fd, file, file.name, file.type);
      }
      fd.set("type", type);

      let res: Response;
      try {
        res = await fetch(`/api/m/${slug}/entries`, { method: "POST", body: fd });
      } catch {
        throw new Error("انقطع الاتصال قبل وصول مشاركتك. تحقق من الإنترنت ثم أعد الضغط على البصمة.");
      }
      const data = (await res.json().catch(() => null)) as
        | { entry?: PublicEntry; total?: number; error?: string }
        | null;
      if (!res.ok || !data?.entry) {
        throw new Error(data?.error ?? "لم نتمكن من حفظ مشاركتك. أعد المحاولة بعد لحظات.");
      }

      onSuccess(data.entry, data.total ?? 0);
      setMessage("");
      setCardText("");
      setCaption("");
      setFile(null);
      setFileKind(null);
      setHasInk(false);
      setPadKey((k) => k + 1);
      setName("");
      setRole(ROLES[0]);
      setGrade("");
      setErrors({});
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "لم نتمكن من حفظ مشاركتك. أعد المحاولة.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const bodyErrorId = "share-body-error";
  const counter = (value: string, max: number) => (
    <span className="text-sm text-ink/65" aria-hidden="true">
      {arNum(value.length)} / {arNum(max)}
    </span>
  );

  const busyLabel =
    progress === null
      ? undefined
      : progress >= 1
        ? "اكتمل الرفع، جارٍ حفظ مشاركتك…"
        : `جارٍ رفع الملف… ${arNum(Math.round(progress * 100))}٪`;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && validate()) void submit();
      }}
      className="overflow-hidden rounded-3xl bg-paper shadow-[0_30px_70px_-40px_rgba(19,35,29,0.55)] ring-1 ring-ink/10"
    >
      <div className="p-5 sm:p-9">
        <fieldset>
          <legend className="text-xl font-semibold text-palm">١. اختر طريقة المشاركة</legend>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {MODES.map(({ id, label, hint, Icon }) => {
              const active = mode === id;
              return (
                <label
                  key={id}
                  className={`relative flex cursor-pointer flex-col items-start gap-1 rounded-2xl border-2 px-4 py-4 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brass ${
                    active
                      ? "border-flag bg-flag text-white"
                      : "border-ink/15 bg-white/60 text-ink hover:border-flag/60"
                  }`}
                >
                  <input
                    type="radio"
                    name="mode"
                    value={id}
                    checked={active}
                    onChange={() => chooseMode(id)}
                    className="sr-only"
                  />
                  <Icon className={`size-6 ${active ? "text-glow" : "text-flag"}`} aria-hidden="true" />
                  <span className="mt-1 text-lg font-semibold leading-snug">{label}</span>
                  <span className={`text-sm ${active ? "text-white/85" : "text-ink/70"}`}>{hint}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div ref={bodyRef} className="mt-7">
          {mode === "message" && (
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="share-message" className="font-semibold">
                  رسالتك إلى حماة الوطن وأسرهم
                </label>
                {counter(message, LIMITS.message)}
              </div>
              <textarea
                id="share-message"
                rows={5}
                maxLength={LIMITS.message}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                aria-invalid={Boolean(errors.body)}
                aria-describedby={errors.body ? bodyErrorId : undefined}
                placeholder="مثال: شكرًا لأنكم تسهرون على حدود الوطن لننام آمنين…"
                className="field mt-2 resize-y leading-loose"
              />
            </div>
          )}

          {mode === "card" && (
            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="share-card" className="font-semibold">
                    عبارة البطاقة
                  </label>
                  {counter(cardText, LIMITS.card)}
                </div>
                <textarea
                  id="share-card"
                  rows={3}
                  maxLength={LIMITS.card}
                  value={cardText}
                  onChange={(e) => setCardText(e.target.value)}
                  aria-invalid={Boolean(errors.body)}
                  aria-describedby={errors.body ? bodyErrorId : undefined}
                  placeholder="مثال: أنتم العزّ وأنتم الفخر"
                  className="field mt-2 resize-none leading-loose"
                />
                <fieldset className="mt-4">
                  <legend className="font-semibold">تصميم البطاقة</legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {CARD_STYLES.map((s) => (
                      <label
                        key={s.id}
                        className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 py-1 ps-1.5 pe-4 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brass ${
                          cardStyle === s.id ? "border-flag bg-flag/10" : "border-ink/15 hover:border-ink/40"
                        }`}
                      >
                        <input
                          type="radio"
                          name="cardStyle"
                          value={s.id}
                          checked={cardStyle === s.id}
                          onChange={() => setCardStyle(s.id)}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={`card-face card-${s.id} !min-h-0 !p-0 size-8 rounded-full ring-1 ring-ink/15`}
                        />
                        {s.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
              <div aria-label="معاينة البطاقة" className="overflow-hidden rounded-2xl ring-1 ring-ink/10">
                <CardFace
                  style={cardStyle}
                  text={cardText.trim() || "عبارتك تظهر هنا"}
                  className={`h-full ${cardText.trim() ? "" : "[&>p]:opacity-60"}`}
                />
              </div>
            </div>
          )}

          <div hidden={mode !== "drawing"}>
            <p className="mb-2 font-semibold">ارسم لحماة الوطن</p>
            <DrawingPad
              key={padKey}
              apiRef={padRef}
              invalid={mode === "drawing" && Boolean(errors.body)}
              onInk={(ink) => {
                setHasInk(ink);
                if (ink) setErrors((e) => ({ ...e, body: undefined }));
              }}
            />
          </div>

          {mode === "media" && (
            <div>
              <label htmlFor="share-file" className="font-semibold">
                صورة أو مقطع فيديو
              </label>
              <p id="share-file-hint" className="text-sm text-ink/70">
                الصور: JPG أو PNG أو WebP أو GIF أو AVIF، حتى ١٠ ميجابايت. المقاطع: MP4 أو MOV أو M4V أو WebM أو
                OGG، حتى {arNum(videoLimitMb)} ميجابايت.
              </p>
              <input
                ref={fileRef}
                id="share-file"
                type="file"
                accept={ACCEPT}
                onChange={(e) => {
                  pickFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
                aria-invalid={Boolean(errors.body)}
                aria-describedby={errors.body ? bodyErrorId : "share-file-hint"}
                className="sr-only"
              />
              {previewUrl && file ? (
                <div className="mt-3">
                  {fileKind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={previewUrl}
                      alt="معاينة الصورة المختارة"
                      className="max-h-[420px] w-full rounded-2xl bg-night/5 object-contain ring-1 ring-ink/10"
                    />
                  ) : (
                    <video src={previewUrl} controls playsInline className="aspect-video w-full rounded-2xl bg-night" />
                  )}
                  <p className="mt-2 text-sm text-ink/70 [overflow-wrap:anywhere]">
                    <bdi>{file.name}</bdi> · {arNum((file.size / 1024 / 1024).toFixed(1))} ميجابايت
                  </p>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="mt-1 min-h-11 font-medium text-flag underline underline-offset-4"
                  >
                    اختيار ملف آخر
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className={`mt-3 flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors hover:border-flag hover:bg-flag/5 ${
                    errors.body ? "border-clay" : "border-ink/25"
                  }`}
                >
                  <Upload className="size-8 text-flag" aria-hidden="true" />
                  <span className="text-lg font-semibold">اختر صورة أو مقطعًا</span>
                  <span className="text-sm text-ink/70">من الجوال يمكنك التصوير مباشرة</span>
                </button>
              )}
            </div>
          )}

          {(mode === "drawing" || mode === "media") && (
            <div className="mt-5">
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor="share-caption" className="font-semibold">
                  وصف قصير <span className="font-normal text-ink/65">(اختياري)</span>
                </label>
                {counter(caption, LIMITS.caption)}
              </div>
              <input
                id="share-caption"
                type="text"
                maxLength={LIMITS.caption}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                className="field mt-2"
              />
            </div>
          )}

          {errors.body && (
            <p id={bodyErrorId} role="alert" className="mt-3 font-medium text-clay">
              {errors.body}
            </p>
          )}
        </div>

        <fieldset className="mt-9 border-t border-ink/10 pt-7">
          <legend className="float-start mb-4 w-full text-xl font-semibold text-palm">٢. اسمك في الشهادة</legend>
          <div className="clear-both grid gap-4 sm:grid-cols-[1.6fr_0.9fr_0.9fr]">
            <div>
              <label htmlFor="share-name" className="font-semibold">
                الاسم الكامل
              </label>
              <input
                ref={nameRef}
                id="share-name"
                type="text"
                autoComplete="name"
                maxLength={LIMITS.name}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (errors.name) setErrors((er) => ({ ...er, name: undefined }));
                }}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "share-name-error" : "share-name-hint"}
                className="field mt-2"
              />
              {errors.name ? (
                <p id="share-name-error" role="alert" className="mt-2 font-medium text-clay">
                  {errors.name}
                </p>
              ) : (
                <p id="share-name-hint" className="mt-2 text-sm text-ink/70">
                  يُكتب في الشهادة كما تدخله هنا.
                </p>
              )}
            </div>
            <div>
              <label htmlFor="share-role" className="font-semibold">
                الصفة
              </label>
              <select
                id="share-role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="field mt-2"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="share-grade" className="font-semibold">
                الصف <span className="font-normal text-ink/65">(اختياري)</span>
              </label>
              <input
                id="share-grade"
                type="text"
                maxLength={LIMITS.grade}
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                placeholder="الخامس / ب"
                className="field mt-2"
              />
            </div>
          </div>
        </fieldset>
      </div>

      <div className="sadu sadu-sm" aria-hidden="true" />
      <div className="bg-palm px-5 py-9 text-center text-sand sm:px-9">
        <h3 className="text-xl font-semibold">٣. ضع بصمة الوفاء</h3>
        <p className="mx-auto mt-1 mb-6 max-w-md text-sand/85">
          ببصمتك تُرسَل مشاركتك، وتضيء خلية جديدة في خريطة المملكة، وتصدر شهادتك فورًا.
        </p>
        <FingerprintButton onStart={validate} onComplete={() => void submit()} busy={busy} busyLabel={busyLabel} />
        {progress !== null && (
          <div
            role="progressbar"
            aria-label="تقدّم رفع الملف"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="mx-auto mt-4 h-2 w-full max-w-xs overflow-hidden rounded-full bg-sand/20"
          >
            <div
              className="h-full origin-right rounded-full bg-glow transition-transform duration-200"
              style={{ transform: `scaleX(${Math.max(0.02, progress)})` }}
            />
          </div>
        )}
        {serverError && (
          <p role="alert" className="mx-auto mt-5 max-w-md rounded-xl bg-[#fbe4da] px-4 py-3 font-medium text-[#7c2d12]">
            {serverError}
          </p>
        )}
      </div>
    </form>
  );
}
