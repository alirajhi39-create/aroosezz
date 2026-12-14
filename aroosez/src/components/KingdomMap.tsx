"use client";

import { useId, useMemo } from "react";
import { MAP_H, MAP_W, OUTLINE_POINTS, lightUp } from "@/lib/shared";

type Props = {
  /** Each school lights its map in its own order. */
  seed: string;
  /** Number of loyalty fingerprints so far. */
  count: number;
  /** Animate the most recent cell. */
  fresh?: boolean;
  label: string;
  className?: string;
};

const LIT = ["#f4d88c", "#eec66a", "#fbe9b4"];
const DARK = ["#124838", "#0f3f31"];

export default function KingdomMap({ seed, count, fresh = false, label, className }: Props) {
  const uid = useId();
  const clipId = `${uid}clip`;
  const blurId = `${uid}blur`;
  const { cells, lit, full, freshIndex } = useMemo(() => lightUp(seed, count), [seed, count]);
  const freshCell = fresh && freshIndex >= 0 ? cells[freshIndex] : null;

  return (
    <svg
      viewBox={`-10 -10 ${MAP_W + 20} ${MAP_H + 20}`}
      role="img"
      aria-label={label}
      className={className}
    >
      <defs>
        <clipPath id={clipId}>
          <polygon points={OUTLINE_POINTS} />
        </clipPath>
        <filter id={blurId} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>

      {/* soft halo behind lit cells (static, so it is rasterised once) */}
      <g filter={`url(#${blurId})`} opacity="0.55" aria-hidden="true">
        {cells.map((c, i) =>
          lit.has(i) || (full && !c.core) ? (
            <polygon key={i} points={c.points} fill="#f4d88c" />
          ) : null,
        )}
      </g>

      <polygon points={OUTLINE_POINTS} fill="#0a3327" />

      <g clipPath={`url(#${clipId})`}>
        {cells.map((c, i) => {
          const on = lit.has(i) || (full && !c.core);
          const isFresh = fresh && i === freshIndex;
          return (
            <polygon
              key={i}
              points={c.points}
              fill={on ? LIT[i % 3] : DARK[i % 2]}
              stroke="#06241b"
              strokeWidth={1.4}
              className={isFresh ? "cell-fresh" : on && i % 3 === 0 ? "cell-lit" : undefined}
              style={on && !isFresh && i % 3 === 0 ? { animationDelay: `${(i % 7) * 0.6}s` } : undefined}
            />
          );
        })}
      </g>

      <polygon
        points={OUTLINE_POINTS}
        fill="none"
        stroke="#d9b866"
        strokeWidth={2.2}
        strokeLinejoin="round"
      />

      {freshCell && (
        <circle
          cx={freshCell.cx}
          cy={freshCell.cy}
          r={7}
          fill="none"
          stroke="#fff"
          strokeWidth={1.2}
          className="cell-ripple"
        />
      )}
    </svg>
  );
}
