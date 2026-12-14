/* Types, constants and pure helpers shared by server and client. */

export type EntryType = "message" | "card" | "drawing" | "image" | "video";
export const ENTRY_TYPES: EntryType[] = ["message", "card", "drawing", "image", "video"];

export const TYPE_LABEL: Record<EntryType, string> = {
  message: "رسالة",
  card: "بطاقة",
  drawing: "رسمة",
  image: "صورة",
  video: "مقطع فيديو",
};

export type PublicEntry = {
  id: string;
  seq: number;
  number: number;
  name: string;
  role: string;
  /** class / grade, e.g. "الخامس / ب" */
  grade: string;
  type: EntryType;
  text: string;
  cardStyle: string;
  mediaUrl: string | null;
  hidden: boolean;
  createdAt: string;
};

export type InitiativeInfo = {
  slug: string;
  ownerName: string;
  ownerRole: string;
  schoolName: string;
  schoolKind: "school" | "kindergarten";
  city: string;
  isDemo: boolean;
  requireApproval: boolean;
  prayers: number;
  assets: PublicAssets;
};

/** This site serves a single school. */
export const SCHOOL_SLUG = "alarous";
export const SCHOOL_NAME = "مدرسة العروس الابتدائية والمتوسطة";
export const DESIGN_CREDIT = "تصميم المعلم: علي راجحي";

/* ---------- Sounds and backgrounds the school can upload ---------- */

export type AssetKind = "audio" | "image";
export const ASSET_SLOTS = {
  introAudio: "audio",
  bgAudio: "audio",
  introBg: "image",
  heroBg: "image",
  prayerBg: "image",
} as const satisfies Record<string, AssetKind>;
export type AssetSlot = keyof typeof ASSET_SLOTS;

/** Stored form: media ids per slot. */
export type SiteAssets = Partial<Record<AssetSlot, string>> & { bgVolume?: number };

/** Server-only: the Google account connected for Drive storage. */
export type SiteSecrets = {
  googleRefreshToken?: string;
  googleFolderId?: string;
  googleEmail?: string;
  oauthState?: string;
  oauthStateExp?: number;
  oauthRedirect?: string;
};

/** Public form: ready-to-use URLs. */
export type PublicAssets = {
  introAudioUrl: string | null;
  bgAudioUrl: string | null;
  introBgUrl: string | null;
  heroBgUrl: string | null;
  prayerBgUrl: string | null;
  /** 0–100 */
  bgVolume: number;
};

export const DEFAULT_BG_VOLUME = 35;
export const ASSET_LIMIT: Record<AssetKind, number> = {
  audio: 12 * 1024 * 1024,
  image: 6 * 1024 * 1024,
};

const ASSET_TYPES: Record<AssetKind, Record<string, string>> = {
  audio: {
    "audio/mpeg": "audio/mpeg",
    "audio/mp3": "audio/mpeg",
    "audio/mp4": "audio/mp4",
    "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4",
    "audio/aac": "audio/aac",
    "audio/wav": "audio/wav",
    "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav",
    "audio/ogg": "audio/ogg",
  },
  image: { "image/jpeg": "image/jpeg", "image/png": "image/png", "image/webp": "image/webp" },
};

