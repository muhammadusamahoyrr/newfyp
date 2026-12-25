# Attorney.AI promo video: footage audit, storyboard and timing plan

Target: 1920×1080, 30 fps, **2:15 (135 s = 4,050 frames)**. It runs as a loop on the expo screen and as a standalone film.
Rule for every frame: only real footage and real system structure. No invented features, numbers, users or logos.

---

## 1. Footage audit (2026-12-18)

| Key | File | Length | Size | What it shows | Use? |
|---|---|---|---|---|---|
| `client.login` | Desktop/AttorneyAI Client Demo Videos/01-Login-and-Overview.mp4 | 30.5 s | 1440×900 | Login hero → client Overview ("Assalam o Alaikum, Demo") | Yes, short |
| `client.intake` | …/02-Legal-Intake.mp4 | 115.6 s | 1440×900 | 5-step intake: role → "What happened?" → follow-up questions → laws summary → confirm category | **Yes, core** |
| `client.chat` | …/03-AI-Chat.mp4 | 71.0 s | 1440×900 | AI chat: khula question → cited answer; Roman Urdu follow-up and answer | **Yes, core** |
| `lawyer.dashboard` | Desktop/AttorneyAI Lawyer Demo Videos/01-Lawyer-Dashboard.mp4 | 49.8 s | 1440×900 | Lawyer login → onboarding → dashboard (daily brief, quick tiles) | Yes |
| `lawyer.appointments` | …/02-Appointment-Request-Accept.mp4 | 62.8 s | 1440×900 | Request waiting → Accept → calendar + "Video call consultation" card | Yes |
| `lawyer.research` | …/03-AI-Research.mp4 | 43.2 s | 1440×900 | "Ask anything about Pakistani law" → PPC theft answer with section chips | **Yes, core** |
| `lawyer.drafting` | …/04-Draft-with-AI.mp4 | 67.2 s | 1440×900 | Template library → Draft Assistant → generated legal notice | **Yes, core** |
| `lawyer.clients` | …/05-Clients.mp4 | 17.1 s | 1440×900 | Clients page, one client card | Optional (thin) |
| ✗ | Desktop/Videos/Screen Recordings/Screen Recording 2026-11-10 171047.mp4 | 62.9 s | 1918×822 | **A different product (ScrapeOnce flow builder)** | No |
| ✗ | Downloads/WhatsApp Video 2026-12-02 … .mp4 | 27.5 s | 478×850 portrait | A person talking to camera, not the product | No |

Brand assets: `frontend/public/logo-mark.png` (shield + scales + circuit), `logo.png`, `auth/lahore-high-court.jpg`, `auth/law-book.mp4`, `auth/islamabad.mp4`, `auth/flag.mp4` (login backgrounds already in the app).

### Gaps and problems (decide before building)

1. **No admin footage at all.** Scene 4 cannot be made from real recordings yet. Admin screens in the code: Dashboard, Users, KYC (lawyer verification), Lawyer monitoring, Case tracking, Appointment reports, Payments, System settings.
2. **No lawyer-matching footage.** "Smart Lawyer Matching" is half of the project title, but no clip shows the matched-lawyer list or booking from it.
3. **All clips are from 2026-10-21, before the later redesigns:** lawyer UI redesign (11-28), admin redesign (12-09), light default theme (12-11), the new client Dark theme (12-13) and realistic demo names (12-07). The clips show the old dark UI, "Demo Client"/"Demo Lawyer" names, and dashboards full of **0** counters. Judges who then see the live app will notice the mismatch.
4. Clips are 1440×900 (16:10). They go into a 16:10 browser frame inside the 16:9 canvas. Text in them is small, so zoom-ins are needed for readability anyway.
5. No music or voice files exist yet. Both start as silent placeholders.

**Recommendation:** re-record with the current UI, the realistic demo accounts and populated data (recording plan in section 5). The project is built so that each clip is one line in `src/config/assets.ts`, so I can build now with the October clips and swap in new ones later without touching the scenes.

---

## 2. Visual system

