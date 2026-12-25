// Voice + synthesised sound bed for the idea film sample (src/idea/Sample.tsx). Writes public/idea/.
//   node scripts/make-idea-audio.mjs             (sends only the three script lines to Microsoft Edge TTS)
//   SKIP_TTS=1 node scripts/make-idea-audio.mjs  (re-mix only)
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const run = (cmd, args) => promisify(execFile)(cmd, args, { timeout: 45000 });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "idea");
const RAW = path.join(ROOT, "out", "idea-raw");
const BIN = path.join(ROOT, "node_modules", "@remotion", "compositor-win32-x64-msvc");
const EDGE = path.join(ROOT, ".venv-tts", "Scripts", "edge-tts.exe");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(RAW, { recursive: true });
const SR = 48000;
const LEN = 12;
const N = SR * LEN;

const writeWav = (file, ch) => {
  const n = ch[0].length;
  const b = Buffer.alloc(44 + n * 4);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 4, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) b.writeInt16LE(Math.round(Math.tanh(ch[c][i]) * 32000), 44 + i * 4 + c * 2);
  fs.writeFileSync(file, b);
};

// ---- bed: drone -> riser -> impact -> warm pad + pulse -> chime
const L = new Float32Array(N);
const R = new Float32Array(N);
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const put = (i, v, pan) => {
  L[i] += v * Math.min(1, 1 - pan);
  R[i] += v * Math.min(1, 1 + pan);
};
const add = (t0, dur, fn, pan = 0) => {
  const a = Math.floor(t0 * SR);
  const z = Math.min(N, Math.floor((t0 + dur) * SR));
  for (let i = a; i < z; i++) put(i, fn((i - a) / SR, (i - a) / (z - a)), pan);
};
const S = (f, t) => Math.sin(2 * Math.PI * f * t);
// swept band-pass noise
const whoosh = (t0, dur, f0, f1, amp, pan0 = 0, pan1 = 0) => {
  let lo = 0;
  let bp = 0;
  const a = Math.floor(t0 * SR);
  const z = Math.min(N, Math.floor((t0 + dur) * SR));
  for (let i = a; i < z; i++) {
    const k = (i - a) / (z - a);
    const f = 2 * Math.sin((Math.PI * f0 * (f1 / f0) ** k) / SR);
    lo += f * bp;
    bp += f * (rnd() - lo - 0.5 * bp);
    put(i, bp * amp(k), pan0 + (pan1 - pan0) * k);
  }
};
add(0, 3, (t, k) => (S(55, t) * 0.16 + S(82.4, t) * 0.07 + S(110.4, t) * 0.04) * Math.min(1, t / 0.8) * (1 - k ** 8));
whoosh(1.5, 1.45, 300, 6000, (k) => 0.16 * k ** 2.6);
add(1.5, 1.45, (t, k) => S(110 + 60 * t, t) * 0.07 * k * k);
add(2.95, 2.2, (t) => Math.sin(2 * Math.PI * (38 * t + 14 * (1 - Math.exp(-t * 9)))) * 0.75 * Math.exp(-t * 2.4));
whoosh(2.95, 1.2, 5000, 200, (k) => 0.14 * (1 - k) ** 3);
[[146.83, -0.3], [220, 0.3], [293.66, -0.5], [369.99, 0.5], [440, 0]].forEach(([f, p], j) =>
  add(3.3, 8.7, (t) => (S(f, t) + 0.5 * S(f * 1.003, t) + 0.25 * S(f * 2, t)) * 0.032 * Math.min(1, t / (1.6 + j * 0.25)) * Math.min(1, (8.7 - t) / 1.4) * (0.82 + 0.18 * S(0.4 + j * 0.07, t)), p),
);
add(3.3, 8.7, (t) => S(73.42, t) * 0.13 * Math.min(1, t / 1.5) * Math.min(1, (8.7 - t) / 1.2));
for (let b = 5; b < 11; b += 0.5) add(b, 0.28, (t) => Math.sin(2 * Math.PI * (48 * t + 5 * (1 - Math.exp(-t * 30)))) * 0.2 * Math.exp(-t * 15));
whoosh(5.05, 0.75, 500, 3200, (k) => 0.12 * Math.sin(Math.PI * k) ** 2, -0.7, 0);
whoosh(5.75, 0.95, 2600, 700, (k) => 0.13 * Math.sin(Math.PI * k) ** 2, 0, 0.7);
[0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24].forEach((n, i) => add(6.05 + i * 0.045, 0.3, (t) => S(1174.66 * 2 ** (n / 12), t) * 0.016 * Math.exp(-t * 16), (i - 5) / 7));
[587.33, 880, 1174.66, 1479.98].forEach((f, i) => add(8.05 + i * 0.09, 3, (t) => (S(f, t) + 0.3 * S(f * 2.01, t)) * 0.07 * Math.exp(-t * 1.7), (i - 1.5) / 3));
whoosh(8.35, 1.0, 2500, 7000, (k) => 0.035 * Math.sin(Math.PI * k) ** 2, -0.6, 0.6);
writeWav(path.join(OUT, "bed.wav"), [L, R]);
console.log("bed ok");

// ---- voices, one finished track each so a choice is just a prop
const voices = { sonia: "en-GB-SoniaNeural", ava: "en-US-AvaMultilingualNeural", neerja: "en-IN-NeerjaNeural" };
const lines = [
  ["Where do I even begin?", 0.35, "-8%"],
  ["Meet Attorney A.I.", 4.75, "-6%"],
  ["Justice, within reach.", 8.85, "-10%"],
];
await Promise.all(
  Object.entries(voices).map(async ([id, voice]) => {
    const files = await Promise.all(
      lines.map(async ([text, , rate], i) => {
        const f = path.join(RAW, `${id}-${i}.mp3`);
        if (!process.env.SKIP_TTS) await run(EDGE, ["--voice", voice, `--rate=${rate}`, "--text", text, "--write-media", f]);
        const { stdout } = await run(path.join(BIN, "ffprobe.exe"), ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", f]);
        console.log(id, i, `${Number(stdout).toFixed(2)}s`);
        return f;
      }),
    );
    const mixed = lines.map(([, at], i) => `[${i}]aresample=48000,adelay=${at * 1000}:all=1[a${i}]`).join(";");
    await run(path.join(BIN, "ffmpeg.exe"), [
      "-y", "-v", "error", ...files.flatMap((f) => ["-i", f]),
      "-filter_complex", `${mixed};[a0][a1][a2]amix=inputs=3:normalize=0,volume=1.5,apad=whole_dur=${LEN}[o]`,
      "-map", "[o]", "-ac", "2", "-t", String(LEN), path.join(OUT, `vo-${id}.wav`),
    ]);
  }),
);
console.log(fs.readdirSync(OUT).join(" "));