const ASSET_EXTENSIONS: Record<AssetKind, Record<string, string>> = {
  audio: { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg" },
  image: { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" },
};

/** Normalised content type for an upload, or null when the format is not accepted. */
export function assetContentType(kind: AssetKind, fileName: string, fileType: string): string | null {
  const type = fileType.split(";")[0].trim().toLowerCase();
  if (ASSET_TYPES[kind][type]) return ASSET_TYPES[kind][type];
  if (type && type !== "application/octet-stream") return null;
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  return ASSET_EXTENSIONS[kind][extension] ?? null;
}

export const PAGE_SIZE = 24;

export const ROLES = ["طالب", "معلم", "إداري", "ولي أمر", "زائر"];

export const CARD_STYLES = [
  { id: "nakheel", name: "نخيل" },
  { id: "layl", name: "ليل الحدود" },
  { id: "sadu", name: "سدو" },
  { id: "raml", name: "رمال" },
] as const;
export const CARD_STYLE_IDS: string[] = CARD_STYLES.map((c) => c.id);

const MB = 1024 * 1024;
export const LIMITS = {
  name: 60,
  grade: 30,
  message: 500,
  card: 160,
  caption: 140,
  imageBytes: 10 * MB,
  /** videos uploaded straight to Supabase Storage (its default per-file cap) */
  videoBytes: 50 * MB,
  /** videos uploaded straight to Cloudflare R2 or Google Drive */
  videoBytesLarge: 100 * MB,
  /** videos kept in the database (fallback when no storage is configured) */
  videoBytesDb: 25 * MB,
};

/* ---------- Photos and videos accepted in participations ---------- */

type MediaInfo = { kind: "image" | "video"; contentType: string; ext: string };

const ENTRY_MEDIA: Record<string, MediaInfo> = {
  "image/jpeg": { kind: "image", contentType: "image/jpeg", ext: "jpg" },
  "image/jpg": { kind: "image", contentType: "image/jpeg", ext: "jpg" },
  "image/png": { kind: "image", contentType: "image/png", ext: "png" },
  "image/webp": { kind: "image", contentType: "image/webp", ext: "webp" },
  "image/gif": { kind: "image", contentType: "image/gif", ext: "gif" },
  "image/avif": { kind: "image", contentType: "image/avif", ext: "avif" },
  "video/mp4": { kind: "video", contentType: "video/mp4", ext: "mp4" },
  "video/x-m4v": { kind: "video", contentType: "video/mp4", ext: "mp4" },
  "video/quicktime": { kind: "video", contentType: "video/quicktime", ext: "mov" },
  "video/webm": { kind: "video", contentType: "video/webm", ext: "webm" },
  "video/ogg": { kind: "video", contentType: "video/ogg", ext: "ogv" },
};

const ENTRY_MEDIA_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
};

/** Kind and normalised content type of a participation file, or null when not accepted. */
export function entryMediaType(fileName: string, fileType: string): MediaInfo | null {
  const type = fileType.split(";")[0].trim().toLowerCase();
  if (ENTRY_MEDIA[type]) return ENTRY_MEDIA[type];
  if (type && type !== "application/octet-stream") return null;
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  return ENTRY_MEDIA[ENTRY_MEDIA_EXT[extension] ?? ""] ?? null;
}

/* ---------- Deployment diagnostics (shown when the database is not usable) ---------- */

export type SetupProblemKind = "no-database-url" | "unreachable" | "no-schema" | "unknown";
export type SetupProblem = { kind: SetupProblemKind; detail: string };

/* ---------- Arabic formatting (deterministic on server and client) ---------- */

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
export function arNum(n: number | string): string {
  return String(n).replace(/\d/g, (d) => AR_DIGITS[Number(d)]);
}

const MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];

/** Gregorian date in Riyadh time (UTC+3, no DST). */
export function arDate(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 3 * 3600 * 1000);
  return `${arNum(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${arNum(d.getUTCFullYear())}`;
}

/** Arabic count agreement: 1, 2, 3–10, 11+. */
export function plural(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  const m = n % 100;
  return `${arNum(n)} ${m >= 3 && m <= 10 ? few : many}`;
}

/* ---------- Kingdom map geometry ---------- */

export const MAP_W = 440;
export const MAP_H = 355;

export const OUTLINE: [number, number][] = [
  [56, 22], [99, 8], [123, 12], [155, 28], [210, 71], [264, 76], [269, 85], [283, 85],
  [297, 108], [307, 110], [304, 116], [317, 125], [320, 142], [330, 154], [335, 167],
  [342, 172], [341, 181], [348, 181], [365, 205], [414, 211], [427, 225], [412, 269],
  [344, 292], [284, 301], [274, 315], [262, 334], [255, 334], [249, 328], [220, 325],
  [192, 325], [186, 321], [178, 327], [179, 341], [172, 347], [167, 333], [158, 325],
  [149, 312], [146, 300], [132, 274], [122, 266], [110, 261], [101, 246], [96, 229],
  [98, 218], [77, 191], [72, 180], [49, 153], [44, 140], [22, 99], [16, 94], [8, 96],
  [15, 68], [38, 71], [51, 56], [67, 53], [71, 45], [77, 44],
];
export const OUTLINE_POINTS = OUTLINE.map(([x, y]) => `${x},${y}`).join(" ");

