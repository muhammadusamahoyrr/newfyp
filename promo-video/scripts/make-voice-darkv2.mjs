// Female narrator voice-over generator for AttorneyPromoDarkV2
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src", "darkpromo", "narration.darkv2.json");
const OUT = path.join(ROOT, "src", "darkpromo", "voice.darkv2.generated.json");
const VO = path.join(ROOT, "public", "audio", "vo-darkv2");
const EDGE = path.join(ROOT, ".venv-tts", "Scripts", "edge-tts.exe");
const FFPROBE = path.join(ROOT, "node_modules", "@remotion", "compositor-win32-x64-msvc", "ffprobe.exe");
fs.mkdirSync(VO, { recursive: true });

const doc = JSON.parse(fs.readFileSync(SRC, "utf8"));
const voice = process.env.VOICE || doc.voice;
const rate = process.env.RATE || doc.rate || "+0%";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const seconds = (f) => {
  try {
    const out = execFileSync(
      FFPROBE,
      ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", f],
      { stdio: ["ignore", "pipe", "ignore"] },
    )
      .toString()
      .trim();
    const n = Number(out);
    if (Number.isFinite(n) && n > 0) return n;
  } catch {
    // Fallback: Edge-TTS writes 48 kbps CBR MP3 (6000 bytes/sec)
  }
  return Math.max(1.2, fs.statSync(f).size / 6000);
};

const out = {};
for (const [id, l] of Object.entries(doc.lines)) {
  const file = path.join(VO, `${id}.mp3`);
  const existsGood = fs.existsSync(file) && fs.statSync(file).size > 2048;
  if (!process.env.SKIP_TTS && !(process.env.RESUME !== "0" && existsGood)) {
    let lastErr;
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        execFileSync(EDGE, ["--voice", voice, `--rate=${rate}`, "--text", l.say, "--write-media", file], {
          stdio: ["ignore", "ignore", "pipe"],
        });
        if (fs.existsSync(file) && fs.statSync(file).size > 1024) {
          lastErr = null;
          break;
        }
      } catch (e) {
        lastErr = e;
        process.stdout.write(`[retry ${id} #${attempt}] `);
        await sleep(1200 * attempt);
      }
    }
    if (lastErr) throw lastErr;
    await sleep(300);
  }
  out[id] = {
    text: l.text,
    vo: `audio/vo-darkv2/${id}.mp3`,
    dur: Math.round(seconds(file) * 100) / 100,
  };
  process.stdout.write(`${id} ${out[id].dur}s  `);
}
fs.writeFileSync(OUT, JSON.stringify({ voice, rate, lines: out }, null, 2));
console.log(`\nwritten ${path.relative(ROOT, OUT)}`);
