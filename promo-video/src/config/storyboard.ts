import type { ClipKey } from "./assets";

/**
 * Shot list for the product scenes.
 *
 * Each module is ONE continuous recording of the real app (scripts/record-*.mjs).
 * A scene plays it as a few segments:
 *
 * from / to : seconds into the recording.
 * speed     : playback speed of this segment (1 = real time). Anything above 1 is
 *             shown on screen as a speed badge; the parts where the recorder sped
 *             up an AI wait carry their own "AI working" badge.
 * join      : true = continues straight from the previous segment (hard cut on an
 *             unchanged screen, so it reads as one take). false = soft cross-fade.
 * label     : headline above the browser window while this segment plays.
 * camera    : optional gentle zoom keys. at = seconds into the segment (output time);
 *             x, y = point to centre (0..1 of the screen); zoom = 1 shows everything.
 * callouts  : optional ring around a UI element, box = [x, y, w, h] as 0..1 of the screen,
 *             from `at` until `until` (segment output seconds).
 * line      : id of the voice line spoken at the start of this segment (narration.json).
 *             Its text is the caption. The segment is slowed down if needed so it lasts
 *             at least as long as the line.
 *
 * v5: concise promo cut. Keep the real client-to-lawyer path, show the core
 * professional workflows, and leave detailed walkthroughs to the full demo.
 */

export type CameraKey = { at: number; x: number; y: number; zoom: number };
export type Callout = { at: number; until?: number; box: [number, number, number, number]; text?: string };
export type Shot = {
  clip: ClipKey;
  from: number;
  to: number;
  speed?: number;
  join?: boolean;
  label?: string;
  camera?: CameraKey[];
  callouts?: Callout[];
  line?: string;
};

export type RoleSceneConfig = {
  id: "client" | "lawyer" | "admin";
  title: string;
  shots: Shot[];
};

/** Client: guided intake -> cited law -> lawyer match -> booking, with a quick AI draft/chat glimpse. */
export const clientScene: RoleSceneConfig = {
  id: "client",
  title: "For clients",
  shots: [
    { clip: "clientJourney", from: 0.8, to: 17.5, speed: 1.7, line: "c1", label: "A guided legal intake" },
    { clip: "clientJourney", from: 37.4, to: 52.4, speed: 1.9, line: "c3", label: "The AI asks only for missing facts" },
    { clip: "clientJourney", from: 124, to: 131, speed: 1.5, join: true, line: "c4", label: "The AI builds the case" },
    {
      // slower, with a zoom onto "Laws that may apply: PPC 1860 Section 489-F"
      clip: "clientJourney", from: 149.5, to: 157.8, speed: 1.3, line: "c6",
      label: "A structured case, with the law that applies",
      camera: [
        { at: 0, x: 0.5, y: 0.5, zoom: 1 },
        { at: 0.3, x: 0.5, y: 0.5, zoom: 1 },
        { at: 1.5, x: 0.36, y: 0.74, zoom: 1.4 },
        { at: 4.7, x: 0.36, y: 0.74, zoom: 1.4 },
        { at: 6.3, x: 0.5, y: 0.5, zoom: 1 },
      ],
      callouts: [{ at: 1.7, until: 4.6, box: [0.15, 0.805, 0.26, 0.08] }],
    },
    { clip: "clientJourney", from: 165.4, to: 173.75, speed: 1.7, line: "c8", label: "AI matches the right lawyer" },
    { clip: "clientJourney", from: 181.6, to: 187.4, speed: 1.7, line: "c9", label: "Book a consultation" },
    { clip: "clientDraft", from: 47, to: 57, speed: 1.8, line: "c14", label: "A complete legal notice" },
    { clip: "clientChat", from: 16.5, to: 24.5, speed: 2.6, line: "c16", label: "Follow up in Roman Urdu" },
  ],
};

/** Lawyer: dashboard -> accept a request -> case management -> cited research -> drafting. */
export const lawyerScene: RoleSceneConfig = {
  id: "lawyer",
  title: "For lawyers",
  shots: [
    { clip: "lawyerJourney", from: 0.8, to: 7.1, speed: 1.6, line: "l1", label: "A live view of the practice" },
    { clip: "lawyerJourney", from: 13.3, to: 25, speed: 1.6, line: "l2", label: "Accept a consultation request" },
    { clip: "lawyerCases", from: 0.6, to: 10, speed: 1.4, line: "l3", label: "Every case in one place" },
    { clip: "lawyerCases", from: 10, to: 18, speed: 1.55, join: true, line: "l4", label: "Set the first hearing" },
    { clip: "lawyerJourney", from: 33, to: 39.7, speed: 1.6, line: "l5", label: "AI legal research" },
    {
      // slower, with a zoom onto the automated evidence check, then the judgments it retrieved
      clip: "lawyerJourney", from: 58.5, to: 64.3, speed: 1.15, line: "l7",
      label: "Answers that cite their sources",
      camera: [
        { at: 0, x: 0.5, y: 0.5, zoom: 1 },
        { at: 0.25, x: 0.5, y: 0.5, zoom: 1 },
        { at: 1.25, x: 0.62, y: 0.5, zoom: 1.35 },
        { at: 3.2, x: 0.62, y: 0.5, zoom: 1.35 },
        { at: 4.6, x: 0.62, y: 0.66, zoom: 1.35 },
      ],
      callouts: [
        { at: 1.5, until: 3.35, box: [0.385, 0.39, 0.48, 0.19] },
        { at: 4.65, box: [0.385, 0.665, 0.48, 0.12] },
      ],
    },
    { clip: "lawyerJourney", from: 67.3, to: 77.3, speed: 1.7, line: "l8", label: "A library of Pakistani templates" },
    { clip: "lawyerJourney", from: 85.3, to: 96, speed: 1.7, line: "l9", label: "Draft with AI, every blank marked" },
  ],
};

/** Admin: recorded when the demo admin login works (see README). */
export const adminScene: RoleSceneConfig = {
  id: "admin",
  title: "For administrators",
  shots: [{ clip: "adminJourney", from: 0.8, to: 20, speed: 1.6, line: "a1", label: "Verify lawyers, manage users and modules" }],
};

export const roleScenes = [clientScene, lawyerScene, adminScene];
