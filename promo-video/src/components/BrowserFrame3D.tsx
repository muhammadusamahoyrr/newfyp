import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { fonts, light, springConfig } from "../theme";

export const FRAME = {
  width: 1500,
  chrome: 38,
  get contentHeight() {
    return Math.round((this.width * 9) / 16);
  },
};

/**
 * A light browser window on a 3D plane. It flies in from depth on its first
 * frames, then drifts very slightly so the shot never feels static.
 * Children fill the content area (FRAME.width x FRAME.contentHeight).
 */
export const BrowserFrame3D: React.FC<{
  route: string;
  children: React.ReactNode;
  /** Fly in from depth at the start (first shot of a scene). */
  enter?: boolean;
  top?: number;
}> = ({ route, children, enter = true, top = 78 }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const p = enter ? spring({ frame, fps, config: springConfig, durationInFrames: 32 }) : 1;
  const drift = interpolate(frame, [0, durationInFrames], [-2.2, 2.2]);

  const rotY = interpolate(p, [0, 1], [-24, 0]) + drift;
  const rotX = interpolate(p, [0, 1], [16, 2]);
  const z = interpolate(p, [0, 1], [-700, 0]);
  const opacity = interpolate(p, [0, 0.4], [0, 1], { extrapolateRight: "clamp" });

  const W = FRAME.width;
  const H = FRAME.contentHeight + FRAME.chrome;

  return (
    <div style={{ position: "absolute", inset: 0, perspective: 2200, perspectiveOrigin: "50% 40%" }}>
      {/* soft contact shadow on the "floor" */}
      <div
        style={{
          position: "absolute",
          left: (1920 - W * 0.9) / 2,
          top: top + H - 10,
          width: W * 0.9,
          height: 40,
          borderRadius: "50%",
          background: "radial-gradient(closest-side, rgba(15,28,34,0.18), transparent)",
          opacity,
          transform: `translateX(${drift * 6}px)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: (1920 - W) / 2,
          top,
          width: W,
          height: H,
          transformStyle: "preserve-3d",
          transform: `translateZ(${z}px) rotateX(${rotX}deg) rotateY(${rotY}deg)`,
          opacity,
          borderRadius: 14,
          overflow: "hidden",
          background: light.surface,
          boxShadow: light.shadow,
          border: `1px solid ${light.line}`,
        }}
      >
        <div
          style={{
            height: FRAME.chrome,
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "0 16px",
            background: "#F1F3F1",
            borderBottom: `1px solid ${light.line}`,
          }}
        >
          {[0, 1, 2].map((i) => (
            <span key={i} style={{ width: 11, height: 11, borderRadius: 6, background: "rgba(26,46,53,0.18)" }} />
          ))}
          <div
            style={{
              marginLeft: 18,
              height: 24,
              minWidth: 360,
              borderRadius: 12,
              background: light.surface,
              border: `1px solid ${light.line}`,
              display: "flex",
              alignItems: "center",
              padding: "0 12px",
              fontFamily: fonts.mono,
              fontSize: 13,
              color: light.inkSoft,
            }}
          >
            {route}
          </div>
        </div>
        <div style={{ position: "relative", width: W, height: FRAME.contentHeight, overflow: "hidden" }}>
          {children}
        </div>
      </div>
    </div>
  );
};
