// Original synthesized sound effects for the Cinematic promo (no third-party audio).
//   node scripts/make-sfx.mjs  ->  public/audio/sfx/whoosh.wav, blip.wav
import fs from "node:fs";
const SR = 44100;
fs.mkdirSync("public/audio/sfx", { recursive: true });
const wav = (file, samples) => {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  fs.writeFileSync(file, b);
};
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

// whoosh: noise through a band-pass whose centre sweeps up then down, with a soft swell
{
  const n = Math.round(SR * 0.9);
  const out = new Array(n);
  let lp1 = 0, lp2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const fc = 300 + 2600 * Math.sin(Math.PI * t) ** 1.5;
    const a = 1 - Math.exp((-2 * Math.PI * fc) / SR);
    const x = rnd();
    lp1 += a * (x - lp1);
    lp2 += a * 0.35 * (x - lp2);
    out[i] = (lp1 - lp2) * Math.sin(Math.PI * t) ** 2.2 * 0.9;
  }
  wav("public/audio/sfx/whoosh.wav", out);
}

// blip: short soft sine chirp for AI nodes lighting up
{
  const n = Math.round(SR * 0.22);
  const out = new Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    ph += (2 * Math.PI * (880 + 660 * (i / n))) / SR;
    const env = Math.min(1, t / 0.008) * Math.exp(-t / 0.06);
    out[i] = (Math.sin(ph) * 0.8 + Math.sin(ph * 2) * 0.15) * env * 0.5;
  }
  wav("public/audio/sfx/blip.wav", out);
}
console.log("sfx written");
