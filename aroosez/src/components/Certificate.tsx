"use client";

import { Download, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { OUTLINE, arDate, arNum, type EntryType } from "@/lib/shared";

export type CertData = {
  name: string;
  type: EntryType;
  number: number;
  createdAt: string;
  schoolName: string;
  ownerName: string;
  ownerRole: string;
  city: string;
};

const W = 1600;
const H = 1130;

const C = {
  paper: "#fbf7ea",
  night: "#06241b",
  palm: "#0c3b2d",
  flag: "#006c35",
  brass: "#c39a43",
  bronze: "#765713",
  ink: "#13231d",
  clay: "#a4482a",
  sand: "#f5eedc",
};

const VIA: Record<EntryType, string> = {
  message: "برسالة وفاء",
  card: "ببطاقة وفاء",
  drawing: "برسمة وفاء",
  image: "بصورة وفاء",
  video: "بمقطع مصوّر",
};

function cssFont(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value ? `${value}, ${fallback}` : fallback;
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x, y - ry);
  ctx.lineTo(x + rx, y);
  ctx.lineTo(x, y + ry);
  ctx.lineTo(x - rx, y);
  ctx.closePath();
  ctx.fill();
}

function saduBand(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, flip = false) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (flip) {
    ctx.translate(0, 2 * y + h);
    ctx.scale(1, -1);
  }
  ctx.fillStyle = C.night;
  ctx.fillRect(x, y, w, h);
  const u = h * 2;
  for (let ux = x; ux < x + w + u; ux += u / 2) {
    ctx.fillStyle = C.clay;
    ctx.beginPath();
    ctx.moveTo(ux, y + h);
    ctx.lineTo(ux + u / 4, y + h / 6);
    ctx.lineTo(ux + u / 2, y + h);
    ctx.closePath();
    ctx.fill();
    diamond(ctx, ux + u / 4, y + h * 0.75, u / 12, h / 4, C.sand);
    diamond(ctx, ux, y + h * 0.3, u / 12, h / 4, C.brass);
  }
  ctx.restore();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

