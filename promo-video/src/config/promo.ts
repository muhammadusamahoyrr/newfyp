import { sec } from "../theme";
import { lines } from "./subtitles";
import { OUTRO_FRAMES } from "./timeline";

/**
 * The short animated promo ("Promo" composition): real screenshots of the app
 * (public/screens/, frames taken from the recordings) animated in 3D, one voice line
 * each. Each beat lasts as long as its line needs.
 *
 * focus : where the camera moves in (0..1 of the screenshot) and how far.
 * ring  : box [x, y, w, h] (0..1 of the screenshot) drawn around the feature.
 * pill  : short tag that pops up on the card when the ring appears.
 */
export type Box = [number, number, number, number];

export type ScreenBeat = {
  kind: "screen";
  img: string;
  route: string;
  section: "client" | "lawyer";
  line: string;
  label: string;
  focus?: { x: number; y: number; zoom: number };
  ring?: Box;
  pill?: string;
};

export type PromoBeat = { kind: "hook" } | ScreenBeat | { kind: "engine"; line: string } | { kind: "cta" };

export const promoBeats: PromoBeat[] = [
  { kind: "hook" },
  {
    kind: "screen", section: "client", img: "screens/c-intake.png", route: "/intake", line: "p2",
    label: "A guided legal intake", focus: { x: 0.5, y: 0.4, zoom: 1.3 }, ring: [0.476, 0.326, 0.168, 0.082],
    pill: "Criminal · Cheque bounce",
  },
  {
    kind: "screen", section: "client", img: "screens/c-questions.png", route: "/intake", line: "p3",
    label: "The AI asks only for missing facts", focus: { x: 0.6, y: 0.4, zoom: 1.3 },
  },
  {
    kind: "screen", section: "client", img: "screens/c-case.png", route: "/intake", line: "p4",
    label: "A structured case, with the law that applies", focus: { x: 0.36, y: 0.74, zoom: 1.55 },
    ring: [0.15, 0.805, 0.26, 0.08], pill: "PPC 1860 · Section 489-F",
  },
  {
    kind: "screen", section: "client", img: "screens/c-match.png", route: "/lawyers", line: "p5",
    label: "AI matches the right lawyer", focus: { x: 0.75, y: 0.24, zoom: 1.45 }, ring: [0.61, 0.135, 0.36, 0.17],
    pill: "AI-recommended match",
  },
  {
    kind: "screen", section: "client", img: "screens/c-book.png", route: "/lawyers", line: "p6",
    label: "Book a consultation", focus: { x: 0.5, y: 0.5, zoom: 1.2 },
  },
  {
    kind: "screen", section: "client", img: "screens/c-cases.png", route: "/tracking", line: "p7",
    label: "Every case, stage by stage", focus: { x: 0.47, y: 0.42, zoom: 1.4 }, ring: [0.256, 0.33, 0.43, 0.15],
    pill: "Next hearing · 12 Jan",
  },
  {
    kind: "screen", section: "client", img: "screens/c-draft.png", route: "/documents", line: "p8",
    label: "Draft legal documents with AI", focus: { x: 0.62, y: 0.36, zoom: 1.3 },
  },
  {
    kind: "screen", section: "client", img: "screens/c-chat.png", route: "/chat", line: "p9",
    label: "Legal answers with sources", focus: { x: 0.62, y: 0.26, zoom: 1.45 }, ring: [0.38, 0.135, 0.49, 0.2],
    pill: "Cited in this answer",
  },
  {
    kind: "screen", section: "lawyer", img: "screens/l-dashboard.png", route: "/lawyer", line: "p10",
    label: "A live view of the practice", focus: { x: 0.5, y: 0.4, zoom: 1.2 },
  },
  {
    kind: "screen", section: "lawyer", img: "screens/l-request.png", route: "/lawyer/appointments", line: "p11",
    label: "Accept consultation requests", focus: { x: 0.55, y: 0.7, zoom: 1.35 }, ring: [0.14, 0.675, 0.835, 0.115],
    pill: "No clash with your diary",
  },
  {
    kind: "screen", section: "lawyer", img: "screens/l-hearing.png", route: "/lawyer/cases", line: "p12",
    label: "Set the first hearing", focus: { x: 0.47, y: 0.38, zoom: 1.35 }, ring: [0.14, 0.26, 0.66, 0.175],
    pill: "The client sees it at once",
  },
  {
    kind: "screen", section: "lawyer", img: "screens/l-research.png", route: "/lawyer/ai-assistant", line: "p13",
    label: "AI research, every cited claim checked", focus: { x: 0.62, y: 0.5, zoom: 1.45 }, ring: [0.38, 0.39, 0.49, 0.19],
    pill: "3 claims · 3 supported",
  },
  {
    kind: "screen", section: "lawyer", img: "screens/l-draft.png", route: "/lawyer/documents", line: "p14",
    label: "Draft with AI, every blank marked", focus: { x: 0.45, y: 0.5, zoom: 1.3 }, ring: [0.285, 0.46, 0.36, 0.09],
    pill: "Unknowns left as blanks",
  },
  { kind: "engine", line: "p15" },
  { kind: "cta" },
];

/** Frames two neighbouring beats overlap (the deck slides one card over the next). */
export const PROMO_OVERLAP = 14;

const lineFrames = (id: string, pad: number) => sec(lines[id].dur + pad);

export const beatFrames = (b: PromoBeat) => {
  switch (b.kind) {
    case "hook":
      return sec(0.3) + lineFrames("p0", 0.4) + lineFrames("p1", 0.9);
    case "screen":
      return Math.max(sec(3.4), lineFrames(b.line, 0.75)) + PROMO_OVERLAP;
    case "engine":
      return Math.max(sec(8), lineFrames(b.line, 1.2));
    case "cta":
      return OUTRO_FRAMES;
  }
};

/** Start frame of every beat. */
export const promoStarts = () => {
  const out: number[] = [];
  let t = 0;
  promoBeats.forEach((b, i) => {
    if (i > 0) t -= PROMO_OVERLAP;
    out.push(t);
    t += beatFrames(b);
  });
  return { starts: out, total: t };
};

export const promoTotalFrames = () => promoStarts().total;

/** Hook timing (frames into the hook): when its two lines start. */
export const HOOK = {
  p0: sec(0.3),
  p1: sec(0.3) + lineFrames("p0", 0.4),
};
