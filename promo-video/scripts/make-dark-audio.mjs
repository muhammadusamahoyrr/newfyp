// Generates a 59-second cinematic dark-emerald promo soundtrack + synced SFX
// Output: promo-video/public/audio/dark-promo-sfx.wav (44.1 kHz stereo 16-bit PCM)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "audio", "dark-promo-sfx.wav");
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const SR = 44100;
const DUR = 59.0;
const N = Math.floor(SR * DUR);
const L = new Float32Array(N);
const R = new Float32Array(N);

const clamp = (x, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x));
const rng = (() => {
  let s = 123456789;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
})();

// 1) Deep cinematic ambient chord pad (D minor 9 -> Bb maj7 -> G min9 -> A sus4)
const chords = [
  [73.42, 110.0, 146.83, 174.61, 220.0, 329.63], // Dm9
  [58.27, 116.54, 146.83, 174.61, 220.0],        // Bbmaj7
  [49.0, 98.0, 146.83, 174.61, 233.08, 293.66],  // Gm9
  [55.0, 110.0, 164.81, 196.0, 293.66],          // A7sus4
];
const chordDur = 7.375;

for (let i = 0; i < N; i++) {
  const t = i / SR;
  const ci = Math.floor(t / chordDur) % chords.length;
  const ct = t % chordDur;
  const env =
    Math.min(1, ct / 1.4) * Math.min(1, (chordDur - ct) / 1.2) *
    Math.min(1, t / 1.8) * Math.min(1, (DUR - t) / 2.2);

  let padL = 0;
  let padR = 0;
  const notes = chords[ci];
  for (let k = 0; k < notes.length; k++) {
    const f = notes[k];
    const det = 1 + (k % 2 === 0 ? 0.0022 : -0.0022);
    const breath = 0.72 + 0.28 * Math.sin(2 * Math.PI * (0.14 + k * 0.03) * t + k);
    const w = k === 0 ? 0.16 : 0.048 / Math.sqrt(k + 1);
    padL += Math.sin(2 * Math.PI * f * t + k * 0.7) * w * breath;
    padR += Math.sin(2 * Math.PI * f * det * t + k * 1.1) * w * breath;
  }

  // Subtle rhythmic sub pulse (108 BPM = 1.8 Hz) from 4s to 54s
  let pulse = 0;
  if (t >= 3.5 && t <= 54.5) {
    const beatT = (t - 3.5) % 0.5556;
    const pEnv = Math.exp(-beatT * 9.5) * Math.min(1, (t - 3.5) / 2.0) * Math.min(1, (54.5 - t) / 2.5);
    pulse = Math.sin(2 * Math.PI * (55 - beatT * 28) * beatT) * pEnv * 0.11;
  }

  L[i] += padL * env + pulse;
  R[i] += padR * env + pulse;
}

// Helper: filtered noise whoosh at time center (seconds)
function addWhoosh(atSec, lengthSec = 0.9, amp = 0.18, pan = 0) {
  const start = Math.max(0, Math.floor((atSec - lengthSec * 0.5) * SR));
  const len = Math.floor(lengthSec * SR);
  let y1 = 0;
  let y2 = 0;
  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= N) break;
    const p = k / len;
    const env = Math.sin(Math.PI * p) ** 2;
    const white = rng() * 2 - 1;
    // Sweep low-pass cutoff up then down
    const cutoff = 0.04 + 0.38 * Math.sin(Math.PI * p);
    y1 += cutoff * (white - y1);
    y2 += cutoff * (y1 - y2);
    const val = y2 * env * amp;
    L[idx] += val * (1 - Math.max(0, pan));
    R[idx] += val * (1 + Math.min(0, pan));
  }
}

// Helper: crisp mechanical key tick
function addKeyTick(atSec, amp = 0.11, pitch = 1.0) {
  const start = Math.floor(atSec * SR);
  const len = Math.floor(0.055 * SR);
  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= N) break;
    const t = k / SR;
    const click = Math.sin(2 * Math.PI * (1450 * pitch) * t) * Math.exp(-t * 120);
    const thud = Math.sin(2 * Math.PI * (240 * pitch) * t) * Math.exp(-t * 75);
    const noise = (rng() * 2 - 1) * Math.exp(-t * 180) * 0.4;
    const s = (click * 0.35 + thud * 0.6 + noise) * amp;
    L[idx] += s;
    R[idx] += s;
  }
}

