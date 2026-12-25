import { interpolate } from "remotion";
import { ease } from "../theme";
import type { CameraKey } from "../config/storyboard";

export type Cam = { x: number; y: number; zoom: number };

/** Camera at time t (seconds into the shot), eased between keyframes. */
export const cameraAt = (keys: CameraKey[] | undefined, t: number): Cam => {
  const k = keys && keys.length ? keys : [{ at: 0, x: 0.5, y: 0.5, zoom: 1 }];
  if (t <= k[0].at) return clampCam(k[0]);
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i];
    const b = k[i + 1];
    if (t <= b.at) {
      // Each move takes at most 1.4 s, then holds, so zooms feel deliberate.
      const moveEnd = Math.min(b.at, a.at + 1.4);
      const p = interpolate(t, [a.at, moveEnd], [0, 1], {
        easing: ease,
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      return clampCam({
        x: a.x + (b.x - a.x) * p,
        y: a.y + (b.y - a.y) * p,
        zoom: a.zoom + (b.zoom - a.zoom) * p,
      });
    }
  }
  return clampCam(k[k.length - 1]);
};

/** Never show outside the recording. */
const clampCam = ({ x, y, zoom }: Cam): Cam => {
  const z = Math.max(1, zoom);
  const half = 0.5 / z;
  return {
    zoom: z,
    x: Math.min(1 - half, Math.max(half, x)),
    y: Math.min(1 - half, Math.max(half, y)),
  };
};

/** CSS transform for a W x H content layer under camera c (origin: centre). */
export const cameraTransform = (c: Cam, W: number, H: number) =>
  `scale(${c.zoom}) translate(${(0.5 - c.x) * W}px, ${(0.5 - c.y) * H}px)`;
