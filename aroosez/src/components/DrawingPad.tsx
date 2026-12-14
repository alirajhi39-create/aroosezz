"use client";

import { Eraser, Trash2, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";

export type PadApi = { toBlob: () => Promise<Blob | null> };

const PAPER = "#fffdf6";
const COLORS = [
  { value: "#006c35", name: "أخضر" },
  { value: "#13231d", name: "أسود" },
  { value: "#d4a72c", name: "ذهبي" },
  { value: "#b3392b", name: "أحمر" },
  { value: "#2f6fb0", name: "أزرق" },
  { value: "#7a4a21", name: "بنّي" },
];
const SIZES = [
  { value: 4, name: "رفيع" },
  { value: 10, name: "متوسط" },
  { value: 20, name: "عريض" },
];

type Props = {
  apiRef: RefObject<PadApi | null>;
  onInk: (hasInk: boolean) => void;
  invalid?: boolean;
};

export default function DrawingPad({ apiRef, onInk, invalid }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const history = useRef<ImageData[]>([]);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [color, setColor] = useState(COLORS[0].value);
  const [size, setSize] = useState(SIZES[1].value);
  const [erasing, setErasing] = useState(false);
  const [steps, setSteps] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    apiRef.current = {
      toBlob: () => new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png")),
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const stroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.strokeStyle = erasing ? PAPER : color;
    ctx.lineWidth = erasing ? size * 2.2 : size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    history.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (history.current.length > 14) history.current.shift();
    setSteps(history.current.length);
    drawing.current = true;
    const p = point(e);
    last.current = p;
    stroke(p, { x: p.x + 0.01, y: p.y + 0.01 });
    onInk(true);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    const p = point(e);
    stroke(last.current, p);
    last.current = p;
  };

  const up = () => {
    drawing.current = false;
    last.current = null;
  };

  const undo = () => {
    const ctx = canvasRef.current?.getContext("2d");
    const snapshot = history.current.pop();
    if (!ctx || !snapshot) return;
    ctx.putImageData(snapshot, 0, 0);
    setSteps(history.current.length);
    if (history.current.length === 0) onInk(false);
  };

  const clear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    history.current = [];
    setSteps(0);
    onInk(false);
  };

  const tool =
    "grid size-11 place-items-center rounded-full border border-ink/15 bg-paper text-ink transition hover:border-ink/40 disabled:opacity-40 disabled:hover:border-ink/15";

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={960}
        height={640}
        role="img"
        aria-label="لوحة الرسم. ارسم بالإصبع أو الفأرة."
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        className={`block aspect-[3/2] w-full touch-none cursor-crosshair rounded-2xl border-2 bg-[#fffdf6] ${
          invalid ? "border-clay" : "border-ink/15"
        }`}
      />

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <div role="radiogroup" aria-label="لون القلم" className="flex items-center gap-2">
          {COLORS.map((c) => {
            const active = !erasing && color === c.value;
            return (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={c.name}
                title={c.name}
                onClick={() => {
                  setColor(c.value);
                  setErasing(false);
                }}
                className={`size-9 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(19,35,29,0.25)] transition-transform ${
                  active ? "scale-110 shadow-[0_0_0_3px_#13231d]" : "hover:scale-105"
                }`}
                style={{ backgroundColor: c.value }}
              />
            );
          })}
        </div>

        <div role="radiogroup" aria-label="سماكة القلم" className="flex items-center gap-2">
          {SIZES.map((s) => (
            <button
              key={s.value}
              type="button"
              role="radio"
              aria-checked={size === s.value}
              aria-label={s.name}
              title={s.name}
              onClick={() => setSize(s.value)}
              className={`${tool} ${size === s.value ? "border-ink bg-ink/10" : ""}`}
            >
              <span
                className="rounded-full bg-ink"
                style={{ width: s.value * 0.8 + 3, height: s.value * 0.8 + 3 }}
              />
            </button>
          ))}
        </div>

        <div className="ms-auto flex items-center gap-2">
          <button
            type="button"
            aria-pressed={erasing}
            aria-label="ممحاة"
            title="ممحاة"
            onClick={() => setErasing((v) => !v)}
            className={`${tool} ${erasing ? "border-ink bg-ink text-paper" : ""}`}
          >
            <Eraser className="size-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="تراجع عن آخر خط"
            title="تراجع"
            onClick={undo}
            disabled={steps === 0}
            className={tool}
          >
            <Undo2 className="size-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="مسح اللوحة"
            title="مسح اللوحة"
            onClick={clear}
            disabled={steps === 0}
            className={tool}
          >
            <Trash2 className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
