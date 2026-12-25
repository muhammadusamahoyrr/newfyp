import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { brand, ease, fonts, light } from "../theme";

/** "01 · For clients" title card with a line wipe. */
export const SectionTitle: React.FC<{ step: string; title: string; kicker?: string }> = ({ step, title, kicker }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const inP = interpolate(frame, [0, 16], [0, 1], { easing: ease, extrapolateRight: "clamp" });
  const line = interpolate(frame, [4, 26], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const out = interpolate(frame, [durationInFrames - 10, durationInFrames], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ background: light.bg, justifyContent: "center", paddingLeft: 240, opacity: out }}>
      <div
        style={{
          fontFamily: fonts.mono,
          fontSize: 22,
          letterSpacing: 4,
          color: brand.emerald,
          opacity: inP,
          transform: `translateY(${(1 - inP) * 16}px)`,
        }}
      >
        {step} {kicker ? `· ${kicker}` : ""}
      </div>
      <div
        style={{
          height: 2,
          width: 560 * line,
          background: brand.emerald,
          margin: "22px 0 26px",
        }}
      />
      <div
        style={{
          fontFamily: fonts.serif,
          fontWeight: 600,
          fontSize: 112,
          lineHeight: 1.02,
          color: light.ink,
          letterSpacing: -2,
          opacity: inP,
          transform: `translateY(${(1 - inP) * 28}px)`,
        }}
      >
        {title}
      </div>
    </AbsoluteFill>
  );
};
