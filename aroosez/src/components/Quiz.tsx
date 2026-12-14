"use client";

import { ArrowLeft, Check, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { QUIZ, arNum } from "@/lib/shared";
import { playCorrect, playWrong } from "@/lib/sound";

export default function Quiz() {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);

  const question = QUIZ[index];
  const answered = picked !== null;

  const pick = (i: number) => {
    if (answered) return;
    setPicked(i);
    if (i === question.answer) {
      setScore((s) => s + 1);
      playCorrect();
    } else {
      playWrong();
    }
  };

  const next = () => {
    if (index + 1 >= QUIZ.length) {
      setDone(true);
    } else {
      setIndex(index + 1);
      setPicked(null);
    }
  };

  const restart = () => {
    setIndex(0);
    setPicked(null);
    setScore(0);
    setDone(false);
  };

  if (done) {
    const perfect = score === QUIZ.length;
    return (
      <div className="pop-in rounded-3xl border border-glow/25 bg-night/60 p-8 text-center sm:p-12">
        <p className="text-7xl font-bold leading-[1.5] text-glow">
          {arNum(score)} / {arNum(QUIZ.length)}
        </p>
        <p className="mt-2 text-xl text-sand">
          {perfect
            ? "إجابات كاملة. معلوماتك الوطنية تستحق الفخر."
            : score >= QUIZ.length / 2
              ? "أحسنت. راجع ما فاتك وجرّب مرة أخرى."
              : "بداية طيبة. أعد المحاولة وستتذكّر الإجابات."}
        </p>
        <button type="button" onClick={restart} className="btn btn-line mt-7 text-sand">
          <RotateCcw className="size-5" aria-hidden="true" />
          أعد الأسئلة
        </button>
      </div>
    );
  }

  const right = picked === question.answer;

  return (
    <div className="rounded-3xl border border-glow/25 bg-night/60 p-6 sm:p-10">
      <div className="flex items-center justify-between gap-4">
        <p className="text-base text-sand/80">
          السؤال {arNum(index + 1)} من {arNum(QUIZ.length)}
        </p>
        <div className="flex gap-1.5" aria-hidden="true">
          {QUIZ.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 w-5 rounded-full transition-colors ${
                i < index || (i === index && answered) ? "bg-glow" : "bg-sand/20"
              }`}
            />
          ))}
        </div>
      </div>

      <h3 key={index} className="pop-in mt-5 text-2xl font-semibold leading-relaxed text-sand sm:text-[1.7rem]">
        {question.q}
      </h3>

      <div className={`mt-6 grid gap-3 ${question.options.length === 2 ? "sm:grid-cols-2" : ""}`}>
        {question.options.map((option, i) => {
          const isAnswer = i === question.answer;
          const isPicked = i === picked;
          let look = "border-sand/25 text-sand hover:border-glow hover:bg-glow/10";
          if (answered && isAnswer) look = "border-leaf bg-leaf/25 text-white";
          else if (answered && isPicked) look = "border-[#e08a6c] bg-clay/30 text-white";
          else if (answered) look = "border-sand/15 text-sand/50";
          return (
            <button
              key={option}
              type="button"
              onClick={() => pick(i)}
              disabled={answered}
              className={`flex min-h-14 items-center justify-between gap-3 rounded-2xl border-2 px-5 py-3 text-start text-lg font-medium transition-colors disabled:cursor-default ${look}`}
            >
              <span>{option}</span>
              {answered && isAnswer && <Check className="size-6 shrink-0" aria-label="الإجابة الصحيحة" />}
              {answered && isPicked && !isAnswer && <X className="size-6 shrink-0" aria-label="إجابتك" />}
            </button>
          );
        })}
      </div>

      <div aria-live="polite" className="mt-6 min-h-24">
        {answered && (
          <div className="pop-in flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-lg leading-relaxed text-sand">
              <strong className={right ? "text-[#8fe0b4]" : "text-[#f3b39c]"}>
                {right ? "إجابة صحيحة." : "ليست الإجابة الصحيحة."}
              </strong>{" "}
              {question.why}
            </p>
            <button type="button" onClick={next} className="btn btn-gold shrink-0">
              {index + 1 >= QUIZ.length ? "اعرض النتيجة" : "السؤال التالي"}
              <ArrowLeft className="size-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
