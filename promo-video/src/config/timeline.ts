import { sec } from "../theme";
import { clips } from "./assets";
import { adminScene, clientScene, lawyerScene, type RoleSceneConfig, type Shot } from "./storyboard";
import { lines, type SceneId, type VoLine } from "./subtitles";

/** Frames of overlap between two shots inside a scene (cross-fade). */
export const SHOT_OVERLAP = 10;
/** Frames of overlap between two scenes (transition). */
export const SCENE_TRANSITION = 20;
/** Section-title card length. */
export const TITLE_FRAMES = sec(1.6);

/** Seconds of quiet kept after a shot's voice line before the next shot. */
const LINE_GAP = 0.5;

/**
 * Output length of a segment: recording length divided by its playback speed, but never
 * shorter than its voice line, so the picture slows down rather than the voice being cut.
 */
export const shotFrames = (s: Shot) => {
  const byPicture = sec((s.to - s.from) / (s.speed ?? 1));
  const line = s.line ? lines[s.line] : undefined;
  return Math.max(byPicture, line ? sec(line.dur + LINE_GAP) : 0);
};

/** Playback speed actually used for a segment (after fitting its voice line). */
export const shotSpeed = (s: Shot) => (s.to - s.from) / (shotFrames(s) / 30);

/** Voice lines of a product scene, at their shots' start times (scene seconds). */
export const roleLines = (c: RoleSceneConfig): VoLine[] => {
  const { starts } = shotStarts(c);
  return c.shots.flatMap((s, i) => {
    const l = s.line ? lines[s.line] : undefined;
    return l ? [{ at: (TITLE_FRAMES + starts[i]) / 30 + 0.15, dur: l.dur, text: l.text, vo: l.vo }] : [];
  });
};

/** Start frame (inside the browser window, after the title card) of every segment. */
export const shotStarts = (c: RoleSceneConfig) => {
  const out: number[] = [];
  let t = 0;
  c.shots.forEach((s, i) => {
    if (i > 0 && !s.join) t -= SHOT_OVERLAP; // cross-fade overlaps; joins are hard cuts
    out.push(t);
    t += shotFrames(s);
  });
  return { starts: out, total: t };
};

export const roleSceneFrames = (c: RoleSceneConfig) => TITLE_FRAMES + shotStarts(c).total + sec(0.4);

export const INTRO_FRAMES = sec(7.5);
export const ARCH_FRAMES = sec(26);
export const OUTRO_FRAMES = sec(6.5);

const hasFootage = (c: RoleSceneConfig) => c.shots.every((s) => clips[s.clip].file);

/**
 * Scene order of the full film. Reorder or drop scenes here.
 * A product scene whose recordings are not all in place is left out of the
 * full film (it still previews, with "footage pending" cards, in the Scenes folder).
 */
export const sceneOrder: { id: SceneId; frames: number }[] = [
  { id: "intro" as SceneId, frames: INTRO_FRAMES },
  { id: "client" as SceneId, frames: roleSceneFrames(clientScene), ok: hasFootage(clientScene) },
  { id: "lawyer" as SceneId, frames: roleSceneFrames(lawyerScene), ok: hasFootage(lawyerScene) },
  { id: "admin" as SceneId, frames: roleSceneFrames(adminScene), ok: hasFootage(adminScene) },
  { id: "architecture" as SceneId, frames: ARCH_FRAMES },
  { id: "outro" as SceneId, frames: OUTRO_FRAMES },
]
  .filter((s) => s.ok !== false)
  .map(({ id, frames }) => ({ id, frames }));

/**
 * Section number of a scene in the film as it is actually cut ("01", "02", ...),
 * so leaving a scene out never leaves a gap in the numbering.
 */
export const stepOf = (id: SceneId) => {
  const numbered = sceneOrder.filter((s) => s.id !== "intro" && s.id !== "outro").map((s) => s.id);
  const i = numbered.indexOf(id);
  return String((i < 0 ? numbered.length : i) + 1).padStart(2, "0");
};

/** Absolute start frame of each scene in the full film (after transition overlaps). */
export const sceneStarts = (): Record<SceneId, number> => {
  const out = {} as Record<SceneId, number>;
  let t = 0;
  sceneOrder.forEach((s, i) => {
    out[s.id] = t;
    t += s.frames - (i < sceneOrder.length - 1 ? SCENE_TRANSITION : 0);
  });
  return out;
};

export const totalFrames = () =>
  sceneOrder.reduce((n, s) => n + s.frames, 0) - SCENE_TRANSITION * (sceneOrder.length - 1);
