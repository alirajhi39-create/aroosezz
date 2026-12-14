"use client";

import { Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { playOpening, setMuted } from "@/lib/sound";

const LINES = ["يا مال العز نردّدها", "وجنودنا تجسّدها"];
const CLOSING = "شكرًا لمن يسهرون لننام بأمان";

type Props = {
  schoolName: string;
  /** Uploaded background, or null for the default artwork. */
  bgUrl?: string | null;
  onDone: (soundOn: boolean) => void;
};

/** Opening ceremony: a start gesture (required for audio), then the slogan with sound and sparks. */
export default function Intro({ schoolName, bgUrl, onDone }: Props) {
  const [phase, setPhase] = useState<"idle" | "playing" | "leaving">("idle");
  const [step, setStep] = useState(0);
  const sound = useRef(false);
  const timers = useRef<number[]>([]);
  const startRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    startRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const pending = timers.current;
    return () => {
      document.body.style.overflow = previous;
      pending.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const finish = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    setPhase("leaving");
    timers.current.push(window.setTimeout(() => onDone(sound.current), 650));
  }, [onDone]);

  const start = (withSound: boolean) => {
    sound.current = withSound;
    if (withSound) playOpening();
    else setMuted(true);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onDone(withSound);
      return;
    }
    setPhase("playing");
    timers.current.push(
      window.setTimeout(() => setStep(1), 1250),
      window.setTimeout(() => setStep(2), 2550),
      window.setTimeout(finish, 4900),
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="افتتاحية مبادرة يا مال العز"
      className={`fixed inset-0 z-50 overflow-hidden bg-night text-sand ${
        phase === "leaving" ? "intro-leave" : ""
      }`}
    >
      <div
        aria-hidden="true"
        className={`absolute inset-0 bg-cover ${bgUrl ? "bg-center" : "bg-[position:70%_100%]"}`}
        style={{ backgroundImage: `url(${bgUrl ?? "/images/intro.jpg"})` }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(90%_70%_at_50%_42%,rgba(6,36,27,0.5),rgba(6,36,27,0.9))]"
      />

      {phase !== "idle" && (
        <div aria-hidden="true" className="absolute inset-0">
          {Array.from({ length: 22 }, (_, i) => (
            <span
              key={i}
              className="spark"
              style={{
                insetInlineStart: `${(i * 47 + 9) % 100}%`,
                animationDuration: `${3.2 + (i % 5) * 0.7}s`,
                animationDelay: `${((i * 0.37) % 2.4).toFixed(2)}s`,
              }}
            />
          ))}
        </div>
      )}

      <div className="relative mx-auto flex h-full max-w-3xl flex-col items-center justify-center px-6 text-center">
        {phase === "idle" ? (
          <>
            <p className="text-lg text-sand/85">من {schoolName} إلى حماة الوطن</p>
            <h1 className="mt-2 bg-gradient-to-b from-[#fff3cf] to-[#d9b257] bg-clip-text font-display text-[clamp(4.5rem,17vw,9.5rem)] font-bold leading-[1.45] text-transparent">
              يا مال العز
            </h1>
            <p className="max-w-md text-lg leading-loose text-sand/90">
              مبادرة وفاء لجنودنا البواسل وأسرهم. شغّل الافتتاحية ثم ضع بصمتك على خريطة الوطن.
            </p>
            <div className="mt-9 flex flex-col items-center gap-3">
              <button ref={startRef} type="button" onClick={() => start(true)} className="btn btn-gold px-9 text-lg">
                <Volume2 className="size-5" aria-hidden="true" />
                ابدأ الافتتاحية
              </button>
              <button
                type="button"
                onClick={() => start(false)}
                className="min-h-11 rounded-full bg-night/70 px-5 text-base text-sand underline decoration-sand/50 underline-offset-4 hover:bg-night/90"
              >
                الدخول بدون صوت
              </button>
            </div>
          </>
        ) : (
          <>
            <div aria-live="polite" className="font-display">
              {LINES.slice(0, step + 1).map((line) => (
                <p
                  key={line}
                  className="line-in bg-gradient-to-b from-[#fff3cf] to-[#d9b257] bg-clip-text text-[clamp(2.8rem,10vw,6rem)] font-bold leading-[1.6] text-transparent"
                >
                  {line}
                </p>
              ))}
              {step >= 2 && <p className="line-in mt-6 text-[clamp(1.4rem,4.5vw,2.2rem)] text-sand">{CLOSING}</p>}
            </div>
            <button
              type="button"
              onClick={finish}
              className="absolute bottom-8 min-h-11 rounded-full border border-sand/40 px-6 text-base text-sand/90 hover:bg-sand/10"
            >
              تخطّي الافتتاحية
            </button>
          </>
        )}
      </div>

      <div className="sadu absolute inset-x-0 bottom-0 hidden sm:block" aria-hidden="true" />
    </div>
  );
}
