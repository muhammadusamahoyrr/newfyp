// 125-second ambient dark-emerald soundtrack bed (sits cleanly beneath female narrator)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "audio", "darkv2-bed.wav");
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const SR = 44100;
const DUR = 125.0;
const N = Math.floor(SR * DUR);
const L = new Float32Array(N);
const R = new Float32Array(N);

const clamp = (x, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x));
const chords = [
  [73.42, 110.0, 146.83, 174.61, 220.0, 329.63], // Dm9
  [58.27, 116.54, 146.83, 174.61, 220.0],        // Bbmaj7
  [49.0, 98.0, 146.83, 174.61, 233.08, 293.66],  // Gm9
  [55.0, 110.0, 164.81, 196.0, 293.66],          // A7sus4
];
const chordDur = 8.0;

for (let i = 0; i < N; i++) {
  const t = i / SR;
  const ci = Math.floor(t / chordDur) % chords.length;
  const ct = t % chordDur;
  const env =
    Math.min(1, ct / 1.8) *
    Math.min(1, (chordDur - ct) / 1.5) *
    Math.min(1, t / 2.2) *
    Math.min(1, (DUR - t) / 3.0);

  let padL = 0;
  let padR = 0;
  const notes = chords[ci];
  for (let k = 0; k < notes.length; k++) {
    const f = notes[k];
    const det = 1 + (k % 2 === 0 ? 0.002 : -0.002);
    const breath = 0.72 + 0.28 * Math.sin(2 * Math.PI * (0.12 + k * 0.03) * t + k);
    const w = k === 0 ? 0.13 : 0.036 / Math.sqrt(k + 1);
    padL += Math.sin(2 * Math.PI * f * t + k * 0.7) * w * breath;
    padR += Math.sin(2 * Math.PI * f * det * t + k * 1.1) * w * breath;
  }

  let pulse = 0;
  if (t >= 3.5 && t <= DUR - 4.0) {
    const beatT = (t - 3.5) % 0.5556;
    const pEnv = Math.exp(-beatT * 10.5) * Math.min(1, (t - 3.5) / 2.0) * Math.min(1, (DUR - 4.0 - t) / 3.0);
    pulse = Math.sin(2 * Math.PI * (55 - beatT * 26) * beatT) * pEnv * 0.075;
  }

  L[i] = padL * env + pulse;
  R[i] = padR * env + pulse;
}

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
  pcm.writeInt16LE(Math.round(clamp(Math.tanh(L[i])) * 32767), i * 4);
  pcm.writeInt16LE(Math.round(clamp(Math.tanh(R[i])) * 32767), i * 4 + 2);
}
fs.writeFileSync(OUT, Buffer.concat([header, pcm]));
console.log(`Generated ${path.relative(ROOT, OUT)} (${DUR}s)`);
