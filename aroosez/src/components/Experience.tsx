"use client";

import { Fingerprint, Volume2, VolumeX, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Certificate from "@/components/Certificate";
import Intro from "@/components/Intro";
import KingdomMap from "@/components/KingdomMap";
import ParticipateForm from "@/components/ParticipateForm";
import Quiz from "@/components/Quiz";
import Wall from "@/components/Wall";
import { DESIGN_CREDIT, arNum, type InitiativeInfo, type PublicEntry } from "@/lib/shared";
import { configureAudio, disposeAudio, playLight, playTap, setMuted } from "@/lib/sound";

type Props = {
  initiative: InitiativeInfo;
  initialEntries: PublicEntry[];
  initialHasMore: boolean;
  initialTotal: number;
  /** Largest video accepted, in megabytes. */
  videoLimitMb: number;
};

function printsLabel(n: number) {
  if (n === 2) return "بصمتا وفاء أضاءتا خريطة الوطن";
  const m = n % 100;
  return m >= 3 && m <= 10 ? "بصمات وفاء أضاءت خريطة الوطن" : "بصمة وفاء أضاءت خريطة الوطن";
}

export default function Experience({
  initiative,
  initialEntries,
  initialHasMore,
  initialTotal,
  videoLimitMb,
}: Props) {
  const { slug, schoolName, assets } = initiative;
  const place = initiative.schoolKind === "kindergarten" ? "الروضة" : "المدرسة";

  const [introOpen, setIntroOpen] = useState(true);
  const [soundOn, setSoundOn] = useState(false);
  const [entries, setEntries] = useState(initialEntries);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [total, setTotal] = useState(initialTotal);
  const [fresh, setFresh] = useState(false);
  const [result, setResult] = useState<PublicEntry | null>(null);
  const [prayers, setPrayers] = useState(initiative.prayers);
  const [prayed, setPrayed] = useState(false);

  const prayedKey = `yz-prayed-${slug}`;
  useEffect(() => {
    try {
      setPrayed(window.localStorage.getItem(prayedKey) === "1");
    } catch {
      /* storage unavailable */
    }
  }, [prayedKey]);

  // uploaded opening / background sounds
  useEffect(() => {
    configureAudio({ introUrl: assets.introAudioUrl, bgUrl: assets.bgAudioUrl, bgVolume: assets.bgVolume });
  }, [assets.introAudioUrl, assets.bgAudioUrl, assets.bgVolume]);
  useEffect(() => disposeAudio, []);

  const closeIntro = useCallback((on: boolean) => {
    setSoundOn(on);
    setIntroOpen(false);
  }, []);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setMuted(!next);
    if (next) playTap();
  };

  const handleSuccess = (entry: PublicEntry, newTotal: number) => {
    setTotal(newTotal);
    setFresh(true);
    if (!entry.hidden) setEntries((prev) => [entry, ...prev]);
    setResult(entry);
    playLight();
  };

  const closeResult = useCallback(() => {
    setResult(null);
    window.setTimeout(() => document.getElementById("wall")?.scrollIntoView({ behavior: "smooth" }), 60);
  }, []);

  const loadMore = async () => {
    const lastSeq = entries[entries.length - 1]?.seq;
    if (!lastSeq || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/m/${slug}/entries?before=${lastSeq}`);
      const data = (await res.json()) as { entries: PublicEntry[]; hasMore: boolean };
      if (res.ok) {
        setEntries((prev) => [...prev, ...data.entries.filter((e) => !prev.some((p) => p.id === e.id))]);
        setHasMore(data.hasMore);
      }
    } catch {
      /* keep the button so the visitor can retry */
    } finally {
      setLoadingMore(false);
    }
  };

  const pray = async () => {
    if (prayed) return;
    setPrayed(true);
    setPrayers((p) => p + 1);
    playTap();
    try {
      window.localStorage.setItem(prayedKey, "1");
    } catch {
      /* ignore */
    }
    try {
      const res = await fetch(`/api/m/${slug}/prayer`, { method: "POST" });
      const data = (await res.json()) as { prayers?: number };
      if (res.ok && typeof data.prayers === "number") setPrayers(data.prayers);
    } catch {
      /* the optimistic count stays */
    }
  };

  return (
    <>
      {introOpen && <Intro schoolName={schoolName} bgUrl={assets.introBgUrl} onDone={closeIntro} />}

      <div inert={introOpen || result !== null}>
        <header className="sticky top-0 z-30 border-b border-glow/15 bg-night text-sand">
          <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-5">
            <a href="#top" className="flex min-w-0 items-baseline gap-3">
              <span className="shrink-0 font-display text-[1.7rem] font-bold leading-none text-glow">يا مال العز</span>
              <span className="hidden truncate text-sm text-sand/75 sm:block">{schoolName}</span>
            </a>
            <nav aria-label="أقسام الصفحة" className="ms-auto hidden items-center gap-6 text-[0.95rem] md:flex">
              <a href="#share" className="hover:text-glow">المشاركة</a>
              <a href="#quiz" className="hover:text-glow">الأسئلة</a>
              <a href="#wall" className="hover:text-glow">الجدارية</a>
            </nav>
            <button
              type="button"
              onClick={toggleSound}
              aria-pressed={soundOn}
              aria-label={soundOn ? "كتم الصوت" : "تشغيل الصوت"}
              title={soundOn ? "كتم الصوت" : "تشغيل الصوت"}
              className="ms-auto grid size-11 place-items-center rounded-full border border-sand/25 hover:bg-sand/10 md:ms-0"
            >
              {soundOn ? <Volume2 className="size-5" aria-hidden="true" /> : <VolumeX className="size-5" aria-hidden="true" />}
            </button>
            <a href="#share" className="btn btn-gold !min-h-11 !px-5">
              شارك
            </a>
          </div>
        </header>

        <main id="top">
          {/* ---------- Hero: the map is the story ---------- */}
          <section className="relative overflow-hidden bg-night text-sand">
            {assets.heroBgUrl ? (
              <>
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-cover bg-center"
                  style={{ backgroundImage: `url(${assets.heroBgUrl})` }}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-[linear-gradient(180deg,rgba(6,36,27,0.86)_0%,rgba(6,36,27,0.74)_55%,rgba(6,36,27,0.9)_100%)]"
                />
              </>
            ) : (
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-[radial-gradient(55%_60%_at_24%_46%,rgba(44,154,99,0.3),transparent_72%)]"
              />
            )}
            <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-5 pt-12 pb-14 lg:grid-cols-[1fr_1.08fr] lg:gap-10 lg:pt-16 lg:pb-20">
              <div>
                <p className="text-lg text-glow">من {schoolName} إلى حماة الوطن</p>
                <h1 className="mt-2 font-display text-[clamp(2.7rem,6.3vw,4.9rem)] font-bold leading-[1.5]">
                  يا مال العز نردّدها
                  <span className="block text-glow">وجنودنا تجسّدها</span>
                </h1>
                <p className="mt-4 max-w-xl text-lg leading-loose text-sand/85">
                  اكتب رسالة، صمّم بطاقة، ارسم، أو شارك بصورة أو مقطع لجنودنا البواسل وأسرهم. كل مشاركة بصمة وفاء تضيء
                  خلية في خريطة المملكة، وتمنحك شهادة شكر باسمك.
                </p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <a href="#share" className="btn btn-gold text-lg">
                    <Fingerprint className="size-5" aria-hidden="true" />
                    ضع بصمة الوفاء
                  </a>
                  <a href="#wall" className="btn btn-line text-sand">
                    شاهد الجدارية
                  </a>
                </div>
                {initiative.ownerName && (
                  <p className="mt-9 text-[0.95rem] text-sand/75">
                    إشراف: {initiative.ownerName}
                    {initiative.ownerRole ? ` (${initiative.ownerRole})` : ""}
                    {initiative.city ? ` · ${initiative.city}` : ""}
                  </p>
                )}
              </div>

              <div className="text-center">
                <KingdomMap
                  seed={slug}
                  count={total}
                  fresh={fresh}
                  label={`خريطة المملكة العربية السعودية وقد أضاءتها ${arNum(total)} من بصمات الوفاء`}
                  className="mx-auto w-full max-w-[560px]"
                />
                <p aria-live="polite" className="mt-2">
                  {total === 0 ? (
                    <span className="text-lg text-sand/85">الخريطة بانتظار أول بصمة وفاء</span>
                  ) : (
                    <>
                      <span className="text-5xl font-bold leading-[1.4] text-glow">{arNum(total)}</span>{" "}
                      <span className="text-lg text-sand/85">{printsLabel(total)}</span>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="sadu relative" aria-hidden="true" />
          </section>

          {/* ---------- Participate ---------- */}
          <section id="share" className="px-5 py-16 sm:py-20">
            <div className="mx-auto max-w-3xl">
              <h2 className="font-display text-[clamp(2.2rem,5vw,3.2rem)] font-bold leading-[1.6] text-palm">
                شارك بكلمة وفاء
              </h2>
              <p className="mb-8 max-w-2xl text-lg text-ink/80">
                المشاركة مفتوحة لطلاب {place} ومنسوبيها وأولياء الأمور، ولا تحتاج تسجيل دخول.
                {initiative.requireApproval ? " تظهر المشاركات في الجدارية بعد اعتماد المشرف." : ""}
              </p>
              <ParticipateForm slug={slug} videoLimitMb={videoLimitMb} onSuccess={handleSuccess} />
            </div>
          </section>

          {/* ---------- Quiz ---------- */}
          <section id="quiz" className="bg-palm px-5 py-16 text-sand sm:py-20">
            <div className="mx-auto max-w-3xl">
              <h2 className="font-display text-[clamp(2.2rem,5vw,3.2rem)] font-bold leading-[1.6] text-glow">
                اختبر معلوماتك الوطنية
              </h2>
              <p className="mb-8 text-lg text-sand/85">
                ثمانية أسئلة قصيرة عن الوطن ورموزه وحماة حدوده. اختيارية ولا تؤثر في مشاركتك.
              </p>
              <Quiz />
            </div>
          </section>

          {/* ---------- Wall ---------- */}
          <section id="wall" className="px-5 py-16 sm:py-20">
            <div className="mx-auto max-w-6xl">
              <h2 className="font-display text-[clamp(2.2rem,5vw,3.2rem)] font-bold leading-[1.6] text-palm">
                جدارية {schoolName}
              </h2>
              <p className="mb-8 max-w-2xl text-lg text-ink/80">
                رسائل وبطاقات ورسومات وصور ومقاطع من {place} إلى حماة الوطن وأسرهم.
              </p>
              <Wall entries={entries} hasMore={hasMore} loadingMore={loadingMore} onLoadMore={loadMore} />
            </div>
          </section>

          {/* ---------- Prayer ---------- */}
          <section className="relative overflow-hidden bg-night text-sand">
            <div className="sadu relative z-10" aria-hidden="true" />
            <div
              aria-hidden="true"
              className={`absolute inset-0 top-6 bg-cover opacity-70 ${
                assets.prayerBgUrl ? "bg-center" : "bg-[position:70%_100%]"
              }`}
              style={{ backgroundImage: `url(${assets.prayerBgUrl ?? "/images/intro.jpg"})` }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 top-6 bg-[linear-gradient(180deg,rgba(6,36,27,0.92)_0%,rgba(6,36,27,0.55)_60%,rgba(6,36,27,0.75)_100%)]"
            />
            <div className="relative mx-auto max-w-3xl px-5 pt-16 pb-28 text-center sm:pt-20 sm:pb-36">
              <h2 className="text-lg text-glow">دعاء لحماة الوطن</h2>
              <p className="mt-3 font-display text-[clamp(1.9rem,4.6vw,3rem)] leading-[1.9]">
                اللهم احفظ جنودنا المرابطين، وثبّت أقدامهم، وانصرهم، وردّهم إلى أهلهم سالمين غانمين.
              </p>
              <button type="button" onClick={pray} disabled={prayed} className="btn btn-gold mt-8 px-10 text-lg disabled:!opacity-100">
                {prayed ? "آمين · تقبّل الله دعاءك" : "آمين"}
              </button>
              <p aria-live="polite" className="mt-4 text-sand/85">
                {prayers === 0 ? "كن أول من يؤمّن على الدعاء" : `عدد المؤمّنين على الدعاء: ${arNum(prayers)}`}
              </p>
            </div>
          </section>
        </main>

        <footer className="bg-night px-5 py-8 text-sand/80">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-[0.95rem] sm:flex-row">
            <p className="text-center sm:text-start">
              مبادرة «يا مال العز» · {schoolName} · <span className="text-glow">{DESIGN_CREDIT}</span>
            </p>
            <Link href="/admin" className="underline-offset-4 hover:text-glow hover:underline">
              لوحة التحكم
            </Link>
          </div>
        </footer>
      </div>

      {result && (
        <ResultDialog entry={result} initiative={initiative} total={total} onClose={closeResult} />
      )}
    </>
  );
}

function ResultDialog({
  entry,
  initiative,
  total,
  onClose,
}: {
  entry: PublicEntry;
  initiative: InitiativeInfo;
  total: number;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-title"
      className="fixed inset-0 z-40 overflow-y-auto bg-night text-sand"
    >
      <div className="mx-auto max-w-3xl px-5 pt-5 pb-12">
        <div className="flex justify-end">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="flex min-h-11 items-center gap-2 rounded-full border border-sand/30 px-4 hover:bg-sand/10"
          >
            <X className="size-5" aria-hidden="true" />
            إغلاق
          </button>
        </div>

        <div className="pop-in mt-2 grid items-center gap-4 sm:grid-cols-[240px_1fr] sm:gap-8">
          <KingdomMap
            seed={initiative.slug}
            count={total}
            fresh
            label="خريطة المملكة وقد أضاءت فيها بصمتك"
            className="mx-auto w-full max-w-[260px]"
          />
          <div className="text-center sm:text-start">
            <h2 id="result-title" className="font-display text-[clamp(2rem,5vw,2.9rem)] font-bold leading-[1.6] text-glow">
              أضاءت بصمتك خريطة الوطن
            </h2>
            <p className="text-lg leading-loose text-sand/90">
              شكرًا {entry.name}. هذه بصمة الوفاء رقم {arNum(entry.number)} من {initiative.schoolName}، وشهادتك
              جاهزة.
            </p>
            {entry.hidden && (
              <p className="mt-2 rounded-xl bg-sand/10 px-4 py-2 text-sand">
                ستظهر مشاركتك في الجدارية بعد اعتماد المشرف.
              </p>
            )}
          </div>
        </div>

        <div className="mt-8">
          <Certificate
            data={{
              name: entry.name,
              type: entry.type,
              number: entry.number,
              createdAt: entry.createdAt,
              schoolName: initiative.schoolName,
              ownerName: initiative.ownerName,
              ownerRole: initiative.ownerRole,
              city: initiative.city,
            }}
          />
        </div>

        <p className="mt-6 text-center text-sand/85">
          <Link
            href={`/c/${entry.id}`}
            target="_blank"
            className="underline underline-offset-4 hover:text-glow"
          >
            افتح الشهادة في صفحة مستقلة
          </Link>{" "}
          للرجوع إليها لاحقًا.
        </p>
      </div>
    </div>
  );
}
