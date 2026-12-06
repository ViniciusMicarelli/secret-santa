import { useSyncExternalStore } from "react";

// Every sound here is synthesized with the Web Audio API: no recordings, nothing to download. The music is the
// traditional carol "We Wish You a Merry Christmas" (public domain), played by a small music-box voice.
// Nothing makes a sound, and no audio context exists, until `enable()` runs from a click or key press.

type Prefs = { on: boolean; volume: number; chosen: boolean };
type State = Prefs & { ready: boolean };

const STORAGE = "st-sound";

function load(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE) || "null");
    if (raw && typeof raw === "object") {
      const volume = Number(raw.volume);
      return {
        on: raw.on !== false,
        volume: volume >= 0 && volume <= 1 ? volume : 0.7,
        chosen: raw.chosen === true,
      };
    }
  } catch {
    /* A broken value is the same as none. */
  }
  return { on: true, volume: 0.7, chosen: false };
}

let prefs = load();
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let state: State = { ...prefs, ready: false };
const listeners = new Set<() => void>();

function publish() {
  state = { ...prefs, ready: !!ctx && ctx.state === "running" };
  try {
    localStorage.setItem(STORAGE, JSON.stringify(prefs));
  } catch {
    /* Private mode: the choice just is not kept. */
  }
  listeners.forEach((fn) => fn());
}

const level = () => (prefs.on ? prefs.volume * prefs.volume : 0);

function applyLevel() {
  if (ctx && master)
    master.gain.setTargetAtTime(level(), ctx.currentTime, 0.03);
}

function build() {
  if (ctx) return ctx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  master = ctx.createGain();
  master.gain.value = level();
  const squash = ctx.createDynamicsCompressor();
  master.connect(squash).connect(ctx.destination);
  ctx.onstatechange = publish;
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else if (prefs.on) ctx.resume();
  });
  return ctx;
}

// Called from a user gesture. `on` is the visitor's choice (button or saved).
export function enableSound(on = true) {
  prefs = { ...prefs, on, chosen: true };
  const c = build();
  if (c && c.state !== "running") c.resume().then(publish, publish);
  applyLevel();
  publish();
}

export function setMuted(muted: boolean) {
  if (!muted) return enableSound(true);
  prefs = { ...prefs, on: false, chosen: true };
  applyLevel();
  publish();
}

export function setVolume(volume: number) {
  prefs = { ...prefs, volume: Math.min(1, Math.max(0, volume)), on: true };
  applyLevel();
  publish();
}

export function useSound() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}

// A saved "sound on" choice is honoured at the first gesture of a later visit, so the visitor is not asked twice.
export function armOnFirstGesture() {
  if (!prefs.chosen || !prefs.on || ctx) return () => {};
  const go = () => enableSound(true);
  const opts = { once: true, capture: true } as const;
  window.addEventListener("pointerdown", go, opts);
  window.addEventListener("keydown", go, opts);
  return () => {
    window.removeEventListener("pointerdown", go, opts);
    window.removeEventListener("keydown", go, opts);
  };
}

const live = () => (ctx && ctx.state === "running" && master ? ctx : null);

// ---- building blocks ----

