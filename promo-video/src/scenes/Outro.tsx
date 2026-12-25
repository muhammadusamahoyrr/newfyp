import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { brandAssets } from "../config/assets";
import { project } from "../config/project";
import { script } from "../config/subtitles";
import { VoiceOver } from "../components/Narration";
import { brand, ease, fonts, light, sec, springConfig } from "../theme";

/** Logo, project name and credits. Holds still at the end so the film loops cleanly. */
export const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const logo = spring({ frame, fps, config: springConfig });
  const cta = spring({ frame: frame - sec(0.7), fps, config: springConfig });
  const line = interpolate(frame, [sec(1.1), sec(2.0)], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const fadeOut = interpolate(frame, [durationInFrames - 12, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <AbsoluteFill style={{ background: light.bg, alignItems: "center", justifyContent: "center", opacity: fadeOut }}>
      <div style={{ perspective: 1400 }}>
        <Img
          src={staticFile(brandAssets.logoMark)}
          style={{
            width: 170,
            height: 170,
            objectFit: "contain",
            opacity: logo,
            transform: `rotateY(${(1 - logo) * 50}deg) scale(${0.85 + logo * 0.15})`,
          }}
        />
      </div>
      <div style={{ fontFamily: fonts.serif, fontWeight: 600, fontSize: 96, color: light.ink, letterSpacing: -2, marginTop: 18, opacity: logo }}>
        {project.name}
      </div>
      <div style={{ fontFamily: fonts.sans, fontWeight: 500, fontSize: 30, color: light.inkSoft, marginTop: 10, opacity: logo }}>
        {project.tagline}
      </div>
      {/* call to action */}
      <div
        style={{
          marginTop: 34,
          display: "flex",
          alignItems: "center",
          gap: 22,
          opacity: cta,
          transform: `translateY(${(1 - cta) * 14}px)`,
        }}
      >
        <div
          style={{
            padding: "14px 34px",
            borderRadius: 999,
            background: brand.emerald,
            color: "#fff",
            fontFamily: fonts.sans,
            fontWeight: 600,
            fontSize: 30,
          }}
        >
          {project.cta.label} →
        </div>
        {project.cta.url || project.cta.detail ? (
          <div style={{ fontFamily: project.cta.url ? fonts.mono : fonts.sans, fontSize: 26, color: light.ink }}>
            {project.cta.url || project.cta.detail}
          </div>
        ) : null}
      </div>
      <div style={{ height: 2, width: 420 * line, background: brand.emerald, margin: "34px 0 26px" }} />
      {project.credits.map((c, i) => {
        const p = interpolate(frame, [sec(1.5 + i * 0.3), sec(2.0 + i * 0.3)], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        return (
          <div
            key={c}
            style={{
              fontFamily: i === 0 ? fonts.mono : fonts.sans,
              fontSize: i === 0 ? 20 : 28,
              letterSpacing: i === 0 ? 2 : 0,
              fontWeight: i === 0 ? 500 : 500,
              color: i === 0 ? brand.emerald : light.ink,
              marginTop: i === 0 ? 0 : 10,
              opacity: p,
              transform: `translateY(${(1 - p) * 10}px)`,
            }}
          >
            {c}
          </div>
        );
      })}
      {/* voice only: the same words are already on screen */}
      <VoiceOver lines={script.outro} />
    </AbsoluteFill>
  );
};
