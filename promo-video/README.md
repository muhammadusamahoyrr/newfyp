# Attorney.AI promo video (Remotion)

1920×1080, 30 fps, light theme (the app's current theme). Plan and timing: [STORYBOARD.md](STORYBOARD.md).

## Run

```bash
cd promo-video
npm install            # once
npm run studio         # live preview + timeline at http://localhost:3000
```

## Render the final MP4

```bash
npx remotion render FullVideo out/attorney-ai-promo.mp4 --port=3123 --browser-executable="C:/Program Files/Google/Chrome/Application/chrome.exe"
```

- Without subtitles: add `--props="{\"showSubtitles\":false}"`.
- One scene only: replace `FullVideo` with `S1-LogoIntro`, `S2-Client`, `S3-Lawyer`, `S4-Admin`, `S5-Architecture` or `S6-Outro`.
- Test one frame: `npx remotion still FullVideo out/frame.png --frame=300 --port=3123 --browser-executable=...`
- `--browser-executable` uses the installed Chrome. Leave it out and Remotion downloads its own headless Chrome the first time.
- H.264, CRF 16 and 2 parallel frames are set in `remotion.config.ts` (low-RAM machine).

## Where things live

| Change | File |
|---|---|
| Swap a recording, music | `src/config/assets.ts` (the only place footage paths are set) |
| Trim points, zooms, callout rings, feature labels | `src/config/storyboard.ts` |
| Voice-over script and subtitle timing | `src/config/narration.json` (then `node scripts/make-voice.mjs`) |
| Scene order and lengths | `src/config/timeline.ts` |
| Name, tagline, credits | `src/config/project.ts` |
| Colours, fonts, easing | `src/theme.ts` |

A clip with `file: null` renders as a striped "FOOTAGE PENDING" card. That way a fake screen can never end up in the film.

Only screen recordings of Attorney.AI go into `public/footage/`. No personal or camera videos.

## Adding a recording

1. Record the app in the **light theme**, browser window at **1920×1080**, at 100 % zoom, with the bookmarks bar hidden. Move the cursor slowly and pause about 1 s on each key screen.
2. Save it as, e.g., `public/footage/client-intake.mp4`.
3. In `src/config/assets.ts`, set `clientIntake: { file: "footage/client-intake.mp4", ... }`.
4. In Studio, scrub each shot of that clip and adjust `from` / `to`, the `camera` points and the `callouts` boxes in `src/config/storyboard.ts`. Boxes are fractions of the screen (x, y, width, height).

Clips in use: `client-journey`, `client-chat`, `lawyer-journey`, and `admin-journey` (pending). Each MP4 has a matching `.json` file with the real page paths, fast-forward segments and event marks. The film uses it for the address bar and the speed badges.

### Recording by script (what made the current clips)

With the demo app running (`start-demo.bat`, frontend on :3001), these log in with the accounts in `Documents/AttorneyAI demo documents/demo-accounts.txt` and record headless Chrome at 1920×1080. Each module is one continuous take:

```
node scripts/record-client.mjs journey      # cheque-bounce intake -> case -> match -> booking
node scripts/record-client.mjs chat         # AI chat, English + Roman Urdu
node scripts/record-lawyer.mjs journey      # dashboard -> accept request -> research -> drafting
node scripts/sheet.mjs client-journey 5 4   # contact sheet to pick in/out points
```

Waits for the AI are recorded faster than real time and labelled in the film. `journey` creates real cases and appointment requests in the local demo DB. The lawyer journey accepts the newest pending request, so book one first as the demo client. A role scene whose clip is `null` (admin, for now) is left out of `FullVideo`, and the section numbers close up.

## Voice-over and music

```
node scripts/make-voice.mjs   # src/config/narration.json -> public/audio/vo/*.wav + narration.generated.json (offline Windows voice)
node scripts/make-music.mjs   # original ambient bed -> public/audio/music.wav
```

- Edit the narration in `src/config/narration.json` (`at` = seconds into the scene, `text` = subtitle, `say` = optional spelling for the voice). Then run `make-voice` again. It warns you if two lines overlap.
- To use a human voice, replace the `.wav` files with recordings of the same lines.

## Launch promo (Launch composition, ~60 s, Roman Urdu)

`out/attorney-ai-launch-v1.mp4`, source in `src/launch/`.

- **Edit words, CTA and contact details:** `src/launch/launch.config.ts`. Contact fields are placeholders (`[WEBSITE URL]`, `[EMAIL]`, `[WHATSAPP]`, `[QR CODE ASSET]`) until real, verified details are filled in. Unfilled fields show as dashed empty slots; set `showPlaceholderSlots: false` to hide them.
- **Voice-over:** `src/launch/narration.launch.json`. `text` is the Roman Urdu caption; `say` is the same line in Urdu script for the voice (Edge TTS `ur-PK-UzmaNeural`). Rebuild with `npm run voice:launch`. To use a human voice artist, save each line as `public/audio/vo-launch/<id>.mp3`, then run `SKIP_TTS=1 node scripts/make-voice-launch.mjs`. The film re-times itself to the new lengths.
- **Render:** `npm run render:launch`. This renders to MKV, then remuxes to `out/attorney-ai-launch-v1.mp4`.
- **Product screens:** frames from the real recordings (`public/screens/`). The rings and zoom points are in `SHOTS` in `src/launch/Launch.tsx`.

## Cinematic promo (Cinematic composition, 60 s, English tagline)

`out/attorney-ai-cinematic-v1.mp4`, source `src/cinematic/Cinematic.tsx`.
- Live-action shots are free Pexels stock clips in `public/stock/` (pages listed in `public/stock/CREDITS.md`). The actors are not users and are never presented as testimonials.
- Product screens are real app frames. The lawyer's name on the match card is blurred.
- Voice: `public/audio/vo-cine/tagline.mp3` (Edge TTS, en-US-AndrewNeural). Sound effects come from `node scripts/make-sfx.mjs` (synthesized, original).
- The URL on the end card comes from `src/launch/launch.config.ts` (`website`); it is a placeholder until filled in.
- Render: `npm run render:cinematic`.
