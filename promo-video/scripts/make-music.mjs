// Generates an original, calm background bed (no samples, no third-party music):
// a warm pad over Am7 - Fmaj7 - Cmaj7 - G6, a soft bell arpeggio and a sub bass.
//   node scripts/make-music.mjs [seconds=260]
// Writes public/audio/music.wav (stereo, 32 kHz, 16-bit).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SECONDS = Number(process.argv[2] || 260);
const SR = 32000;
const N = Math.floor(SECONDS * SR);
const L = new Float32Array(N);
const R = new Float32Array(N);

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const BAR = 4.0; // seconds per chord
const chords = [
  [57, 60, 64, 67], // Am7  (A C E G)
  [53, 57, 60, 64], // Fmaj7 (F A C E)
  [48, 52, 55, 59], // Cmaj7 (C E G B)
  [55, 59, 62, 64], // G6   (G B D E)
];
const bass = [45, 41, 48, 43];

// --- pad: each chord note as a few detuned sines, slow swell, overlapping release
for (let bar = 0; bar * BAR < SECONDS; bar++) {
  const ch = chords[bar % 4];
  const t0 = bar * BAR;
  const len = BAR + 2.2; // tail overlaps the next chord
  const s0 = Math.floor(t0 * SR);
  const s1 = Math.min(N, Math.floor((t0 + len) * SR));
  ch.forEach((m, k) => {
    const f = midi(m + 12);
    for (let i = s0; i < s1; i++) {
      const t = (i - s0) / SR;
      const env = Math.min(1, t / 1.6) * Math.min(1, Math.max(0, (len - t) / 2.2));
      const ph = 2 * Math.PI * f * (i / SR);
      const v = Math.sin(ph) + 0.25 * Math.sin(2 * ph) + 0.08 * Math.sin(3 * ph);
      const det = 2 * Math.PI * f * 1.003 * (i / SR);
      const w = Math.sin(det) + 0.25 * Math.sin(2 * det);
      const a = 0.045 * env;
      L[i] += a * (k % 2 ? 0.8 * v + 0.2 * w : 0.4 * v + 0.6 * w);
      R[i] += a * (k % 2 ? 0.3 * v + 0.7 * w : 0.85 * v + 0.15 * w);
    }
  });
  // sub bass
  const fb = midi(bass[bar % 4]);
  for (let i = s0; i < Math.min(N, Math.floor((t0 + BAR) * SR)); i++) {
    const t = (i - s0) / SR;
    const env = Math.min(1, t / 0.3) * Math.min(1, (BAR - t) / 0.6);
    const v = 0.07 * env * Math.sin(2 * Math.PI * fb * (i / SR));
    L[i] += v;
    R[i] += v;
  }
}

// --- bell arpeggio: eighth notes at 75 bpm, quiet, gently panned
const EIGHTH = 0.4;
const pattern = [0, 2, 1, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 3, 1, 2];
for (let n = 0; n * EIGHTH < SECONDS; n++) {
  const t0 = n * EIGHTH;
  if (t0 < 8) continue; // pad alone for the logo
  const bar = Math.floor(t0 / BAR);
  const ch = chords[bar % 4];
  const m = ch[pattern[n % pattern.length]] + 24;
  const f = midi(m);
  const s0 = Math.floor(t0 * SR);
  const s1 = Math.min(N, s0 + Math.floor(1.6 * SR));
  const pan = 0.5 + 0.3 * Math.sin(n * 0.7);
  const vel = 0.022 * (n % 4 === 0 ? 1 : 0.7);
  for (let i = s0; i < s1; i++) {
    const t = (i - s0) / SR;
    const env = Math.min(1, t / 0.005) * Math.exp(-t * 3.2);
    const ph = 2 * Math.PI * f * t;
    const v = vel * env * (Math.sin(ph) + 0.3 * Math.sin(2.01 * ph) * Math.exp(-t * 6));
    L[i] += v * (1 - pan);
    R[i] += v * pan;
  }
}

// --- simple room: two short feedback delays per side
const room = (x, d1, d2) => {
  const a = Math.floor(d1 * SR), b = Math.floor(d2 * SR);
  for (let i = 0; i < N; i++) {
    if (i >= a) x[i] += 0.22 * x[i - a];
    if (i >= b) x[i] += 0.15 * x[i - b];
  }
};
room(L, 0.113, 0.271);
room(R, 0.127, 0.293);

// --- one-pole low-pass for warmth, master fades, normalise to -6 dBFS
const lp = (x, k) => {
  let y = 0;
  for (let i = 0; i < N; i++) {
    y += k * (x[i] - y);
    x[i] = y;
  }
};
lp(L, 0.35);
lp(R, 0.35);
let peak = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const g = Math.min(1, t / 3) * Math.min(1, (SECONDS - t) / 4);
  L[i] *= g;
  R[i] *= g;
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const norm = 0.5 / peak;

const data = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * norm)) * 32767), i * 4);
  data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * norm)) * 32767), i * 4 + 2);
}
const h = Buffer.alloc(44);
h.write("RIFF", 0);
h.writeUInt32LE(36 + data.length, 4);
h.write("WAVE", 8);
h.write("fmt ", 12);
h.writeUInt32LE(16, 16);
h.writeUInt16LE(1, 20);
h.writeUInt16LE(2, 22);
h.writeUInt32LE(SR, 24);
h.writeUInt32LE(SR * 4, 28);
h.writeUInt16LE(4, 32);
h.writeUInt16LE(16, 34);
h.write("data", 36);
h.writeUInt32LE(data.length, 40);
const out = path.join(ROOT, "public", "audio", "music.wav");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([h, data]));
console.log("wrote", out, SECONDS + "s");
