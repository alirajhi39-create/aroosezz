/*
 * Sound for the initiative.
 * - Uploaded tracks (opening sound, looping background) play through <audio> elements routed
 *   into Web Audio, so volume and mute behave the same on every device (including iOS).
 * - When no opening track is uploaded, a short synthesised fanfare plays instead.
 * - Small interface sounds (map light, quiz answers) are always synthesised.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = true;

type Track = { el: HTMLAudioElement; url: string; gain: GainNode | null };

let introTrack: Track | null = null;
let bgTrack: Track | null = null;
let bgVolume = 0.35;
let phase: "idle" | "intro" | "bg" = "idle";
let introTimer: number | undefined;
let videoPlaying = false;
let listening = false;

const MASTER = 0.85;

function ensure(): { ac: AudioContext; out: GainNode } | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER;
    master.connect(ctx.destination);
  }
  if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
  return master ? { ac: ctx, out: master } : null;
}

/** For synthesised sounds: silent while muted. */
function engine() {
  return muted ? null : ensure();
}

/* ---------- uploaded tracks ---------- */

function makeTrack(url: string, loop: boolean): Track {
  const el = new Audio();
  el.preload = loop ? "metadata" : "auto";
  el.loop = loop;
  // files served from object storage are cross-origin; Web Audio needs CORS access to them
  if (/^https?:\/\//i.test(url)) el.crossOrigin = "anonymous";
  el.src = url;
  return { el, url, gain: null };
}

function dropTrack(track: Track | null) {
  if (!track) return;
  track.el.onended = null;
  track.el.pause();
  track.el.removeAttribute("src");
  track.el.load();
}

/** Route the element through Web Audio once, so its volume is controllable everywhere. */
function wire(track: Track, volume: number) {
  if (track.gain) return;
  const e = ensure();
  if (!e) {
    track.el.volume = volume;
    return;
  }
  try {
    const source = e.ac.createMediaElementSource(track.el);
    const gain = e.ac.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(e.out);
    track.gain = gain;
  } catch {
    track.el.volume = volume;
  }
}

function setVolume(track: Track, volume: number, seconds: number) {
  if (track.gain && ctx) {
    const now = ctx.currentTime;
    track.gain.gain.cancelScheduledValues(now);
    track.gain.gain.setValueAtTime(track.gain.gain.value, now);
    track.gain.gain.linearRampToValueAtTime(volume, now + Math.max(0.01, seconds));
  } else {
    track.el.volume = volume;
  }
}

function resumeBackground() {
  if (!bgTrack || muted || phase !== "bg" || videoPlaying) return;
  if (typeof document !== "undefined" && document.hidden) return;
  wire(bgTrack, 0);
  void bgTrack.el.play().catch(() => undefined);
  setVolume(bgTrack, bgVolume, 1.5);
}

function beginBackground() {
  window.clearTimeout(introTimer);
  phase = "bg";
  if (!bgTrack || muted) return;
  try {
    bgTrack.el.currentTime = 0;
  } catch {
    /* not seekable yet */
  }
  resumeBackground();
}

function onMediaPlay(e: Event) {
  if ((e.target as HTMLElement | null)?.tagName !== "VIDEO") return;
  videoPlaying = true;
  bgTrack?.el.pause();
}

function onMediaStop(e: Event) {
  if ((e.target as HTMLElement | null)?.tagName !== "VIDEO") return;
  videoPlaying = false;
  resumeBackground();
}

function onVisibility() {
  if (document.hidden) {
    bgTrack?.el.pause();
  } else if (!muted) {
    ensure();
    resumeBackground();
  }
}

/** Tell the engine which uploaded tracks the school uses. Safe to call again when they change. */
export function configureAudio(config: { introUrl: string | null; bgUrl: string | null; bgVolume: number }) {
  if (typeof window === "undefined") return;
  bgVolume = Math.max(0, Math.min(1, config.bgVolume / 100));

  if ((introTrack?.url ?? null) !== config.introUrl) {
    dropTrack(introTrack);
    introTrack = config.introUrl ? makeTrack(config.introUrl, false) : null;
  }
  if ((bgTrack?.url ?? null) !== config.bgUrl) {
    dropTrack(bgTrack);
    bgTrack = config.bgUrl ? makeTrack(config.bgUrl, true) : null;
  }

  if (!listening) {
    listening = true;
    // media events do not bubble, so listen in the capture phase
    document.addEventListener("play", onMediaPlay, true);
    document.addEventListener("pause", onMediaStop, true);
    document.addEventListener("ended", onMediaStop, true);
    document.addEventListener("visibilitychange", onVisibility);
  }
}

/** Stop everything (when leaving the page). */
export function disposeAudio() {
  if (typeof window === "undefined") return;
  window.clearTimeout(introTimer);
  dropTrack(introTrack);
  dropTrack(bgTrack);
  introTrack = null;
  bgTrack = null;
  phase = "idle";
  videoPlaying = false;
  if (listening) {
    listening = false;
    document.removeEventListener("play", onMediaPlay, true);
    document.removeEventListener("pause", onMediaStop, true);
    document.removeEventListener("ended", onMediaStop, true);
    document.removeEventListener("visibilitychange", onVisibility);
  }
}

/**
 * Start the opening. Must be called from a click/tap: browsers refuse to play sound before
 * the visitor interacts. The background track starts when the opening sound ends.
 */
export function playOpening() {
  muted = false;
  const e = ensure();
  if (e && ctx) e.out.gain.setTargetAtTime(MASTER, ctx.currentTime, 0.03);
  phase = "intro";
  window.clearTimeout(introTimer);

  if (bgTrack) {
    // start it silently inside the gesture so it is allowed to become audible later
    wire(bgTrack, 0);
    setVolume(bgTrack, 0, 0);
    void bgTrack.el.play().catch(() => undefined);
  }

  const fallback = () => {
    playFanfare();
    introTimer = window.setTimeout(beginBackground, 4800);
  };

  if (introTrack) {
    const track = introTrack;
    wire(track, 1);
    try {
      track.el.currentTime = 0;
    } catch {
      /* not seekable yet */
    }
    track.el.onended = beginBackground;
    track.el.onerror = () => {
      if (phase === "intro") fallback();
    };
    void track.el.play().catch(() => {
      if (phase === "intro") fallback();
    });
  } else {
    fallback();
  }
}

export function setMuted(value: boolean) {
  muted = value;
  if (value) {
    if (ctx && master) master.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    window.clearTimeout(introTimer);
    introTrack?.el.pause();
    bgTrack?.el.pause();
    if (phase === "intro") phase = "bg";
    return;
  }
  const e = ensure();
  if (e && ctx) e.out.gain.setTargetAtTime(MASTER, ctx.currentTime, 0.03);
  if (phase === "idle") phase = "bg";
  if (phase === "bg") resumeBackground();
}

export function isMuted() {
  return muted;
}

/* ---------- synthesised sounds ---------- */

function brass(ac: AudioContext, out: GainNode, freq: number, at: number, dur: number, vol = 0.16) {
  const filter = ac.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 1.2;
  filter.frequency.setValueAtTime(500, at);
  filter.frequency.linearRampToValueAtTime(2600, at + 0.07);
  filter.frequency.exponentialRampToValueAtTime(1100, at + dur);

  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(vol, at + 0.035);
  gain.gain.setValueAtTime(vol * 0.85, at + Math.max(0.05, dur - 0.12));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.22);

  for (const detune of [-7, 7]) {
    const osc = ac.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = freq;
    osc.detune.value = detune;
    osc.connect(filter);
    osc.start(at);
    osc.stop(at + dur + 0.3);
  }
  filter.connect(gain).connect(out);
}

