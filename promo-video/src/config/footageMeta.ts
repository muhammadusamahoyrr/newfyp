/** Sidecar data the recorder writes next to every clip (times = seconds of the clip). */
export type FootageMeta = {
  duration: number;
  /** Real page path in the address bar from time t on. */
  routes: { t: number; path: string }[];
  /** Parts played faster than real time (AI waits). The film shows a badge over them. */
  fast: { from: number; to: number; speed: number }[];
  marks: Record<string, number>;
};
