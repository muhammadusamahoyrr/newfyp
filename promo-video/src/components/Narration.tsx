import React from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { fonts, sec } from "../theme";
import type { VoLine } from "../config/subtitles";

/** Voice-over audio for one scene's lines (lines with vo: null are silent). */
export const VoiceOver: React.FC<{ lines: VoLine[] }> = ({ lines }) => (
  <>
    {lines.map((l, i) =>
      l.vo ? (
        <Sequence key={i} from={sec(l.at)} durationInFrames={sec(l.dur + 1.5)} layout="none">
          <Audio src={staticFile(l.vo)} />
        </Sequence>
      ) : null,
    )}
  </>
);

/** Subtitle for the line active at this frame of the scene. */
export const Subtitles: React.FC<{ lines: VoLine[]; show: boolean }> = ({ lines, show }) => {
  const frame = useCurrentFrame();
  if (!show) return null;
  const t = frame / 30;
  const line = lines.find((l) => t >= l.at && t < l.at + l.dur);
  if (!line) return null;
  const local = frame - sec(line.at);
  const end = sec(line.dur);
  const o = interpolate(local, [0, 6, end - 6, end], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 24, pointerEvents: "none" }}>
      <div
        style={{
          maxWidth: 1500,
          padding: "10px 24px",
          borderRadius: 10,
          background: "rgba(26,46,53,0.9)",
          color: "#F7F8F6",
          fontFamily: fonts.sans,
          fontWeight: 500,
          fontSize: 27,
          lineHeight: 1.3,
          textAlign: "center",
          opacity: o,
          transform: `translateY(${(1 - o) * 8}px)`,
        }}
      >
        {line.text}
      </div>
    </AbsoluteFill>
  );
};