async function draw(canvas: HTMLCanvasElement, d: CertData) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const display = cssFont("--font-ruqaa", "serif");
  const sans = cssFont("--font-plex", "sans-serif");
  try {
    await Promise.all([
      document.fonts.load(`700 90px ${display}`, `شهادة شكر وتقدير ${d.name}`),
      document.fonts.load(`400 44px ${display}`, "يا مال العز نردّدها وجنودنا تجسّدها"),
      document.fonts.load(`500 32px ${sans}`, `تتقدّم أسرة ${d.schoolName}`),
      document.fonts.load(`600 32px ${sans}`, d.ownerName),
      document.fonts.load(`400 24px ${sans}`, "بإشراف"),
    ]);
  } catch {
    /* fall back to system fonts */
  }

  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // paper
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#fdfaf0");
  bg.addColorStop(1, "#f6eed8");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // watermark: the Kingdom
  ctx.save();
  ctx.translate(360, 210);
  ctx.scale(2, 2);
  ctx.beginPath();
  OUTLINE.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = "rgba(0, 108, 53, 0.05)";
  ctx.fill();
  ctx.restore();

  // frame
  ctx.strokeStyle = C.palm;
  ctx.lineWidth = 12;
  ctx.strokeRect(30, 30, W - 60, H - 60);
  ctx.strokeStyle = C.brass;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(48, 48, W - 96, H - 96);
  saduBand(ctx, 58, 58, W - 116, 30);
  saduBand(ctx, 58, H - 88, W - 116, 30, true);

  const cx = W / 2;

  // heading
  ctx.fillStyle = C.bronze;
  ctx.font = `400 40px ${display}`;
  ctx.fillText("مبادرة «يا مال العز»", cx, 172);

  ctx.fillStyle = C.palm;
  ctx.font = `700 96px ${display}`;
  ctx.fillText("شهادة شكر وتقدير", cx, 282);

  ctx.strokeStyle = C.brass;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 170, 318);
  ctx.lineTo(cx - 22, 318);
  ctx.moveTo(cx + 22, 318);
  ctx.lineTo(cx + 170, 318);
  ctx.stroke();
  diamond(ctx, cx, 318, 10, 10, C.brass);

  // from
  ctx.fillStyle = C.ink;
  ctx.font = `500 32px ${sans}`;
  const intro = wrap(ctx, `تتقدّم أسرة ${d.schoolName} بخالص الشكر والتقدير إلى`, 1180);
  let y = intro.length > 1 ? 378 : 400;
  for (const line of intro.slice(0, 2)) {
    ctx.fillText(line, cx, y);
    y += 50;
  }

  // the participant
  let size = 108;
  do {
    ctx.font = `700 ${size}px ${display}`;
    size -= 4;
  } while (ctx.measureText(d.name).width > 1240 && size > 44);
  ctx.fillStyle = C.flag;
  ctx.fillText(d.name, cx, 562);

  ctx.strokeStyle = C.brass;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - 300, 600);
  ctx.lineTo(cx + 300, 600);
  ctx.stroke();

  // reason
  ctx.fillStyle = C.ink;
  ctx.font = `500 32px ${sans}`;
  ctx.fillText(`نظير المشاركة ${VIA[d.type]} في مبادرة «يا مال العز»`, cx, 672);
  ctx.fillText("تعبيرًا عن الشكر والامتنان لجنودنا البواسل وأسرهم", cx, 724);

  ctx.fillStyle = C.bronze;
  ctx.font = `400 46px ${display}`;
  ctx.fillText("يا مال العز نردّدها.. وجنودنا تجسّدها", cx, 812);

  // footer: supervisor
  const rx = 1250;
  ctx.fillStyle = C.bronze;
  ctx.font = `400 24px ${sans}`;
  ctx.fillText("بإشراف", rx, 902);
  ctx.fillStyle = C.ink;
  const owner = d.ownerName || "إدارة المدرسة";
  let ownerSize = 34;
  do {
    ctx.font = `600 ${ownerSize}px ${sans}`;
    ownerSize -= 2;
  } while (ctx.measureText(owner).width > 440 && ownerSize > 20);
  ctx.fillText(owner, rx, 950);
  if (d.ownerName && d.ownerRole) {
    ctx.font = `400 24px ${sans}`;
    ctx.fillText(d.ownerRole, rx, 990);
  }

  // footer: date
  const lx = 350;
  ctx.fillStyle = C.bronze;
  ctx.font = `400 24px ${sans}`;
  ctx.fillText(d.city ? `حُرّرت في ${d.city}` : "حُرّرت في", lx, 902);
  ctx.fillStyle = C.ink;
  let hijri = "";
  try {
    hijri = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura-nu-arab", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Riyadh",
    }).format(new Date(d.createdAt));
  } catch {
    hijri = "";
  }
  ctx.font = `600 30px ${sans}`;
  ctx.fillText(hijri || arDate(d.createdAt), lx, 950);
  if (hijri) {
    ctx.font = `400 24px ${sans}`;
    ctx.fillText(`الموافق ${arDate(d.createdAt)}`, lx, 990);
  }

  // footer: seal
  ctx.strokeStyle = C.brass;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, 935, 70, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, 935, 61, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = C.bronze;
  ctx.font = `400 22px ${sans}`;
  ctx.fillText("بصمة الوفاء", cx, 922);
  ctx.fillStyle = C.palm;
  ctx.font = `600 30px ${sans}`;
  ctx.fillText(`رقم ${arNum(d.number)}`, cx, 962);
}

export default function Certificate({ data }: { data: CertData }) {
  const [src, setSrc] = useState<string | null>(null);
  const { name, type, number, createdAt, schoolName, ownerName, ownerRole, city } = data;

  useEffect(() => {
    let alive = true;
    const canvas = document.createElement("canvas");
    draw(canvas, { name, type, number, createdAt, schoolName, ownerName, ownerRole, city })
      .then(() => {
        if (alive) setSrc(canvas.toDataURL("image/png"));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [name, type, number, createdAt, schoolName, ownerName, ownerRole, city]);

  return (
    <div>
      <div className="print-area aspect-[1600/1130] w-full overflow-hidden rounded-xl bg-paper shadow-[0_24px_60px_-24px_rgba(0,0,0,0.6)]">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={`شهادة شكر وتقدير باسم ${name} من ${schoolName} نظير المشاركة في مبادرة يا مال العز`}
            className="block size-full"
          />
        ) : (
          <p className="grid size-full place-items-center text-ink/70">جارٍ إعداد الشهادة…</p>
        )}
      </div>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <a
          href={src ?? undefined}
          download={`شهادة-يا-مال-العز-${name}.png`}
          aria-disabled={!src}
          className={`btn btn-gold ${src ? "" : "pointer-events-none opacity-60"}`}
        >
          <Download className="size-5" aria-hidden="true" />
          تحميل الشهادة
        </a>
        <button type="button" onClick={() => window.print()} disabled={!src} className="btn btn-line">
          <Printer className="size-5" aria-hidden="true" />
          طباعة
        </button>
      </div>
    </div>
  );
}
