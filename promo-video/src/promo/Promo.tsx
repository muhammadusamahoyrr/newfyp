import React from "react";
import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { brandAssets, music } from "../config/assets";
import { project } from "../config/project";
import {
  HOOK,
  PROMO_OVERLAP,
  beatFrames,
  promoBeats,
  promoStarts,
  promoTotalFrames,
  type ScreenBeat,
} from "../config/promo";
import { lines, script, type VoLine } from "../config/subtitles";
import { CalloutRing } from "../components/CalloutRing";
import { cameraTransform } from "../components/camera";
import { Subtitles } from "../components/Narration";
import { Outro } from "../scenes/Outro";
import { brand, ease, fonts, light, sec, springConfig } from "../theme";

const CARD_W = 1360;
const CARD_H = Math.round((CARD_W * 9) / 16);
const CHROME = 36;

const SECTION: Record<string, { step: string; title: string }> = {
  client: { step: "01", title: "For clients" },
  lawyer: { step: "02", title: "For lawyers" },
  engine: { step: "03", title: "Inside the AI engine" },
};

/** Soft off-white stage with a faint dot grid, slowly drifting. */
const Stage: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: light.bg }}>
      <AbsoluteFill
        style={{
          backgroundImage: "radial-gradient(rgba(26,46,53,0.09) 1.2px, transparent 1.2px)",
          backgroundSize: "34px 34px",
          backgroundPosition: `${frame * 0.15}px ${frame * 0.08}px`,
          maskImage: "radial-gradient(ellipse at 50% 45%, black 30%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse at 50% 45%, black 30%, transparent 75%)",
        }}
      />
    </AbsoluteFill>
  );
};