function kick(ac: AudioContext, out: GainNode, at: number, vol = 0.7) {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(150, at);
  osc.frequency.exponentialRampToValueAtTime(46, at + 0.2);
  gain.gain.setValueAtTime(vol, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + 0.45);
}

function snare(ac: AudioContext, out: GainNode, at: number, vol = 0.2) {
  const length = Math.floor(ac.sampleRate * 0.12);
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const band = ac.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 1900;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(vol, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
  src.connect(band).connect(gain).connect(out);
  src.start(at);
}

function bell(ac: AudioContext, out: GainNode, freq: number, at: number, dur = 0.9, vol = 0.18) {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(vol, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + dur + 0.05);
}

const G3 = 196, C4 = 261.63, E4 = 329.63, G4 = 392, C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5;

/** Default opening: a drum roll into a short ceremonial brass call (about 4.5 seconds). */
export function playFanfare() {
  const e = engine();
  if (!e) return;
  const { ac, out } = e;
  const t = ac.currentTime + 0.06;

  [0, 0.11, 0.22, 0.31, 0.39].forEach((d, i) => snare(ac, out, t + d, 0.1 + i * 0.035));
  kick(ac, out, t + 0.5);

  brass(ac, out, G3, t + 0.5, 0.2);
  brass(ac, out, C4, t + 0.75, 0.2);
  brass(ac, out, E4, t + 1.0, 0.2);
  brass(ac, out, G4, t + 1.25, 0.65, 0.18);
  kick(ac, out, t + 1.25, 0.6);
  snare(ac, out, t + 1.9, 0.14);

  brass(ac, out, E4, t + 2.05, 0.18);
  brass(ac, out, G4, t + 2.3, 0.18);
  kick(ac, out, t + 2.55, 0.8);
  brass(ac, out, C5, t + 2.55, 1.7, 0.17);
  brass(ac, out, G4, t + 2.55, 1.7, 0.1);
  brass(ac, out, E4, t + 2.55, 1.7, 0.09);
  brass(ac, out, C4, t + 2.55, 1.7, 0.09);
  kick(ac, out, t + 3.0, 0.4);
  kick(ac, out, t + 3.45, 0.4);
  bell(ac, out, C6, t + 2.6, 1.8, 0.07);
}

/** A map cell lighting up. */
export function playLight() {
  const e = engine();
  if (!e) return;
  const t = e.ac.currentTime + 0.02;
  kick(e.ac, e.out, t, 0.35);
  [C5, E5, G5, C6].forEach((f, i) => bell(e.ac, e.out, f, t + 0.08 + i * 0.11, 1.1, 0.14));
}

export function playCorrect() {
  const e = engine();
  if (!e) return;
  const t = e.ac.currentTime + 0.01;
  bell(e.ac, e.out, E5, t, 0.35, 0.16);
  bell(e.ac, e.out, G5, t + 0.12, 0.6, 0.16);
}

export function playWrong() {
  const e = engine();
  if (!e) return;
  const t = e.ac.currentTime + 0.01;
  const osc = e.ac.createOscillator();
  const gain = e.ac.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(220, t);
  osc.frequency.linearRampToValueAtTime(165, t + 0.28);
  gain.gain.setValueAtTime(0.16, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
  osc.connect(gain).connect(e.out);
  osc.start(t);
  osc.stop(t + 0.36);
}

export function playTap() {
  const e = engine();
  if (!e) return;
  bell(e.ac, e.out, G4, e.ac.currentTime + 0.01, 0.25, 0.1);
}