function inside(x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i++) {
    const [xi, yi] = OUTLINE[i];
    const [xj, yj] = OUTLINE[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export type MapCell = { cx: number; cy: number; core: boolean; points: string };

let cellCache: MapCell[] | null = null;

/** Hexagonal mosaic covering the Kingdom. `core` cells have their centre inside the border. */
export function getCells(): MapCell[] {
  if (cellCache) return cellCache;
  const r = 11.5;
  const w = Math.sqrt(3) * r;
  const out: MapCell[] = [];
  let row = 0;
  for (let cy = 0; cy <= MAP_H + r; cy += 1.5 * r, row++) {
    for (let cx = row % 2 ? w / 2 : 0; cx <= MAP_W + w; cx += w) {
      const verts: [number, number][] = [];
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 180) * (60 * k - 90);
        verts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      const core = inside(cx, cy);
      if (!core && !verts.some(([x, y]) => inside(x, y))) continue;
      out.push({
        cx: Number(cx.toFixed(1)),
        cy: Number(cy.toFixed(1)),
        core,
        points: verts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
      });
    }
  }
  cellCache = out;
  return out;
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which cells are lit for a given school (seed) and number of fingerprints. */
export function lightUp(seed: string, count: number) {
  const cells = getCells();
  const order: number[] = [];
  cells.forEach((c, i) => {
    if (c.core) order.push(i);
  });
  const rnd = mulberry32(hashSeed(seed));
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const n = Math.max(0, Math.min(count, order.length));
  return {
    cells,
    lit: new Set(order.slice(0, n)),
    full: count >= order.length,
    freshIndex: n > 0 ? order[n - 1] : -1,
    capacity: order.length,
  };
}

/* ---------- Quiz ---------- */

export type QuizQuestion = {
  q: string;
  options: string[];
  answer: number;
  why: string;
};

export const QUIZ: QuizQuestion[] = [
  {
    q: "يوافق اليوم الوطني السعودي الثالث والعشرين من سبتمبر من كل عام.",
    options: ["صح", "خطأ"],
    answer: 0,
    why: "فيه نحتفي بذكرى توحيد المملكة على يد الملك عبدالعزيز عام ١٣٥١هـ (١٩٣٢م).",
  },
  {
    q: "إلامَ يرمز السيفان المتقاطعان في شعار المملكة؟",
    options: ["القوة والمنعة", "التجارة والسفر", "الكرم والضيافة"],
    answer: 0,
    why: "السيفان يرمزان إلى القوة والمنعة والتضحية، والنخلة إلى النماء والرخاء.",
  },
  {
    q: "لا نستطيع أن نشكر حماة الوطن إلا بالكتابة.",
    options: ["صح", "خطأ"],
    answer: 1,
    why: "نشكرهم بالكلمة والدعاء والرسم والمقطع المصوّر، وبحبّ الوطن والمحافظة عليه.",
  },
  {
    q: "كم عدد المناطق الإدارية في المملكة العربية السعودية؟",
    options: ["٧ مناطق", "١٠ مناطق", "١٣ منطقة"],
    answer: 2,
    why: "تتكوّن المملكة من ثلاث عشرة منطقة إدارية، وجنودنا يحمون حدودها كلّها.",
  },
  {
    q: "العلم السعودي لا يُنكَّس أبدًا.",
    options: ["صح", "خطأ"],
    answer: 0,
    why: "لأنه يحمل شهادة التوحيد، فيبقى مرفوعًا دائمًا.",
  },
  {
    q: "متى يوافق يوم التأسيس؟",
    options: ["١١ مارس", "٢٢ فبراير", "٢٣ سبتمبر"],
    answer: 1,
    why: "يوم التأسيس ٢٢ فبراير، ذكرى تأسيس الدولة السعودية الأولى عام ١٧٢٧م. أما ١١ مارس فهو يوم العلم.",
  },
  {
    q: "من موحِّد المملكة العربية السعودية؟",
    options: [
      "الملك فهد بن عبدالعزيز",
      "الملك عبدالعزيز بن عبدالرحمن آل سعود",
      "الملك فيصل بن عبدالعزيز",
    ],
    answer: 1,
    why: "وحّدها الملك عبدالعزيز بن عبدالرحمن آل سعود، طيّب الله ثراه.",
  },
  {
    q: "يسهر جنودنا المرابطون على حماية حدود الوطن لننعم بالأمن.",
    options: ["صح", "خطأ"],
    answer: 0,
    why: "ولذلك نقول لهم ولأسرهم الصابرة: شكرًا من القلب.",
  },
];
