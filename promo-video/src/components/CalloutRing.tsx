import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { brand, ease, sec } from "../theme";
import type { Callout } from "../config/storyboard";

/**
 * Draws a rounded ring around a real UI element. Lives INSIDE the zoomed
 * content layer, so it follows the camera; stroke is divided by zoom to stay 2.5 px.
 */
export const CalloutRing: React.FC<{ callout: Callout; W: number; H: number; zoom: number }> = ({
  callout,
  W,
  H,
  zoom,
}) => {
  const frame = useCurrentFrame();
  const start = sec(callout.at);
  const draw = interpolate(frame, [start, start + 18], [0, 1], {
    easing: ease,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const gone =
    callout.until === undefined
      ? 0
      : interpolate(frame, [sec(callout.until), sec(callout.until) + 10], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });
  if (draw <= 0 || gone >= 1) return null;

  const [bx, by, bw, bh] = callout.box;
  const pad = 8 / zoom;
  const x = bx * W - pad;
  const y = by * H - pad;
  const w = bw * W + pad * 2;
  const h = bh * H + pad * 2;
  const r = 12 / zoom;
  const perim = 2 * (w + h);

  return (
    <svg
      opacity={1 - gone}
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "visible" }}
    >
      {/* the rest of the screen dims slightly so the eye lands on the element */}
      <defs>
        <mask id={`m-${bx}-${by}`}>
          <rect x={0} y={0} width={W} height={H} fill="white" />
          <rect x={x} y={y} width={w} height={h} rx={r} fill="black" />
        </mask>
      </defs>
      <rect
        x={0}
        y={0}
        width={W}
        height={H}
        fill="rgba(15,28,34,0.16)"
        opacity={draw}
        mask={`url(#m-${bx}-${by})`}
      />
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={r}
        fill="rgba(64,240,220,0.07)"
        stroke={brand.emerald}
        strokeWidth={2.5 / zoom}
        strokeDasharray={perim}
        strokeDashoffset={perim * (1 - draw)}
      />
    </svg>
  );
};
