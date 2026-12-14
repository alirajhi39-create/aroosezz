"use client";

import { useState } from "react";
import CardFace from "@/components/CardFace";
import { TYPE_LABEL, arDate, type EntryType, type PublicEntry } from "@/lib/shared";

const FILTERS: { id: "all" | EntryType; label: string }[] = [
  { id: "all", label: "الكل" },
  { id: "message", label: "رسائل" },
  { id: "card", label: "بطاقات" },
  { id: "drawing", label: "رسومات" },
  { id: "image", label: "صور" },
  { id: "video", label: "مقاطع" },
];

export function EntryCard({ entry }: { entry: PublicEntry }) {
  return (
    <article className="mb-5 break-inside-avoid overflow-hidden rounded-2xl bg-paper shadow-[0_1px_0_rgba(19,35,29,0.08),0_14px_30px_-22px_rgba(19,35,29,0.5)] ring-1 ring-ink/10">
      {entry.type === "card" && <CardFace style={entry.cardStyle} text={entry.text} />}

      {entry.type === "drawing" && entry.mediaUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={entry.mediaUrl}
          alt={`رسمة من ${entry.name}${entry.text ? `: ${entry.text}` : ""}`}
          loading="lazy"
          className="block aspect-[3/2] w-full bg-[#fffdf6] object-contain"
        />
      )}

      {entry.type === "image" && entry.mediaUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={entry.mediaUrl}
          alt={`صورة من ${entry.name}${entry.text ? `: ${entry.text}` : ""}`}
          loading="lazy"
          className="block max-h-[540px] w-full bg-night/5 object-contain"
        />
      )}

      {entry.type === "video" && entry.mediaUrl && (
        <video
          src={entry.mediaUrl}
          controls
          playsInline
          preload="metadata"
          aria-label={`مقطع فيديو من ${entry.name}`}
          className="block aspect-video w-full bg-night"
        />
      )}

      {entry.type === "message" && (
        <blockquote className="relative px-6 pt-9 pb-1">
          <span aria-hidden="true" className="absolute start-5 top-1 font-display text-6xl leading-none text-brass">
            ”
          </span>
          <p className="whitespace-pre-wrap text-lg leading-loose [overflow-wrap:anywhere]">{entry.text}</p>
        </blockquote>
      )}

      {(entry.type === "drawing" || entry.type === "image" || entry.type === "video") && entry.text && (
        <p className="px-6 pt-4 leading-relaxed [overflow-wrap:anywhere]">{entry.text}</p>
      )}

      <footer className="flex items-end justify-between gap-3 px-6 pt-4 pb-5">
        <p className="min-w-0">
          <span className="block truncate font-semibold text-palm">{entry.name}</span>
          <span className="text-sm text-ink/70">
            {[entry.role, entry.grade, arDate(entry.createdAt)].filter(Boolean).join(" · ")}
          </span>
        </p>
        <span className="shrink-0 rounded-full bg-flag/10 px-3 py-1 text-sm font-medium text-flag">
          {TYPE_LABEL[entry.type]}
        </span>
      </footer>
    </article>
  );
}

type Props = {
  entries: PublicEntry[];
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
};

export default function Wall({ entries, hasMore, loadingMore, onLoadMore }: Props) {
  const [filter, setFilter] = useState<"all" | EntryType>("all");
  const shown = filter === "all" ? entries : entries.filter((e) => e.type === filter);

  return (
    <div>
      <div role="group" aria-label="تصفية الجدارية" className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`min-h-11 rounded-full border px-5 text-base font-medium transition-colors ${
              filter === f.id
                ? "border-palm bg-palm text-sand"
                : "border-ink/20 text-ink hover:border-ink/50"
            }`}
          >
            {f.label}
          </button>
        ))}
        <span className="ms-auto text-sm text-ink/70">الأحدث أولًا</span>
      </div>

      {shown.length === 0 ? (
        <div className="mt-8 rounded-3xl border-2 border-dashed border-ink/20 px-6 py-16 text-center">
          <p className="font-display text-3xl leading-[1.7] text-palm">
            {entries.length === 0 ? "الجدارية بانتظار أول كلمة وفاء" : "لا توجد مشاركات من هذا النوع بعد"}
          </p>
          <p className="mt-2 text-ink/75">
            {entries.length === 0
              ? "كن أول من يكتب لحماة الوطن وأسرهم، وستظهر مشاركتك هنا فورًا."
              : "اختر نوعًا آخر، أو كن أول من يشارك بهذه الطريقة."}
          </p>
          <a href="#share" className="btn btn-green mt-6">
            شارك الآن
          </a>
        </div>
      ) : (
        <div className="mt-8 columns-1 gap-5 sm:columns-2 lg:columns-3">
          {shown.map((entry) => (
            <EntryCard key={entry.id} entry={entry} />
          ))}
        </div>
      )}

      {hasMore && (
        <div className="mt-6 text-center">
          <button type="button" onClick={onLoadMore} disabled={loadingMore} className="btn btn-line text-palm">
            {loadingMore ? "جارٍ التحميل…" : "اعرض مشاركات أقدم"}
          </button>
        </div>
      )}
    </div>
  );
}