/** Section kicker + headline, top left; the headline slides in with each beat. */
const Headline: React.FC<{ section: string; label: string; exitAt: number }> = ({ section, label, exitAt }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [4, 20], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const q = interpolate(frame, [exitAt, exitAt + 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const s = SECTION[section];
  return (
    <div style={{ position: "absolute", left: (1920 - CARD_W) / 2, top: 26, opacity: 1 - q }}>
      <div style={{ fontFamily: fonts.mono, fontSize: 17, letterSpacing: 3, color: brand.emerald }}>
        {s.step} · {s.title.toUpperCase()}
      </div>
      <div
        style={{
          marginTop: 6,
          fontFamily: fonts.serif,
          fontWeight: 600,
          fontSize: 44,
          color: light.ink,
          opacity: p,
          transform: `translateY(${(1 - p) * 18}px)`,
        }}
      >
        {label}
      </div>
    </div>
  );
};

/**
 * One real screenshot on a floating 3D card: it slides in from the right like a deck,
 * the camera eases in on the feature, a ring and a tag mark it, then the card slides
 * away to the left while the next one arrives.
 */
const ScreenCard: React.FC<{ beat: ScreenBeat; duration: number }> = ({ beat, duration }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 22, stiffness: 70, mass: 1 } });
  const exit = interpolate(frame, [duration - PROMO_OVERLAP - 2, duration], [0, 1], {
    easing: ease,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // camera: hold the whole screen, then ease in on the feature
  const zIn = interpolate(frame, [sec(0.55), sec(1.5)], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const f = beat.focus ?? { x: 0.5, y: 0.5, zoom: 1 };
  const zoom = 1 + (f.zoom - 1) * zIn;
  const half = 0.5 / zoom;
  const cx = Math.min(1 - half, Math.max(half, 0.5 + (f.x - 0.5) * zIn));
  const cy = Math.min(1 - half, Math.max(half, 0.5 + (f.y - 0.5) * zIn));
  const ringAt = 1.6; // seconds
  const pill = spring({ frame: frame - sec(ringAt + 0.25), fps, config: springConfig });

  const float = Math.sin(frame / 38) * 5;
  const rotY = -7 + (1 - enter) * -28 + exit * 22;
  const rotX = 4 + (1 - enter) * 6;
  const x = (1 - enter) * 900 - exit * 1100;
  const z = (1 - enter) * -500 - exit * 500;
  const opacity = Math.min(interpolate(enter, [0, 0.35], [0, 1], { extrapolateRight: "clamp" }), 1 - exit * 0.9);

  return (
    <AbsoluteFill style={{ perspective: 2400, perspectiveOrigin: "50% 42%" }}>
      <div
        style={{
          position: "absolute",
          left: (1920 - CARD_W) / 2,
          top: 136 + float,
          width: CARD_W,
          height: CARD_H + CHROME,
          transformStyle: "preserve-3d",
          transform: `translateX(${x}px) translateZ(${z}px) rotateY(${rotY}deg) rotateX(${rotX}deg)`,
          opacity,
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: 16,
            overflow: "hidden",
            background: light.surface,
            border: `1px solid ${light.line}`,
            boxShadow: "0 60px 110px -40px rgba(15,28,34,0.45), 0 18px 36px -18px rgba(15,28,34,0.25)",
          }}
        >
          <div
            style={{
              height: CHROME,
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
            <span
              style={{
                marginLeft: 16,
                padding: "3px 14px",
                borderRadius: 12,
                background: light.surface,
                border: `1px solid ${light.line}`,
                fontFamily: fonts.mono,
                fontSize: 13,
                color: light.inkSoft,
                minWidth: 320,
              }}
            >
              {beat.route}
            </span>
          </div>
          <div style={{ position: "relative", width: CARD_W, height: CARD_H, overflow: "hidden" }}>
            <div
              style={{
                position: "absolute",
                inset: 0,
                transformOrigin: "50% 50%",
                transform: cameraTransform({ x: cx, y: cy, zoom }, CARD_W, CARD_H),
              }}
            >
              <Img src={staticFile(beat.img)} style={{ width: CARD_W, height: CARD_H }} />
              {beat.ring ? (
                <CalloutRing callout={{ at: ringAt, box: beat.ring }} W={CARD_W} H={CARD_H} zoom={zoom} />
              ) : null}
            </div>
          </div>
        </div>

        {beat.pill ? (
          <div
            style={{
              position: "absolute",
              right: 36,
              top: -30,
              transform: `translateZ(60px) scale(${0.7 + pill * 0.3})`,
              opacity: pill,
              padding: "14px 26px",
              borderRadius: 999,
              background: brand.emerald,
              color: "#fff",
              fontFamily: fonts.sans,
              fontWeight: 600,
              fontSize: 26,
              boxShadow: "0 18px 40px -12px rgba(7,143,128,0.55)",
              display: "flex",
              alignItems: "center",
              gap: 12,
            }}
          >
            <span style={{ fontSize: 22 }}>✓</span>
            {beat.pill}
          </div>
        ) : null}
      </div>
      <Headline section={beat.section} label={beat.label} exitAt={duration - PROMO_OVERLAP - 4} />
    </AbsoluteFill>
  );
};

/** Opening: the problem in kinetic type, then the name, with real screens rising behind it. */
const Hook: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = lines.p0.text.split(" ");
  const outA = interpolate(frame, [HOOK.p1 - 10, HOOK.p1 + 4], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const logo = spring({ frame: frame - HOOK.p1, fps, config: { damping: 24, stiffness: 80, mass: 1 } });
  const tag = spring({ frame: frame - HOOK.p1 - 12, fps, config: springConfig });
  const exit = interpolate(frame, [duration - PROMO_OVERLAP - 4, duration], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const fan = ["screens/c-case.png", "screens/c-match.png", "screens/l-research.png"];

  return (
    <AbsoluteFill style={{ opacity: 1 - exit }}>
      {/* phase A: the problem */}
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: 1 - outA, transform: `translateY(${-outA * 60}px)` }}>
        <div style={{ maxWidth: 1500, textAlign: "center", lineHeight: 1.15 }}>
          {words.map((w, i) => {
            const p = spring({ frame: frame - HOOK.p0 - i * 4, fps, config: { damping: 18, stiffness: 120, mass: 0.8 } });
            const hot = /confusion/.test(w);
            return (
              <span
                key={i}
                style={{
                  display: "inline-block",
                  marginRight: 26,
                  fontFamily: fonts.serif,
                  fontWeight: 600,
                  fontSize: 92,
                  color: hot ? brand.emerald : light.ink,
                  opacity: p,
                  transform: `translateY(${(1 - p) * 40}px) rotateX(${(1 - p) * 50}deg)`,
                }}
              >
                {w}
              </span>
            );
          })}
        </div>
      </AbsoluteFill>

      {/* phase B: the answer */}
      <AbsoluteFill style={{ perspective: 2000, perspectiveOrigin: "50% 30%" }}>
        {fan.map((img, i) => {
          const p = spring({ frame: frame - HOOK.p1 - 6 - i * 5, fps, config: { damping: 22, stiffness: 60, mass: 1.1 } });
          const W = 760;
          const H = Math.round((W * 9) / 16);
          const xs = [-560, 0, 560][i];
          const ry = [18, 0, -18][i];
          const drift = Math.sin((frame + i * 30) / 45) * 6;
          return (
            <div
              key={img}
              style={{
                position: "absolute",
                left: 960 - W / 2 + xs,
                top: 560 + (i === 1 ? -30 : 20) + drift,
                width: W,
                height: H,
                borderRadius: 14,
                overflow: "hidden",
                border: `1px solid ${light.line}`,
                boxShadow: light.shadow,
                opacity: p,
                transform: `translateY(${(1 - p) * 420}px) translateZ(${i === 1 ? 60 : -80}px) rotateY(${ry}deg) rotateX(8deg)`,
              }}
            >
              <Img src={staticFile(img)} style={{ width: W, height: H }} />
            </div>
          );
        })}
        <div style={{ position: "absolute", top: 170, width: "100%", display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 24, opacity: logo, transform: `scale(${0.85 + logo * 0.15})` }}>
            <Img src={staticFile(brandAssets.logoMark)} style={{ width: 110, height: 110, objectFit: "contain" }} />
            <span style={{ fontFamily: fonts.serif, fontWeight: 600, fontSize: 112, letterSpacing: -3, color: light.ink }}>
              {project.name}
            </span>
          </div>
          <div style={{ marginTop: 18, fontFamily: fonts.sans, fontWeight: 600, fontSize: 40, color: light.ink, opacity: tag, transform: `translateY(${(1 - tag) * 14}px)` }}>
            {project.shortPitch}
          </div>
          <div style={{ marginTop: 14, fontFamily: fonts.mono, fontSize: 18, letterSpacing: 1.5, color: brand.emerald, opacity: tag }}>
            {project.tagline.toUpperCase()}
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** The agent graph as one animated chain (nodes from backend/app/ai/graph). */
const ENGINE = [
  ["User question", "English · Urdu · Roman Urdu"],
  ["Gatekeeper", "blocks prompt injection"],
  ["Classifier", "routes to a law collection"],
  ["Fact gap", "asks for missing facts"],
  ["Retrieval", "Pakistani legal corpus"],
  ["Retrieval grader", "scores the evidence"],
  ["Generation", "drafts a cited answer"],
  ["Hallucination check", "claims vs. sources"],
  ["Cited answer", "shown to the user"],
];

const Engine: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = interpolate(frame, [0, 16], [0, 1], { extrapolateRight: "clamp" });
  const exit = interpolate(frame, [duration - 16, duration], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const NW = 178;
  const GAP = 22;
  const total = ENGINE.length * NW + (ENGINE.length - 1) * GAP;
  const left = (1920 - total) / 2;
  const y = 470;
  const per = 7;
  const allIn = 14 + ENGINE.length * per;
  const pulse = ((frame - allIn) % 70) / 70;

  return (
    <AbsoluteFill style={{ opacity: enter * (1 - exit) }}>
      <div style={{ position: "absolute", left: 120, top: 120 }}>
        <div style={{ fontFamily: fonts.mono, fontSize: 18, letterSpacing: 3, color: brand.emerald }}>03 · INSIDE THE AI ENGINE</div>
        <div style={{ marginTop: 8, fontFamily: fonts.serif, fontWeight: 600, fontSize: 64, color: light.ink }}>
          A LangGraph agent graph
        </div>
      </div>
      {/* connector */}
      <div
        style={{
          position: "absolute",
          left: left + NW / 2,
          top: y + 54,
          height: 3,
          width: (total - NW) * interpolate(frame, [14, allIn], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          background: `linear-gradient(90deg, ${brand.emerald}, ${brand.turquoise})`,
          borderRadius: 2,
        }}
      />
      {frame > allIn ? (
        <div
          style={{
            position: "absolute",
            left: left + NW / 2 + (total - NW) * pulse - 9,
            top: y + 46,
            width: 18,
            height: 18,
            borderRadius: 9,
            background: brand.turquoise,
            boxShadow: `0 0 18px ${brand.turquoise}`,
          }}
        />
      ) : null}
      {ENGINE.map(([title, sub], i) => {
        const p = spring({ frame: frame - 14 - i * per, fps, config: { damping: 18, stiffness: 110, mass: 0.8 } });
        const io = i === 0 || i === ENGINE.length - 1;
        return (
          <div
            key={title}
            style={{
              position: "absolute",
              left: left + i * (NW + GAP),
              top: y + (i % 2 ? 26 : 0) * 0,
              width: NW,
              height: 110,
              padding: "16px 14px",
              boxSizing: "border-box",
              borderRadius: 14,
              background: io ? brand.deepTeal : light.surface,
              color: io ? "#fff" : light.ink,
              border: `1px solid ${io ? brand.deepTeal : light.line}`,
              boxShadow: "0 16px 30px -16px rgba(15,28,34,0.35)",
              opacity: p,
              transform: `translateY(${(1 - p) * 40}px) scale(${0.85 + p * 0.15})`,
            }}
          >
            <div style={{ fontFamily: fonts.sans, fontWeight: 600, fontSize: 21, lineHeight: 1.15 }}>{title}</div>
            <div style={{ marginTop: 8, fontFamily: fonts.sans, fontSize: 14, lineHeight: 1.25, opacity: 0.75 }}>{sub}</div>
          </div>
        );
      })}
      <div
        style={{
          position: "absolute",
          left: 0,
          width: "100%",
          top: y + 170,
          textAlign: "center",
          fontFamily: fonts.mono,
          fontSize: 18,
          letterSpacing: 1,
          color: light.inkSoft,
          opacity: interpolate(frame, [allIn, allIn + 15], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
        }}
      >
        weak evidence → search again · unsupported claim → rewrite · case intake runs its own evidence-gated graph
      </div>
    </AbsoluteFill>
  );
};

/** Voice lines of the promo, placed in film seconds. */
const promoLines = (): VoLine[] => {
  const { starts } = promoStarts();
  const out: VoLine[] = [];
  promoBeats.forEach((b, i) => {
    const at = starts[i] / 30;
    const add = (id: string, offset: number) => out.push({ at: at + offset, ...lines[id] });
    if (b.kind === "hook") {
      add("p0", HOOK.p0 / 30);
      add("p1", HOOK.p1 / 30);
    } else if (b.kind === "screen") add(b.line, 0.35);
    else if (b.kind === "engine") add(b.line, 0.6);
    else script.outro.forEach((l) => out.push({ ...l, at: at + l.at }));
  });
  return out;
};

export const Promo: React.FC<{ showSubtitles: boolean }> = ({ showSubtitles }) => {
  const { starts } = promoStarts();
  const voice = promoLines();
  const end = promoTotalFrames();
  // the hook's words are already on screen, and the end card says its line
  const captioned = voice.filter((l) => !["p0", "p1"].some((id) => lines[id].text === l.text) && l.text !== script.outro[0]?.text);

  return (
    <AbsoluteFill>
      <Stage />
      {promoBeats.map((b, i) => {
        const d = beatFrames(b);
        return (
          <Sequence key={i} from={starts[i]} durationInFrames={d}>
            {b.kind === "hook" ? <Hook duration={d} /> : null}
            {b.kind === "screen" ? <ScreenCard beat={b} duration={d} /> : null}
            {b.kind === "engine" ? <Engine duration={d} /> : null}
            {b.kind === "cta" ? <Outro /> : null}
          </Sequence>
        );
      })}

      {voice.map((l, i) =>
        l.vo && l.text !== script.outro[0]?.text ? (
          <Sequence key={`v${i}`} from={sec(l.at)} durationInFrames={sec(l.dur + 1)} layout="none">
            <Audio src={staticFile(l.vo)} />
          </Sequence>
        ) : null,
      )}
      <Subtitles lines={captioned} show={showSubtitles} />

      {music.file ? (
        <Audio
          src={staticFile(music.file)}
          loop
          volume={(f) => {
            const near = voice.some((l) => f >= sec(l.at) - 8 && f <= sec(l.at + l.dur) + 8);
            const v = near ? music.duckedVolume : music.volume;
            return v * Math.max(0, Math.min(1, f / 30, (end - f) / 75));
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};