- **Theme:** the app's current LIGHT theme (off-white stage, white browser window). Brand colours as accents.\n- **Palette:** deep teal `#1A2E35` (type and dark accents), dark navy `#0F1C22` (depth layer and shadows), emerald `#078F80` (lines, active states), turquoise `#40F0DC` (used sparingly: highlight rings, arrow heads, the one key word per title), off-white `#F7F8F6` (type).
- **No** neon glow, lens flares, particle storms, stock "AI brain" imagery or rainbow gradients. Depth comes from light, shadow and perspective instead.
- **Type:** a serif for headings (matches the app's "Your legal matters, in one place." serif), Inter for labels and subtitles. Both are bundled locally, so rendering works offline.
- **"3D" treatment (real, not fake UI):** each recording plays inside a thin browser frame placed on a CSS 3D plane (`perspective` + `rotateY/rotateX`). The camera dollies and tilts toward the screen, then flattens to face-on when a feature is called out. The logo intro uses a layered parallax extrusion of the real logo mark. This gives the 3D look without inventing any screens.
- **Callouts:** a 2 px turquoise rounded-rectangle ring draws itself around a real UI element, then a short label card slides out from it with a thin leader line. Zooms are smooth camera moves on the real footage, one feature at a time.
- **Section titles:** small step label ("02 · Client") plus a large serif title, with a line that wipes in from the left. On screen for about 1.5 s.
- **Transitions:** the screen plane slides back into depth while the next one comes forward (a "card deck" push), or a teal wipe between sections. Same 20-frame ease everywhere.
- **Motion curve:** one shared easing (`cubic-bezier(0.22, 1, 0.36, 1)`) and one spring config, so the whole film moves the same way.

---

## 3. Storyboard and timing (v2, 2026-12-18)

v1 cut every module into 4–6 second fragments, so it looked choppy. **v2 shows each module as one continuous recording of the real app**, from the first click to the result. The recordings are made by script (`scripts/record-client.mjs journey|chat`, `scripts/record-lawyer.mjs journey`), so they can be re-shot the same way at any time.

- Waits for the AI are recorded **faster than real time** (6–8×). The film marks every such moment with an "AI working · shown N× faster" badge. Ordinary clicking and typing plays at 1.3–1.8× and also shows its speed. Nothing is hidden.
- A segment marked *join* is a hard cut on an unchanged screen, so the module still reads as one take. The only part removed is 60 s in the client intake where the screen did not change at all.
- The address bar shows the **real page path** the recorder saw at that moment.
- Section numbers are worked out from the scenes that are actually in the film, so there is never a gap.

Film time (m:ss) · 30 fps · **total 3:48**

### Scene 1: Logo intro, 0:00–0:08
Logo builds in 3D, wordmark and subtitle. VO: "Legal help shouldn't start with confusion." / "Meet Attorney.AI."

### Scene 2: 01 · For clients, 0:07–1:57 (one intake take + AI chat)
Case: the cheque-bounce demo case from `Documents/AttorneyAI demo documents/DEMO-SCRIPT-cheque-bounce.txt` (the case whose law came out right in 3 of 3 test runs).

| Segment (clip seconds, speed) | On screen | Headline |
|---|---|---|
| journey 0.8→22.9, 1.6× | Criminal → Cheque bounce, short form, Plaintiff, Punjab, Lahore | A guided legal intake |
| 22.9→37.4, 1.5× | Story pasted, papers ticked | The story, and the papers they have |
| 37.4→64.5, 1.8× | AI asks 3 questions, answered from the demo facts | The AI asks only for missing facts |
| 124→131, 1.5× (AI wait 12×) | "Analysing case…" | The AI builds the case |
| 131→160.6, 1.6× | Summary, "Before you meet a lawyer", next steps; zoom + ring on **PPC 1860 Section 489-F** | A structured case, with the law that applies |
| 160.6→165.4 | Confirm & open case | Confirmed and opened as a case |
| 165.4→181.6 | AI-recommended lawyer → profile | AI matches the right lawyer |
| 181.6→195.9 | Booking modal, request sent | Book a consultation |
| chat 0.5→32.5, 1.4× | English question → cited 489-F answer → Roman Urdu follow-up | Ask anything… / Follow up in Roman Urdu |

### Scene 3: 02 · For lawyers, 1:56–3:10 (one take through the sidebar)

| Segment | On screen | Headline |
|---|---|---|
| journey 0.8→13.3, 1.5× | Dashboard metrics and charts | A live view of the practice |
| 13.3→33, 1.4× | Appointments → a real pending request → Accept & confirm → "Appointment confirmed" | Accept a consultation request |
| 33→48, 1.5× (AI wait 6×) | AI Assistant: eviction grounds under the Punjab Rented Premises Act 2009 | AI legal research |
| 48→67.3, 1.3× | Answer, zoom + ring on the automated evidence check, then the LHC judgments | Every claim checked against its source |
| 67.3→77.3 | Template library | A library of Pakistani templates |
| 77.3→101.6 (AI wait 6×) | Draft with AI: legal notice for unpaid rent, placeholders marked | Draft with AI, every blank marked |

### Scene 4: 03 · For administrators (pending)
Recorded as soon as the demo admin can log in (the password in demo-accounts.txt is out of date). Until then the scene is left out of the film automatically and the AI engine becomes 03.

### Scene 5: Inside the AI engine (LangGraph), 3:09–3:39
Animated diagram of the real graph in `backend/app/ai/graph/supervisor.py` (unchanged from v1).

### Scene 6: Outro, 3:38–3:48
Logo, name, credits. VO: "Attorney.AI. From the first question to the right lawyer."

### Audio
- **Voice-over:** offline Windows voice (Microsoft David), generated from `src/config/narration.json` by `node scripts/make-voice.mjs`. Each subtitle lasts exactly as long as its spoken line. Replace the .wav files with a human recording any time.
- **Music:** an original ambient bed generated by `node scripts/make-music.mjs` (no third-party audio). It ducks under the voice.
