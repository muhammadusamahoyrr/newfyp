import React from "react";
import { Video } from "@remotion/media";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { brandAssets, clips } from "../config/assets";
import { project } from "../config/project";
import { script } from "../config/subtitles";
import { Subtitles, VoiceOver } from "../components/Narration";
import { brand, ease, fonts, light, sec, springConfig } from "../theme";

/**
 * 4.5 s hook. The name and what it does arrive in the first second, and a real
 * screen from the client recording (the case summary naming PPC 489-F) flies in
 * beside them, so a viewer sees the product before the walkthrough starts.
 */
const INSET_W = 940;
const INSET_H = Math.round((INSET_W * 9) / 16);
/** Seconds into the client recording: the "Laws that may apply" part of the case summary. */
const INSET_FROM = 152.4;

export const LogoIntro: React.FC<{ showSubtitles?: boolean }> = ({ showSubtitles = true }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logo = spring({ frame, fps, config: { damping: 26, stiffness: 90, mass: 1 } });
  const name = spring({ frame: frame - 4, fps, config: springConfig });
  const pitch = spring({ frame: frame - 12, fps, config: springConfig });
  const tag = spring({ frame: frame - 22, fps, config: springConfig });
  const inset = spring({ frame: frame - 8, fps, config: { damping: 200, stiffness: 70, mass: 1.1 } });
  const line = interpolate(frame, [sec(0.6), sec(1.6)], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const drift = interpolate(frame, [0, sec(7.5)], [0, 1]);
  const file = clips.clientJourney.file;

  return (
    <AbsoluteFill style={{ background: light.bg }}>
      {/* left: who and what */}
      <div style={{ position: "absolute", left: 130, top: 300, width: 760 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 26 }}>
          <Img
            src={staticFile(brandAssets.logoMark)}
            style={{
              width: 112,
              height: 112,
              objectFit: "contain",
              opacity: logo,
              transform: `perspective(900px) rotateY(${(1 - logo) * -60}deg) scale(${0.8 + logo * 0.2})`,
            }}
          />
          <div
            style={{
              fontFamily: fonts.serif,
              fontWeight: 600,
              fontSize: 100,
              letterSpacing: -3,
              color: light.ink,
              lineHeight: 1,
              opacity: name,
              transform: `translateX(${(1 - name) * -24}px)`,
            }}
          >
            {project.name}
          </div>
        </div>
        <div style={{ marginTop: 34, height: 3, width: 150 * line, background: brand.emerald }} />
        <div
          style={{
            marginTop: 30,
            fontFamily: fonts.sans,
            fontWeight: 600,
            fontSize: 46,
            lineHeight: 1.2,
            color: light.ink,
            opacity: pitch,
            transform: `translateY(${(1 - pitch) * 16}px)`,
          }}
        >
          {project.shortPitch}
        </div>
        <div
          style={{
            marginTop: 22,
            fontFamily: fonts.mono,
            fontSize: 19,
            letterSpacing: 1.5,
            color: brand.emerald,
            opacity: tag,
          }}
        >
          {project.tagline.toUpperCase()}
        </div>
      </div>

      {/* right: a real screen of the product */}
      <div style={{ position: "absolute", left: 930, top: 250, perspective: 1800 }}>
        <div
          style={{
            width: INSET_W,
            borderRadius: 14,
            overflow: "hidden",
            background: light.surface,
            border: `1px solid ${light.line}`,
            boxShadow: light.shadow,
            opacity: interpolate(inset, [0, 0.4], [0, 1], { extrapolateRight: "clamp" }),
            transform: `translateX(${(1 - inset) * 260}px) translateZ(${(1 - inset) * -400}px) rotateY(${-14 + inset * 6 - drift * 2}deg) rotateX(3deg)`,
          }}
        >
          <div style={{ height: 32, display: "flex", alignItems: "center", gap: 7, padding: "0 14px", background: "#F1F3F1", borderBottom: `1px solid ${light.line}` }}>
            {[0, 1, 2].map((i) => (
              <span key={i} style={{ width: 10, height: 10, borderRadius: 5, background: "rgba(26,46,53,0.18)" }} />
            ))}
            <span style={{ marginLeft: 14, fontFamily: fonts.mono, fontSize: 12, color: light.inkSoft }}>/intake</span>
          </div>
          <div style={{ position: "relative", width: INSET_W, height: INSET_H, overflow: "hidden" }}>
            {file ? (
              <div style={{ position: "absolute", inset: 0, transformOrigin: "36% 74%", transform: `scale(${1.35 + drift * 0.08})` }}>
                <Video src={staticFile(file)} trimBefore={sec(INSET_FROM)} playbackRate={0.5} muted objectFit="cover" style={{ width: INSET_W, height: INSET_H }} />
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <VoiceOver lines={script.intro} />
      <Subtitles lines={script.intro} show={showSubtitles} />
    </AbsoluteFill>
  );
};