// Helper: crystalline notification chime
function addChime(atSec, freq = 880, dur = 0.65, amp = 0.09) {
  const start = Math.floor(atSec * SR);
  const len = Math.floor(dur * SR);
  for (let k = 0; k < len; k++) {
    const idx = start + k;
    if (idx >= N) break;
    const t = k / SR;
    const env = Math.min(1, t / 0.008) * Math.exp(-t * 5.2);
    const s =
      (Math.sin(2 * Math.PI * freq * t) * 0.7 +
        Math.sin(2 * Math.PI * freq * 1.5 * t) * 0.2 +
        Math.sin(2 * Math.PI * freq * 2.0 * t) * 0.1) *
      env *
      amp;
    L[idx] += s * 0.92;
    R[idx] += s * 1.0;
  }
}

// 2) Transition whooshes matching scene cuts
addWhoosh(0.8, 1.3, 0.22, -0.2);   // Logo horizon reveal
addWhoosh(4.1, 1.0, 0.20, 0.2);    // Cut to keyboard
addWhoosh(9.6, 1.1, 0.20, -0.1);   // Pull back to laptop UI
addWhoosh(13.8, 1.0, 0.22, 0.15);  // Morph to agent workflow
addWhoosh(23.1, 0.9, 0.18, -0.1);  // Case assessment reveal
addWhoosh(27.2, 1.0, 0.22, 0.25);  // Split screen real human + matching
addWhoosh(41.2, 1.2, 0.22, 0);     // Pull back to wide office
addWhoosh(52.2, 1.4, 0.24, 0);     // Outro logo horizon

// 3) Keyboard typing ticks (4.5s -> 11.4s)
for (let t = 4.6; t < 11.3; t += 0.11 + rng() * 0.08) {
  addKeyTick(t, 0.065 + rng() * 0.04, 0.85 + rng() * 0.35);
}
// Enter/Send click
addChime(12.6, 659.25, 0.55, 0.12);

// 4) Agent workflow step check chimes (5 ascending harmonic tones)
[15.4, 17.0, 18.6, 20.1, 21.7].forEach((t, i) => {
  addChime(t, [523.25, 587.33, 659.25, 783.99, 1046.5][i], 0.55, 0.08);
});

// 5) Case assessment ready chime
addChime(23.6, 783.99, 0.8, 0.10);
addChime(23.75, 1174.66, 0.8, 0.07);

// 6) Lawyer cards pop chimes + consultation confirmed chord
addChime(30.4, 659.25, 0.4, 0.06);
addChime(31.0, 783.99, 0.4, 0.06);
addChime(31.6, 987.77, 0.4, 0.06);
addChime(36.3, 523.25, 0.9, 0.11);
addChime(36.4, 659.25, 0.9, 0.09);
addChime(36.5, 1046.5, 1.0, 0.09);

// 7) Outro warm resolve chord
addChime(53.0, 587.33, 1.8, 0.08);
addChime(53.12, 880.0, 1.8, 0.07);

// Soft limiter + 16-bit PCM WAV writer
const header = Buffer.alloc(44);
const dataSize = N * 4;
header.write("RIFF", 0);
header.writeUInt32LE(36 + dataSize, 4);
header.write("WAVE", 8);
header.write("fmt ", 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(2, 22);
header.writeUInt32LE(SR, 24);
header.writeUInt32LE(SR * 4, 28);
header.writeUInt16LE(4, 32);
header.writeUInt16LE(16, 34);
header.write("data", 36);
header.writeUInt32LE(dataSize, 40);

const pcm = Buffer.alloc(dataSize);
for (let i = 0; i < N; i++) {
  const sL = Math.tanh(L[i] * 1.15);
  const sR = Math.tanh(R[i] * 1.15);
  pcm.writeInt16LE(Math.round(clamp(sL) * 32767), i * 4);
  pcm.writeInt16LE(Math.round(clamp(sR) * 32767), i * 4 + 2);
}

fs.writeFileSync(OUT, Buffer.concat([header, pcm]));
console.log(`Generated ${path.relative(ROOT, OUT)} (${DUR}s, ${(pcm.length / 1e6).toFixed(1)} MB)`);
