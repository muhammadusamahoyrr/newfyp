// v2 full walkthrough (3:48), kept for reference only; not imported. The film uses storyboard.ts.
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
};

export type RoleSceneConfig = {
  id: "client" | "lawyer" | "admin";
  title: string;
  shots: Shot[];
};

/** Client: the cheque-bounce case from the demo script, start to finish, then AI chat. */
export const clientScene: RoleSceneConfig = {
  id: "client",
  title: "For clients",
  shots: [
    { clip: "clientJourney", from: 0.8, to: 22.9, speed: 1.6, label: "A guided legal intake" },
    { clip: "clientJourney", from: 22.9, to: 37.4, speed: 1.5, join: true, label: "The story, and the papers they have" },
    { clip: "clientJourney", from: 37.4, to: 64.5, speed: 1.8, join: true, label: "The AI asks only for missing facts" },
    // 64.5 -> 124: the screen did not change while the recorder waited on a button; cut out.
    { clip: "clientJourney", from: 124, to: 131, speed: 1.5, join: true, label: "The AI builds the case" },
    {
      clip: "clientJourney",
      from: 131,
      to: 160.6,
      speed: 1.6,
      join: true,
      label: "A structured case, with the law that applies",
      // zoom onto "Laws that may apply: PPC 1860 Section 489-F" while the voice names it
      camera: [
        { at: 0, x: 0.5, y: 0.5, zoom: 1 },
        { at: 11.8, x: 0.5, y: 0.5, zoom: 1 },
        { at: 13.2, x: 0.36, y: 0.74, zoom: 1.45 },
        { at: 16.8, x: 0.36, y: 0.74, zoom: 1.45 },
        { at: 18.2, x: 0.5, y: 0.5, zoom: 1 },
      ],
      callouts: [{ at: 13.4, until: 17.2, box: [0.15, 0.805, 0.26, 0.08] }],
    },
    { clip: "clientJourney", from: 160.6, to: 165.4, speed: 1.5, join: true, label: "Confirmed and opened as a case" },
    { clip: "clientJourney", from: 165.4, to: 181.6, speed: 1.5, join: true, label: "AI matches the right lawyer" },
    { clip: "clientJourney", from: 181.6, to: 195.9, speed: 1.5, join: true, label: "Book a consultation" },
    { clip: "clientChat", from: 0.5, to: 16.5, speed: 1.4, label: "Ask anything about Pakistani law" },
    { clip: "clientChat", from: 16.5, to: 32.5, speed: 1.4, join: true, label: "Follow up in Roman Urdu" },
  ],
};

/** Lawyer: one take through the sidebar. */
export const lawyerScene: RoleSceneConfig = {
  id: "lawyer",
  title: "For lawyers",
  shots: [
    { clip: "lawyerJourney", from: 0.8, to: 13.3, speed: 1.5, label: "A live view of the practice" },
    { clip: "lawyerJourney", from: 13.3, to: 33, speed: 1.4, join: true, label: "Accept a consultation request" },
    { clip: "lawyerJourney", from: 33, to: 48, speed: 1.5, join: true, label: "AI legal research" },
    {
      clip: "lawyerJourney",
      from: 48,
      to: 67.3,
      speed: 1.3,
      join: true,
      label: "Every claim checked against its source",
      // zoom onto the automated evidence check, then the judgments it retrieved
      camera: [
        { at: 0, x: 0.5, y: 0.5, zoom: 1 },
        { at: 8.3, x: 0.5, y: 0.5, zoom: 1 },
        { at: 9.7, x: 0.62, y: 0.5, zoom: 1.4 },
        { at: 12.2, x: 0.62, y: 0.5, zoom: 1.4 },
        { at: 13.6, x: 0.62, y: 0.66, zoom: 1.4 },
      ],
      callouts: [
        { at: 9.9, until: 12.4, box: [0.385, 0.39, 0.48, 0.19] },
        { at: 13.8, box: [0.385, 0.665, 0.48, 0.12] },
      ],
    },
    { clip: "lawyerJourney", from: 67.3, to: 77.3, speed: 1.5, join: true, label: "A library of Pakistani templates" },
    { clip: "lawyerJourney", from: 77.3, to: 101.6, speed: 1.4, join: true, label: "Draft with AI, every blank marked" },
  ],
};

/** Admin: recorded when the demo admin login works (see README). */
export const adminScene: RoleSceneConfig = {
  id: "admin",
  title: "For administrators",
  shots: [{ clip: "adminJourney", from: 0.8, to: 20, speed: 1.4, label: "Verify lawyers, manage users and modules" }],
};