const hz = (note: string) => {
  const names: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  const m = /^([A-G])(#|b)?(\d)$/.exec(note)!;
  const n =
    names[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12 * (+m[3] + 1);
  return 440 * 2 ** ((n - 69) / 12);
};

function noiseBuffer(c: AudioContext) {
  if (noise) return noise;
  noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return noise;
}

function tone(
  c: AudioContext,
  out: AudioNode,
  freq: number,
  at: number,
  length: number,
  gain: number,
  type: OscillatorType = "sine",
  decay = true,
) {
  const osc = c.createOscillator();
  const amp = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.exponentialRampToValueAtTime(gain, at + 0.012);
  if (decay) amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
  else {
    amp.gain.setValueAtTime(gain, at + length - 0.08);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
  }
  osc.connect(amp).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

// A soft bell: the note and a quieter octave above.
function bell(
  c: AudioContext,
  out: AudioNode,
  freq: number,
  at: number,
  length: number,
  gain: number,
) {
  tone(c, out, freq, at, length, gain);
  tone(c, out, freq * 2, at, length * 0.6, gain * 0.25);
  tone(c, out, freq * 3.01, at, length * 0.3, gain * 0.08);
}

function hit(
  c: AudioContext,
  out: AudioNode,
  at: number,
  length: number,
  gain: number,
  band: { type: BiquadFilterType; freq: number; q?: number },
) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  const filter = c.createBiquadFilter();
  filter.type = band.type;
  filter.frequency.value = band.freq;
  filter.Q.value = band.q ?? 0.7;
  const amp = c.createGain();
  amp.gain.setValueAtTime(gain, at);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
  src.connect(filter).connect(amp).connect(out);
  src.start(at, Math.random() * 0.5);
  src.stop(at + length + 0.05);
}

// ---- background music ----

// "We Wish You a Merry Christmas", in G, 3/4: [note, beats]. A bass note under each bar.
const tune: [string, number][] = [
  ["D4", 1],
  ["G4", 1],
  ["G4", 0.5],
  ["A4", 0.5],
  ["G4", 0.5],
  ["F#4", 0.5],
  ["E4", 1],
  ["E4", 1],
  ["E4", 1],
  ["A4", 1],
  ["A4", 0.5],
  ["B4", 0.5],
  ["A4", 0.5],
  ["G4", 0.5],
  ["F#4", 1],
  ["D4", 1],
  ["D4", 1],
  ["B4", 1],
  ["B4", 0.5],
  ["C5", 0.5],
  ["B4", 0.5],
  ["A4", 0.5],
  ["G4", 1],
  ["E4", 1],
  ["D4", 0.5],
  ["D4", 0.5],
  ["E4", 1],
  ["A4", 1],
  ["F#4", 1],
  ["G4", 3],
];
const bass = ["G2", "C3", "D3", "D3", "G2", "G2", "D3", "G2"];

let music: { bus: GainNode; timer: ReturnType<typeof setTimeout> } | null =
  null;

function pass() {
  const c = live();
  if (!c || !music) return;
  const beat = 0.66;
  const start = c.currentTime + 0.05;
  let t = start;
  for (const [note, beats] of tune) {
    bell(c, music.bus, hz(note), t, Math.max(0.9, beats * beat * 1.8), 0.16);
    t += beats * beat;
  }
  // Bass: the pickup beat, then one note per bar.
  bass.forEach((note, i) => {
    const at = start + beat + i * 3 * beat;
    tone(c, music!.bus, hz(note), at, 2.2 * beat, 0.1, "triangle");
  });
  const total = t - start + 1.2 * beat;
  music.timer = setTimeout(pass, Math.max(0, (total - 0.3) * 1000));
}

export function startMusic() {
  const c = live();
  if (!c || !master || music) return;
  const bus = c.createGain();
  bus.gain.value = 0.0001;
  bus.gain.setTargetAtTime(0.5, c.currentTime, 0.6);
  bus.connect(master);
  music = { bus, timer: setTimeout(() => {}, 0) };
  pass();
}

export function stopMusic(fade = 0.4) {
  const c = ctx;
  if (!music || !c) return;
  const { bus, timer } = music;
  music = null;
  clearTimeout(timer);
  bus.gain.cancelScheduledValues(c.currentTime);
  bus.gain.setTargetAtTime(0.0001, c.currentTime, fade / 3);
  setTimeout(() => bus.disconnect(), fade * 1000 + 600);
}

// ---- effects ----

let effects: GainNode[] = [];

function lane() {
  const c = live();
  if (!c || !master) return null;
  const bus = c.createGain();
  bus.connect(master);
  effects = [...effects.slice(-12), bus];
  return { c, bus };
}

// The snare roll: it speeds up and swells for `ms`, with a timpani on each second and a cymbal at the end.
export function drumroll(ms: number) {
  const l = lane();
  if (!l) return;
  const { c, bus } = l;
  const start = c.currentTime + 0.03;
  const total = Math.max(0.6, ms / 1000);
  let t = 0;
  while (t < total - 0.05) {
    const progress = t / total;
    const gap = 0.14 - 0.1 * progress;
    hit(c, bus, start + t, 0.07, 0.12 + 0.55 * progress ** 1.4, {
      type: "bandpass",
      freq: 2200,
      q: 0.9,
    });
    t += gap;
  }
  for (let s = 0; s < total - 0.2; s += 1) {
    const at = start + s;
    tone(
      c,
      bus,
      70 + 14 * (s / total),
      at,
      0.55,
      0.45 * (0.5 + s / total),
      "sine",
    );
  }
  hit(c, bus, start + total, 1.4, 0.5, { type: "highpass", freq: 5000 });
}

// The fanfare: three short rising notes and a long chord, with a cymbal crash.
export function fanfare() {
  const l = lane();
  if (!l) return;
  const { c, bus } = l;
  const at = c.currentTime + 0.03;
  const brass = (freq: number, when: number, length: number, gain: number) => {
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(700, when);
    lp.frequency.exponentialRampToValueAtTime(3200, when + 0.12);
    lp.connect(bus);
    tone(c, lp, freq, when, length, gain, "sawtooth", false);
    tone(c, lp, freq * 1.005, when, length, gain * 0.7, "sawtooth", false);
  };
  brass(hz("G4"), at, 0.2, 0.16);
  brass(hz("C5"), at + 0.18, 0.2, 0.16);
  brass(hz("E5"), at + 0.36, 0.2, 0.16);
  for (const n of ["C4", "G4", "C5", "E5", "G5"])
    brass(hz(n), at + 0.56, 1.7, 0.13);
  hit(c, bus, at + 0.56, 1.8, 0.45, { type: "highpass", freq: 4500 });
  tone(c, bus, hz("C2"), at + 0.56, 1.2, 0.5, "sine");
}

// The turn of a card: a short paper swish rising in pitch, and a soft tap as it lands. Quiet on purpose.
export function paperFlip(soft = false) {
  const l = lane();
  if (!l) return;
  const { c, bus } = l;
  const at = c.currentTime + 0.01;
  const level = soft ? 0.1 : 0.17;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  const band = c.createBiquadFilter();
  band.type = "bandpass";
  band.Q.value = 1.1;
  band.frequency.setValueAtTime(soft ? 1800 : 800, at);
  band.frequency.exponentialRampToValueAtTime(soft ? 900 : 3600, at + 0.17);
  const amp = c.createGain();
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.exponentialRampToValueAtTime(level, at + 0.05);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
  src.connect(band).connect(amp).connect(bus);
  src.start(at, Math.random() * 0.5);
  src.stop(at + 0.26);
  tone(c, bus, 170, at + 0.2, 0.12, level * 1.1, "sine");
}

// A happy chime for a right answer.
export function chime() {
  const l = lane();
  if (!l) return;
  const { c, bus } = l;
  const at = c.currentTime + 0.02;
  ["C5", "E5", "G5", "C6", "E6"].forEach((n, i) =>
    bell(c, bus, hz(n), at + i * 0.09, 1.1, 0.28),
  );
}

// A funny "wah-wah-waaah" for a wrong answer: soft, falling, never harsh.
export function buzz() {
  const l = lane();
  if (!l) return;
  const { c, bus } = l;
  const at = c.currentTime + 0.02;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 900;
  lp.connect(bus);
  const wah = (from: number, to: number, when: number, length: number) => {
    const osc = c.createOscillator();
    const amp = c.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(from, when);
    osc.frequency.linearRampToValueAtTime(to, when + length);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(0.16, when + 0.03);
    amp.gain.setValueAtTime(0.16, when + length - 0.05);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + length);
    osc.connect(amp).connect(lp);
    osc.start(when);
    osc.stop(when + length + 0.05);
  };
  wah(hz("D#4"), hz("D4"), at, 0.22);
  wah(hz("D4"), hz("C#4"), at + 0.26, 0.22);
  wah(hz("C#4"), hz("C4"), at + 0.52, 0.22);
  wah(hz("C4"), hz("G3"), at + 0.78, 0.6);
}

export function stopEffects() {
  const c = ctx;
  const old = effects;
  effects = [];
  if (!c) return;
  for (const bus of old) {
    bus.gain.setTargetAtTime(0, c.currentTime, 0.05);
    setTimeout(() => bus.disconnect(), 400);
  }
}
