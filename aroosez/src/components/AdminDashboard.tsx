"use client";

import { Check, Copy, ExternalLink, Eye, EyeOff, LogOut, Search, Trash2, Video } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import AssetsPanel from "@/components/AssetsPanel";
import { copyText } from "@/lib/copy";
import {
  CARD_STYLE_IDS,
  TYPE_LABEL,
  arDate,
  arNum,
  type EntryType,
  type InitiativeInfo,
  type PublicEntry,
} from "@/lib/shared";

type Props = { slug: string; schoolName: string; needsSetup: boolean };
type Owner = { ownerName: string; ownerRole: string; city: string };
type StorageStatus = { provider: "supabase" | "r2" | null; ok: boolean; error?: string };
type Data = { initiative: InitiativeInfo; entries: PublicEntry[]; storage?: StorageStatus };
type TypeFilter = "all" | EntryType;
type StatusFilter = "all" | "visible" | "hidden";

class SessionExpired extends Error {}

export default function AdminDashboard({ slug, schoolName, needsSetup }: Props) {
  const storageKey = `yz-admin-${slug}`;
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");

  const [passcode, setPasscode] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [setupMode, setSetupMode] = useState(needsSetup);
  const [showPass, setShowPass] = useState(false);
  const [owner, setOwner] = useState<Owner>({ ownerName: "", ownerRole: "", city: "" });
  const [savingOwner, setSavingOwner] = useState(false);
  const [ownerSaved, setOwnerSaved] = useState(false);
  const [ownerError, setOwnerError] = useState("");

  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [savingSetting, setSavingSetting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    try {
      setToken(window.sessionStorage.getItem(storageKey));
    } catch {
      /* storage unavailable: the token lives in memory only */
    }
    setReady(true);
  }, [storageKey]);

  const forget = useCallback(() => {
    setToken(null);
    setData(null);
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
  }, [storageKey]);

  const api = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      let res: Response;
      try {
        res = await fetch(`/api/m/${slug}/admin${path}`, {
          ...init,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        });
      } catch {
        throw new Error("انقطع الاتصال. تحقق من الإنترنت ثم أعد المحاولة.");
      }
      const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
      if (res.status === 401) throw new SessionExpired(json?.error ?? "انتهت الجلسة.");
      if (!res.ok || !json) throw new Error(json?.error ?? "تعذّر تنفيذ العملية. أعد المحاولة.");
      return json;
    },
    [slug, token],
  );

  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof SessionExpired) {
        forget();
        setLoginError("انتهت الجلسة. أدخل رمز لوحة التحكم من جديد.");
      } else {
        setNotice(err instanceof Error ? err.message : "تعذّر تنفيذ العملية.");
      }
    },
    [forget],
  );

  useEffect(() => {
    if (!token) return;
    let alive = true;
    setLoadError("");
    api<Data>("")
      .then((d) => {
        if (!alive) return;
        setData(d);
        setOwner({ ownerName: d.initiative.ownerName, ownerRole: d.initiative.ownerRole, city: d.initiative.city });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        if (err instanceof SessionExpired) {
          forget();
          setLoginError("انتهت الجلسة. أدخل رمز لوحة التحكم من جديد.");
        } else {
          setLoadError(err instanceof Error ? err.message : "تعذّر تحميل المشاركات.");
        }
      });
    return () => {
      alive = false;
    };
  }, [token, api, forget]);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginBusy) return;
    if (setupMode ? passcode.length < 6 : !passcode) {
      setLoginError(setupMode ? "اختر رمزًا من ٦ خانات على الأقل." : "أدخل رمز لوحة التحكم.");
      return;
    }
    setLoginBusy(true);
    setLoginError("");
    try {
      const res = await fetch(`/api/m/${slug}/admin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(setupMode ? { setup: true, passcode, ...owner } : { passcode }),
      });
      const json = (await res.json().catch(() => null)) as
        | { token?: string; error?: string; needsSetup?: boolean }
        | null;
      if (!res.ok || !json?.token) {
        if (res.status === 409 && typeof json?.needsSetup === "boolean") {
          setSetupMode(json.needsSetup);
          setPasscode("");
        }
        setLoginError(json?.error ?? "تعذّر الدخول. أعد المحاولة.");
        return;
      }
      setSetupMode(false);
      setShowPass(false);
      try {
        window.sessionStorage.setItem(storageKey, json.token);
      } catch {
        /* ignore */
      }
      setPasscode("");
      setToken(json.token);
    } catch {
      setLoginError("انقطع الاتصال. تحقق من الإنترنت ثم أعد المحاولة.");
    } finally {
      setLoginBusy(false);
    }
  };

  const logout = async () => {
    try {
      await api("", { method: "DELETE" });
    } catch {
      /* signing out locally is enough */
    }
    forget();
  };

  const setHidden = async (entry: PublicEntry, hidden: boolean) => {
    setBusyId(entry.id);
    setNotice("");
    try {
      await api(`/entries/${entry.id}`, { method: "PATCH", body: JSON.stringify({ hidden }) });
      setData((d) => d && { ...d, entries: d.entries.map((e) => (e.id === entry.id ? { ...e, hidden } : e)) });
    } catch (err) {
      handleError(err);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (entry: PublicEntry) => {
    setBusyId(entry.id);
    setNotice("");
    try {
      await api(`/entries/${entry.id}`, { method: "DELETE" });
      setData((d) => d && { ...d, entries: d.entries.filter((e) => e.id !== entry.id) });
      setConfirmId(null);
    } catch (err) {
      handleError(err);
    } finally {
      setBusyId(null);
    }
  };

  const toggleApproval = async () => {
    if (!data || savingSetting) return;
    const next = !data.initiative.requireApproval;
    setSavingSetting(true);
    setNotice("");
    try {
      await api("", { method: "PATCH", body: JSON.stringify({ requireApproval: next }) });
      setData((d) => d && { ...d, initiative: { ...d.initiative, requireApproval: next } });
    } catch (err) {
      handleError(err);
    } finally {
      setSavingSetting(false);
    }
  };

  const saveOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingOwner) return;
    setSavingOwner(true);
    setOwnerError("");
    setOwnerSaved(false);
    try {
      const res = await api<{ initiative: InitiativeInfo }>("", { method: "PATCH", body: JSON.stringify(owner) });
      setData((d) => d && { ...d, initiative: res.initiative });
      setOwner({
        ownerName: res.initiative.ownerName,
        ownerRole: res.initiative.ownerRole,
        city: res.initiative.city,
      });
      setOwnerSaved(true);
    } catch (err) {
      if (err instanceof SessionExpired) handleError(err);
      else setOwnerError(err instanceof Error ? err.message : "تعذّر حفظ البيانات. أعد المحاولة.");
    } finally {
      setSavingOwner(false);
    }
  };

  const ownerField = (key: keyof Owner, value: string) => {
    setOwner((o) => ({ ...o, [key]: value }));
    setOwnerSaved(false);
  };

  const stats = useMemo(() => {
    const list = data?.entries ?? [];
    const hidden = list.filter((e) => e.hidden).length;
    return { total: list.length, visible: list.length - hidden, hidden };
  }, [data]);

  const shown = useMemo(() => {
    const q = query.trim();
    return (data?.entries ?? []).filter(
      (e) =>
        (typeFilter === "all" || e.type === typeFilter) &&
        (statusFilter === "all" || (statusFilter === "hidden" ? e.hidden : !e.hidden)) &&
        (!q || e.name.includes(q) || e.text.includes(q) || e.grade.includes(q)),
    );
  }, [data, typeFilter, statusFilter, query]);

  const publicUrl = `${origin}/`;

  /* ---------- sign in / first-run setup ---------- */
  if (!ready || !token) {
    const darkLabel = "font-semibold";
    return (
      <main className="grid min-h-screen place-items-center bg-night px-5 py-10 text-sand">
        <div className="w-full max-w-md">
          <p className="font-display text-[1.7rem] font-bold text-glow">يا مال العز</p>
          <h1 className="mt-3 font-display text-4xl font-bold leading-[1.6]">
            {setupMode ? "إعداد لوحة التحكم" : "لوحة التحكم"}
          </h1>
          <p className="text-sand/85">{schoolName}</p>

          {setupMode && (
            <p className="mt-5 rounded-2xl bg-sand/10 p-4 leading-relaxed">
              هذه أول مرة تُفتح فيها اللوحة. اختر رمزًا تدخل به لاحقًا، وأضف بيانات المشرف لتظهر في الشهادات.
              بيانات المشرف اختيارية ويمكن تعديلها من داخل اللوحة.
            </p>
          )}

          <form onSubmit={login} noValidate className="mt-7 space-y-5">
            <div>
              <label htmlFor="admin-pass" className={darkLabel}>
                رمز لوحة التحكم
              </label>
              <div className="relative mt-2">
                <input
                  id="admin-pass"
                  type={showPass ? "text" : "password"}
                  dir="ltr"
                  autoComplete={setupMode ? "new-password" : "current-password"}
                  maxLength={64}
                  value={passcode}
                  onChange={(e) => {
                    setPasscode(e.target.value);
                    setLoginError("");
                  }}
                  aria-invalid={Boolean(loginError)}
                  aria-describedby={loginError ? "admin-pass-error" : "admin-pass-hint"}
                  disabled={!ready}
                  className="field pl-14 text-left"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-pressed={showPass}
                  aria-label={showPass ? "إخفاء الرمز" : "إظهار الرمز"}
                  className="absolute inset-y-0 left-1 grid w-11 place-items-center text-ink/70 hover:text-ink"
                >
                  {showPass ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
                </button>
              </div>
              {loginError ? (
                <p id="admin-pass-error" role="alert" className="mt-2 font-medium text-[#f6b9a2]">
                  {loginError}
                </p>
              ) : (
                <p id="admin-pass-hint" className="mt-2 text-sm text-sand/75">
                  {setupMode
                    ? "٦ خانات على الأقل. احتفظ به، فلا يمكن استرجاعه إذا نُسي."
                    : "هو الرمز الذي اختير عند إعداد اللوحة."}
                </p>
              )}
            </div>

            {setupMode && (
              <>
                <div>
                  <label htmlFor="setup-owner" className={darkLabel}>
                    اسم المشرف على المبادرة <span className="font-normal text-sand/70">(اختياري)</span>
                  </label>
                  <input
                    id="setup-owner"
                    type="text"
                    autoComplete="name"
                    maxLength={60}
                    value={owner.ownerName}
                    onChange={(e) => ownerField("ownerName", e.target.value)}
                    className="field mt-2"
                  />
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="setup-role" className={darkLabel}>
                      الصفة <span className="font-normal text-sand/70">(اختياري)</span>
                    </label>
                    <input
                      id="setup-role"
                      type="text"
                      maxLength={30}
                      placeholder="رائد النشاط"
                      value={owner.ownerRole}
                      onChange={(e) => ownerField("ownerRole", e.target.value)}
                      className="field mt-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-city" className={darkLabel}>
                      المدينة <span className="font-normal text-sand/70">(اختياري)</span>
                    </label>
                    <input
                      id="setup-city"
                      type="text"
                      maxLength={40}
                      value={owner.city}
                      onChange={(e) => ownerField("city", e.target.value)}
                      className="field mt-2"
                    />
                  </div>
                </div>
              </>
            )}

            <button type="submit" disabled={loginBusy || !ready} className="btn btn-gold w-full text-lg">
              {loginBusy ? "جارٍ التحقق…" : setupMode ? "احفظ الرمز وافتح اللوحة" : "دخول"}
            </button>
            <p className="text-center">
              <Link href="/" className="text-sand/85 underline underline-offset-4 hover:text-glow">
                العودة إلى صفحة المبادرة
              </Link>
            </p>
          </form>
        </div>
      </main>
    );
  }

  /* ---------- dashboard ---------- */
  const chip = (active: boolean) =>
    `min-h-11 rounded-full border px-4 text-[0.95rem] font-medium transition-colors ${
      active ? "border-palm bg-palm text-sand" : "border-ink/20 hover:border-ink/50"
    }`;

  return (
    <div className="min-h-screen">
      <header className="bg-night text-sand">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
          <div className="min-w-0">
            <p className="font-display text-2xl font-bold leading-[1.5] text-glow">لوحة التحكم</p>
            <h1 className="truncate text-sand/90">{schoolName}</h1>
          </div>
          <div className="ms-auto flex flex-wrap gap-2">
            <Link href="/" target="_blank" className="btn btn-line !min-h-11 !px-4">
              <ExternalLink className="size-5" aria-hidden="true" />
              صفحة المبادرة
            </Link>
            <button type="button" onClick={logout} className="btn btn-line !min-h-11 !px-4">
              <LogOut className="size-5" aria-hidden="true" />
              خروج
            </button>
          </div>
        </div>
        <div className="sadu sadu-sm" aria-hidden="true" />
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">
        {loadError && (
          <p role="alert" className="mb-6 rounded-xl bg-[#fbe4da] px-4 py-3 font-medium text-[#7c2d12]">
            {loadError}{" "}
            <button type="button" onClick={() => window.location.reload()} className="underline underline-offset-4">
              أعد التحميل
            </button>
          </p>
        )}

        {!data && !loadError && <p className="py-20 text-center text-lg text-ink/75">جارٍ تحميل المشاركات…</p>}

        {data && (
          <>
            <dl className="grid grid-cols-2 rounded-2xl bg-paper ring-1 ring-ink/10 sm:grid-cols-4">
              {[
                ["بصمات الوفاء", stats.total],
                ["ظاهرة في الجدارية", stats.visible],
                [data.initiative.requireApproval ? "بانتظار الاعتماد أو مخفية" : "مخفية", stats.hidden],
                ["أمّنوا على الدعاء", data.initiative.prayers],
              ].map(([label, value]) => (
                <div key={label} className="border-ink/15 px-5 py-5 sm:border-s sm:first:border-s-0">
                  <dt className="text-[0.95rem] text-ink/75">{label}</dt>
                  <dd className="text-5xl font-bold leading-[1.4] text-palm">{arNum(value)}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <section aria-labelledby="link-title" className="rounded-2xl bg-paper p-5 ring-1 ring-ink/10">
                <h2 id="link-title" className="text-xl font-semibold text-palm">
                  رابط المبادرة
                </h2>
                <p className="text-[0.95rem] text-ink/75">يفتحه الجميع دون تسجيل دخول.</p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    readOnly
                    dir="ltr"
                    aria-label="رابط المبادرة"
                    value={publicUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="field text-start"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (await copyText(publicUrl)) {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 2200);
                      }
                    }}
                    className="btn btn-green shrink-0"
                  >
                    {copied ? <Check className="size-5" aria-hidden="true" /> : <Copy className="size-5" aria-hidden="true" />}
                    {copied ? "تم النسخ" : "انسخ"}
                  </button>
                </div>
              </section>

              <section aria-labelledby="approval-title" className="rounded-2xl bg-paper p-5 ring-1 ring-ink/10">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 id="approval-title" className="text-xl font-semibold text-palm">
                      اعتماد المشاركات قبل النشر
                    </h2>
                    <p id="approval-desc" className="text-[0.95rem] text-ink/75">
                      {data.initiative.requireApproval
                        ? "مفعّل: المشاركات الجديدة تبقى مخفية حتى تُظهرها من هنا. الشهادة تصدر للمشارك فورًا."
                        : "غير مفعّل: المشاركات الجديدة تظهر في الجدارية مباشرة، ويمكنك إخفاؤها أو حذفها لاحقًا."}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={data.initiative.requireApproval}
                    aria-labelledby="approval-title"
                    aria-describedby="approval-desc"
                    onClick={toggleApproval}
                    disabled={savingSetting}
                    className={`relative mt-1 h-8 w-14 shrink-0 rounded-full transition-colors ${
                      data.initiative.requireApproval ? "bg-flag" : "bg-ink/25"
                    }`}
                  >
                    <span
                      className={`absolute top-1 size-6 rounded-full bg-white shadow transition-[inset-inline-start] ${
                        data.initiative.requireApproval ? "start-7" : "start-1"
                      }`}
                    />
                  </button>
                </div>
              </section>
            </div>

            <section aria-labelledby="owner-title" className="mt-6 rounded-2xl bg-paper p-5 ring-1 ring-ink/10">
              <h2 id="owner-title" className="text-xl font-semibold text-palm">
                بيانات المشرف في الشهادات
              </h2>
              <p className="text-[0.95rem] text-ink/75">
                تظهر في خانة «بإشراف» وتاريخ التحرير في كل شهادة. إن تُرك الاسم فارغًا كُتب «إدارة المدرسة».
              </p>
              <form onSubmit={saveOwner} noValidate className="mt-4 grid gap-4 sm:grid-cols-[1.4fr_1fr_1fr_auto] sm:items-end">
                <div>
                  <label htmlFor="owner-name" className="font-semibold">
                    اسم المشرف
                  </label>
                  <input
                    id="owner-name"
                    type="text"
                    autoComplete="name"
                    maxLength={60}
                    value={owner.ownerName}
                    onChange={(e) => ownerField("ownerName", e.target.value)}
                    className="field mt-2"
                  />
                </div>
                <div>
                  <label htmlFor="owner-role" className="font-semibold">
                    الصفة
                  </label>
                  <input
                    id="owner-role"
                    type="text"
                    maxLength={30}
                    placeholder="رائد النشاط"
                    value={owner.ownerRole}
                    onChange={(e) => ownerField("ownerRole", e.target.value)}
                    className="field mt-2"
                  />
                </div>
                <div>
                  <label htmlFor="owner-city" className="font-semibold">
                    المدينة
                  </label>
                  <input
                    id="owner-city"
                    type="text"
                    maxLength={40}
                    value={owner.city}
                    onChange={(e) => ownerField("city", e.target.value)}
                    className="field mt-2"
                  />
                </div>
                <button type="submit" disabled={savingOwner} className="btn btn-green">
                  {savingOwner ? "جارٍ الحفظ…" : "حفظ"}
                </button>
              </form>
              <p aria-live="polite" className="mt-3 min-h-7 font-medium">
                {ownerError ? (
                  <span role="alert" className="text-clay">
                    {ownerError}
                  </span>
                ) : ownerSaved ? (
                  <span className="inline-flex items-center gap-2 text-flag">
                    <Check className="size-5" aria-hidden="true" />
                    حُفظت البيانات، وستظهر في الشهادات الجديدة والقديمة.
                  </span>
                ) : null}
              </p>
            </section>

            <section
              aria-labelledby="storage-title"
              className={`mt-6 rounded-2xl p-5 ring-1 ${
                data.storage?.ok
                  ? "bg-flag/8 ring-flag/25"
                  : data.storage?.provider
                    ? "bg-[#fbe4da] ring-clay/30"
                    : "bg-dune/60 ring-ink/10"
              }`}
            >
              <h2 id="storage-title" className="text-xl font-semibold text-palm">
                تخزين الصور والمقاطع
              </h2>
              {data.storage?.ok ? (
                <p className="mt-1 leading-relaxed">
                  التخزين السحابي مفعّل (
                  {data.storage.provider === "supabase" ? "Supabase Storage" : "Cloudflare R2"}). الملفات تُرفع من
                  جهاز المشارك مباشرة إليه، ويُحفظ في قاعدة البيانات الرابط فقط مع الاسم والصف والوصف.
                </p>
              ) : data.storage?.provider ? (
                <p className="mt-1 leading-relaxed text-[#7c2d12]">
                  مفاتيح {data.storage.provider === "supabase" ? "Supabase Storage" : "Cloudflare R2"} مضافة لكن
                  الاتصال لم ينجح{data.storage.error ? ` (${data.storage.error})` : ""}. إلى أن يُصحَّح الإعداد تُحفظ
                  الملفات الجديدة في قاعدة البيانات.
                </p>
              ) : (
                <p className="mt-1 leading-relaxed">
                  التخزين السحابي غير مفعّل بعد. بعد إضافة مفاتيح Supabase Storage أو Cloudflare R2 إلى إعدادات
                  الموقع تُرفع الملفات مباشرة إليه ويُحفظ الرابط فقط. إلى ذلك الحين تُحفظ الملفات في قاعدة البيانات
                  (ثنائية لا Base64)، والمقاطع حتى ٢٥ ميجابايت.
                </p>
              )}
            </section>

            <AssetsPanel
              slug={slug}
              token={token}
              initiative={data.initiative}
              onChange={(initiative) => setData((d) => d && { ...d, initiative })}
              onExpired={() => handleError(new SessionExpired("انتهت الجلسة."))}
            />

            <section aria-labelledby="entries-title" className="mt-10">
              <h2 id="entries-title" className="font-display text-4xl font-bold leading-[1.6] text-palm">
                المشاركات
              </h2>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {(["all", "message", "card", "drawing", "image", "video"] as TypeFilter[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={typeFilter === t}
                    onClick={() => setTypeFilter(t)}
                    className={chip(typeFilter === t)}
                  >
                    {t === "all" ? "كل الأنواع" : TYPE_LABEL[t]}
                  </button>
                ))}
                <span className="mx-1 hidden h-6 w-px bg-ink/20 sm:block" aria-hidden="true" />
                {(
                  [
                    ["all", "الكل"],
                    ["visible", "الظاهرة"],
                    ["hidden", "المخفية"],
                  ] as [StatusFilter, string][]
                ).map(([s, label]) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={statusFilter === s}
                    onClick={() => setStatusFilter(s)}
                    className={chip(statusFilter === s)}
                  >
                    {label}
                  </button>
                ))}
                <div className="relative ms-auto w-full sm:w-64">
                  <Search className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-ink/55" aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="بحث باسم المشارك أو نص المشاركة"
                    placeholder="ابحث بالاسم أو النص"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="field ps-10"
                  />
                </div>
              </div>

              {notice && (
                <p role="alert" className="mt-4 rounded-xl bg-[#fbe4da] px-4 py-3 font-medium text-[#7c2d12]">
                  {notice}
                </p>
              )}

              {shown.length === 0 ? (
                <div className="mt-6 rounded-2xl border-2 border-dashed border-ink/20 px-6 py-14 text-center">
                  <p className="text-xl font-semibold text-palm">
                    {stats.total === 0 ? "لم تصل أي مشاركة بعد" : "لا توجد مشاركات تطابق هذه التصفية"}
                  </p>
                  <p className="mt-1 text-ink/75">
                    {stats.total === 0
                      ? "شارك رابط المبادرة مع الطلاب والمنسوبين، وستظهر مشاركاتهم هنا فور وصولها."
                      : "غيّر النوع أو الحالة، أو امسح نص البحث."}
                  </p>
                </div>
              ) : (
                <ul className="mt-6 space-y-3">
                  {shown.map((entry) => {
                    const busy = busyId === entry.id;
                    const cardId = CARD_STYLE_IDS.includes(entry.cardStyle) ? entry.cardStyle : CARD_STYLE_IDS[0];
                    return (
                      <li
                        key={entry.id}
                        className={`grid gap-4 rounded-2xl bg-paper p-4 ring-1 ring-ink/10 sm:grid-cols-[112px_1fr_auto] sm:items-center ${
                          entry.hidden ? "opacity-80" : ""
                        }`}
                      >
                        <div className="hidden sm:block">
                          {(entry.type === "drawing" || entry.type === "image") && entry.mediaUrl ? (
                            <a href={entry.mediaUrl} target="_blank" rel="noopener noreferrer" aria-label={`فتح ملف ${entry.name}`}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={entry.mediaUrl} alt="" loading="lazy" className="aspect-[3/2] w-28 rounded-lg bg-white object-contain ring-1 ring-ink/10" />
                            </a>
                          ) : entry.type === "video" && entry.mediaUrl ? (
                            <a
                              href={entry.mediaUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="grid aspect-[3/2] w-28 place-items-center rounded-lg bg-night text-glow"
                              aria-label={`تشغيل مقطع ${entry.name}`}
                            >
                              <Video className="size-7" aria-hidden="true" />
                            </a>
                          ) : entry.type === "card" ? (
                            <div aria-hidden="true" className={`card-face card-${cardId} !min-h-0 !p-0 aspect-[3/2] w-28 rounded-lg`} />
                          ) : (
                            <div aria-hidden="true" className="grid aspect-[3/2] w-28 place-items-center rounded-lg bg-dune/70 font-display text-5xl leading-none text-bronze">
                              ”
                            </div>
                          )}
                        </div>

                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="font-semibold text-palm">{entry.name}</span>
                            <span className="rounded-full bg-flag/10 px-2.5 py-0.5 text-sm font-medium text-flag">
                              {TYPE_LABEL[entry.type]}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${
                                entry.hidden ? "bg-clay/15 text-[#7c2d12]" : "bg-ink/10 text-ink/80"
                              }`}
                            >
                              {entry.hidden ? "مخفية" : "ظاهرة"}
                            </span>
                          </p>
                          <p className="text-sm text-ink/70">
                            {[entry.role, entry.grade && `الصف: ${entry.grade}`, arDate(entry.createdAt)]
                              .filter(Boolean)
                              .join(" · ")}{" "}
                            · بصمة رقم {arNum(entry.number)}
                            {(entry.type === "drawing" || entry.type === "image" || entry.type === "video") && entry.mediaUrl && (
                              <>
                                {" · "}
                                <a href={entry.mediaUrl} target="_blank" rel="noopener noreferrer" className="text-flag underline underline-offset-4 sm:hidden">
                                  فتح الملف
                                </a>
                              </>
                            )}
                          </p>
                          {entry.text && (
                            <p className="mt-1 line-clamp-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.text}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {confirmId === entry.id ? (
                            <div role="group" aria-label={`تأكيد حذف مشاركة ${entry.name}`} className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-[#7c2d12]">حذف نهائي؟</span>
                              <button
                                type="button"
                                autoFocus
                                onClick={() => remove(entry)}
                                disabled={busy}
                                className="btn !min-h-11 bg-clay !px-4 text-white hover:bg-[#8a3a20]"
                              >
                                {busy ? "جارٍ الحذف…" : "نعم، احذف"}
                              </button>
                              <button type="button" onClick={() => setConfirmId(null)} disabled={busy} className="btn btn-line !min-h-11 !px-4">
                                تراجع
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setHidden(entry, !entry.hidden)}
                                disabled={busy}
                                className="btn btn-line !min-h-11 !px-4 text-palm"
                              >
                                {entry.hidden ? <Eye className="size-5" aria-hidden="true" /> : <EyeOff className="size-5" aria-hidden="true" />}
                                {entry.hidden ? "إظهار" : "إخفاء"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmId(entry.id)}
                                disabled={busy}
                                aria-label={`حذف مشاركة ${entry.name}`}
                                className="btn btn-line !min-h-11 !px-4 text-[#7c2d12]"
                              >
                                <Trash2 className="size-5" aria-hidden="true" />
                                حذف
                              </button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
