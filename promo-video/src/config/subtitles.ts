/**
 * Voice-over and captions.
 *
 * Every spoken line is in src/config/narration.json. `node scripts/make-voice.mjs`
 * reads them with a natural neural voice into public/audio/vo/<line>.mp3 and measures
 * them into narration.generated.json. Product scenes place a line per shot
 * (storyboard.ts, shot.line) and each shot stays on screen at least as long as its line;
 * intro, architecture and outro place theirs by time (narration.json "scenes").
 *
 * at / dur : seconds from the start of that scene.
 * text     : caption.
 * vo       : audio file in public/, or null (caption only).
 *
 * Captions can be switched off at render time (prop showSubtitles=false).
 */
import generated from "./narration.generated.json";

export type VoLine = { at: number; dur: number; text: string; vo: string | null };
export type LineInfo = { text: string; vo: string | null; dur: number };

export type SceneId = "intro" | "client" | "lawyer" | "admin" | "architecture" | "outro";

export const subtitleLanguage = "en";

/** Every narration line by id (text, audio file, measured seconds). */
export const lines = generated.lines as Record<string, LineInfo>;

const empty: Record<SceneId, VoLine[]> = { intro: [], client: [], lawyer: [], admin: [], architecture: [], outro: [] };

/** Lines placed by time in the scenes without footage. */
export const script: Record<SceneId, VoLine[]> = {
  ...empty,
  ...(generated.scenes as Partial<Record<SceneId, VoLine[]>>),
};
