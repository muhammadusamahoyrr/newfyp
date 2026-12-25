// Voice-over for the Launch promo (src/launch/Launch.tsx).
//   node scripts/make-voice-launch.mjs            (sends the 'say' lines to Microsoft Edge TTS)
//   SKIP_TTS=1 node scripts/make-voice-launch.mjs (re-measure only, e.g. after dropping in human recordings)
// Writes public/audio/vo-launch/<id>.mp3 and src/launch/voice.generated.json ({id: {text, vo, dur}}).
// To use a real voice artist: record each line as public/audio/vo-launch/<id>.mp3, then run with SKIP_TTS=1;
// the film re-times itself to the new lengths.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src", "launch", "narration.launch.json");
const OUT = path.join(ROOT, "src", "launch", "voice.generated.json");
const VO = path.join(ROOT, "public", "audio", "vo-launch");
const EDGE = path.join(ROOT, ".venv-tts", "Scripts", "edge-tts.exe");
const FFPROBE = path.join(ROOT, "node_modules", "@remotion", "compositor-win32-x64-msvc", "ffprobe.exe");
fs.mkdirSync(VO, { recursive: true });

const doc = JSON.parse(fs.readFileSync(SRC, "utf8"));
const voice = process.env.VOICE || doc.voice;
const rate = process.env.RATE || doc.rate || "+0%";
const seconds = (f) =>
  Number(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", f]).toString().trim());

const out = {};
for (const [id, l] of Object.entries(doc.lines)) {
  const file = path.join(VO, `${id}.mp3`);
  if (!process.env.SKIP_TTS) {
    execFileSync(EDGE, ["--voice", voice, `--rate=${rate}`, "--text", l.say, "--write-media", file], { stdio: "ignore" });
  }
  out[id] = { text: l.text, vo: `audio/vo-launch/${id}.mp3`, dur: Math.round(seconds(file) * 100) / 100 };
  process.stdout.write(`${id} ${out[id].dur}s  `);
}
fs.writeFileSync(OUT, JSON.stringify({ voice, rate, lines: out }, null, 2));
console.log(`\nwritten ${path.relative(ROOT, OUT)}`);
