"use client";

import { Fingerprint } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { playTap } from "@/lib/sound";

const HOLD_MS = 1300;
const R = 62;
const C = 2 * Math.PI * R;

type Props = {
  /** Called when the press begins. Return false to refuse (e.g. the form is incomplete). */
  onStart: () => boolean;
  /** Called once the press has been held long enough. */
  onComplete: () => void;
  busy: boolean;
  /** Shown instead of the default text while busy (e.g. upload progress). */
  busyLabel?: string;
};

/** Press-and-hold "loyalty fingerprint". Keyboard and assistive tech activate it with a normal click. */
export default function FingerprintButton({ onStart, onComplete, busy, busyLabel }: Props) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const begin = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (busy || timer.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!onStart()) return;
    setHolding(true);
    playTap();
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(40);
      onComplete();
    }, HOLD_MS);
  };

  const hint = busy ? (busyLabel ?? "جارٍ إرسال مشاركتك…") : holding ? "استمرّ بالضغط…" : "اضغط مطوّلًا على البصمة";

  return (
    <div className="flex flex-col items-center gap-4">
      <button
        type="button"
        aria-label="بصمة الوفاء: اضغط مطوّلًا لإرسال مشاركتك وإضاءة الخريطة"
        aria-busy={busy}
        disabled={busy}
        onPointerDown={begin}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          // detail === 0 → activated by keyboard or assistive technology, no hold needed
          if (e.detail === 0 && !busy && onStart()) onComplete();
        }}
        className={`group relative grid size-36 cursor-pointer touch-none select-none place-items-center rounded-full transition-transform duration-200 [-webkit-touch-callout:none] ${
          holding ? "scale-95" : "hover:scale-[1.03]"
        } disabled:cursor-wait`}
      >
        <span
          aria-hidden="true"
          className={`absolute inset-3 rounded-full bg-gradient-to-b from-[#f8e2a2] to-[#d2a94b] shadow-[0_18px_40px_-14px_rgba(244,216,140,0.9),inset_0_2px_0_rgba(255,255,255,0.6)] transition-shadow duration-300 ${
            holding ? "shadow-[0_0_46px_4px_rgba(244,216,140,0.85),inset_0_2px_0_rgba(255,255,255,0.6)]" : ""
          }`}
        />
        <svg viewBox="0 0 144 144" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
          <circle cx="72" cy="72" r={R} fill="none" stroke="rgba(244,216,140,0.22)" strokeWidth="4" />
          <circle
            cx="72"
            cy="72"
            r={R}
            fill="none"
            stroke="#fff6d8"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={holding || busy ? 0 : C}
            style={{
              transition: holding
                ? `stroke-dashoffset ${HOLD_MS}ms linear`
                : "stroke-dashoffset 260ms ease-out",
            }}
          />
        </svg>
        <Fingerprint
          aria-hidden="true"
          strokeWidth={1.5}
          className={`relative size-16 text-night ${busy ? "animate-pulse" : ""}`}
        />
      </button>
      <p role="status" className="text-base font-medium text-glow">
        {hint}
      </p>
    </div>
  );
}
