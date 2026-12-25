// Builds the voice-over from src/config/narration.json with a natural neural voice
// (Microsoft Edge text-to-speech, via the edge-tts package in promo-video/.venv-tts).
//   node scripts/make-voice.mjs              (VOICE=en-US-AndrewNeural, RATE=+0% by default)
// Sends only the narration lines to Microsoft's speech service.
// Writes public/audio/vo/<line>.mp3 and src/config/narration.generated.json with each
// line's measured length, which the film uses to time captions and to keep every shot
// on screen at least as long as its line. Replace an .mp3 with a human recording of
// the same line any time, then re-run with SKIP_TTS=1 to re-measure only.
//
// Setup once:  python -m venv .venv-tts && .venv-tts/Scripts/python -m pip install edge-tts
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src", "config", "narration.json");
const OUT = path.join(ROOT, "src", "config", "narration.generated.json");
const VO = path.join(ROOT, "public", "audio", "vo");
const EDGE = path.join(ROOT, ".venv-tts", "Scripts", "edge-tts.exe");
const FFPROBE = path.join(ROOT, "node_modules", "@remotion", "compositor-win32-x64-msvc", "ffprobe.exe");
const VOICE = process.env.VOICE || "en-US-AndrewNeural";
const RATE = process.env.RATE || "+0%";
fs.mkdirSync(VO, { recursive: true });

const doc = JSON.parse(fs.readFileSync(SRC, "utf8"));

const seconds = (file) =>
  Number(
    execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file])
      .toString()
      .trim(),
  );

const lines = {};
for (const [id, l] of Object.entries(doc.lines)) {
  const file = path.join(VO, `${id}.mp3`);
  if (!process.env.SKIP_TTS) {
    execFileSync(EDGE, ["--voice", VOICE, `--rate=${RATE}`, "--text", l.say ?? l.text, "--write-media", file], {
      stdio: "ignore",
    });
  }
  lines[id] = { text: l.text, vo: `audio/vo/${id}.mp3`, dur: Math.round((seconds(file) + 0.25) * 100) / 100 };
  process.stdout.write(`${id} ${lines[id].dur}s  `);
}
console.log();

let problems = 0;
const scenes = {};
for (const [scene, list] of Object.entries(doc.scenes)) {
  scenes[scene] = list.map((p) => ({ at: p.at, ...lines[p.line] }));
  scenes[scene].forEach((l, i) => {
    const next = scenes[scene][i + 1];
    if (next && l.at + l.dur > next.at) {
      problems++;
      console.warn(`OVERLAP ${scene} #${i + 1} ends ${(l.at + l.dur).toFixed(1)}s, next starts ${next.at}s`);
    }
  });
}
fs.writeFileSync(OUT, JSON.stringify({ voice: VOICE, lines, scenes }, null, 2));
console.log(`voice-over written (${VOICE}); ${problems} overlap(s) in fixed-time scenes`);
