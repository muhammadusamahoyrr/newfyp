import React, { useEffect, useState } from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Easing, continueRender, delayRender, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { fonts } from "../theme";
import { LogoVector } from "./LogoVector";
import { ShaderLayer } from "./Orb";

// 12 s look test for the idea film: question -> light -> glass orb -> logo and name. No product screens.
export const SAMPLE_SECONDS = 12;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const out = Easing.bezier(0.16, 1, 0.3, 1);
const inOut = Easing.bezier(0.7, 0, 0.2, 1);
const ramp = (t: number, a: number, b: number, e = out) => interpolate(t, [a, b], [0, 1], { ...clamp, easing: e });
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

const INK = "#F3FFFD";
const CYAN = "#40F0DC";
const CX = 960;
const CY = 540;
const NAME = "Attorney.AI";
const NAME_PX = 172;
const MARK = 248;
const GAP = 50;
const NAME_FONT = `600 ${NAME_PX}px 'Hanken Grotesk', system-ui, sans-serif`;

/** x offset of every letter, measured once the brand font is in. */
const useLetters = () => {
  const [m, setM] = useState<{ xs: number[]; total: number } | null>(null);
  const [handle] = useState(() => delayRender("Measuring the name"));
  useEffect(() => {
    document.fonts
      .load(NAME_FONT)
      .then(() => document.fonts.ready)
      .then(() => {
        const c = document.createElement("canvas").getContext("2d")!;
        c.font = NAME_FONT;
        const ls = -0.02 * NAME_PX;
        setM({
          xs: [...NAME].map((_, i) => c.measureText(NAME.slice(0, i)).width + ls * i),
          total: c.measureText(NAME).width + ls * NAME.length,
        });
        continueRender(handle);
      });
  }, [handle]);
  return m;
};

const Word: React.FC<{ t: number; at: number; outAt: number; children: string; color?: string; glow?: boolean }> = ({ t, at, outAt, children, color = INK, glow }) => {
  const p = ramp(t, at, at + 0.7);
  const q = ramp(t, outAt, outAt + 0.4, Easing.in(Easing.cubic));
  return (
    <span
      style={{
        display: "inline-block",
        color,
        opacity: Math.min(1, p * 1.6) * (1 - q),
        filter: `blur(${(1 - p) * 22 + q * 16}px)`,
        transform: `translateY(${(1 - p) * 46}px) scale(${1 + (1 - p) * 0.12 + q * 0.1})`,
        textShadow: glow ? "0 0 46px rgba(64,240,220,.55)" : undefined,
      }}
    >
      {children}
    </span>
  );
};

const GHOSTS = [
  { s: "Which law applies?", x: 250, y: 215, px: 46, b: 5, at: 0.15, v: 26 },
  { s: "Who do I trust?", x: 1330, y: 270, px: 60, b: 8, at: 0.4, v: -34 },
  { s: "How long will it take?", x: 170, y: 800, px: 64, b: 9, at: 0.65, v: 38 },
  { s: "What will it cost?", x: 1280, y: 830, px: 44, b: 4, at: 0.9, v: -22 },
];

export const IdeaSample: React.FC<{ voice: string }> = ({ voice }) => {
  const t = useCurrentFrame() / useVideoConfig().fps;
  const letters = useLetters();

  const total = (letters?.total ?? 760) + MARK + GAP;
  const markX = CX - total / 2 + MARK / 2;
  const nameX = CX - total / 2 + MARK + GAP;
  const lockY = 500;

  // Beat 1: the question, closed by light from both sides
  const flare = ramp(t, 1.75, 2.95, Easing.in(Easing.quad));
  const white = t < 2.95 ? 0 : 1 - ramp(t, 2.95, 3.5);

  // Beat 2: inside the orb, pull out, swallow "Meet", land on the mark
  const pull = ramp(t, 2.95, 4.75, Easing.bezier(0.5, 0, 0.1, 1));
  const toWord = ramp(t, 5.05, 5.7, inOut);
  const toMark = ramp(t, 5.7, 6.45, inOut);
  const ox = mix(mix(mix(1150, 330, pull), CX, toWord), markX, toMark);
  const oy = mix(mix(mix(250, 190, pull), CY, toWord), lockY, toMark);
  const or = mix(mix(Math.exp(mix(Math.log(2300), Math.log(330), pull)), 250, toWord), 156, toMark);
  const orbAlpha = 1 - ramp(t, 7.75, 8.6, Easing.inOut(Easing.quad));
  const meetIn = ramp(t, 4.0, 4.75);
  const meetOut = ramp(t, 5.25, 5.6, Easing.in(Easing.quad));

  // Beat 3: the name leaves the orb, the mark is drawn by light
  const draw = ramp(t, 6.6, 8.1, Easing.inOut(Easing.cubic));
  const ring = ramp(t, 8.0, 8.9);
  const sweep = ramp(t, 8.35, 9.35, Easing.inOut(Easing.cubic));
  const push = { transform: `scale(${interpolate(t, [6.4, 12], [1, 1.045], clamp)})`, transformOrigin: `${CX}px ${lockY}px` };
  const end = ramp(t, 11.4, 11.95, Easing.in(Easing.quad));

  return (
    <AbsoluteFill style={{ background: "#03090B", fontFamily: fonts.sans, overflow: "hidden" }}>
      <ShaderLayer t={t} mode={0} flare={t < 2.95 ? flare : 0} glow={t < 2.95 ? 0.75 : 1.15} />

      {t < 2.95 && (
        <AbsoluteFill>
          {GHOSTS.map((g) => {
            const p = ramp(t, g.at, g.at + 0.9);
            return (
              <div
                key={g.s}
                style={{
                  position: "absolute",
                  left: g.x + g.v * t,
                  top: g.y,
                  fontSize: g.px,
                  fontWeight: 500,
                  whiteSpace: "nowrap",
                  color: "#9FD8D0",
                  filter: `blur(${g.b * (1.6 - p * 0.9)}px)`,
                  opacity: p * 0.42 * (1 - ramp(t, 1.9, 2.4)),
                }}
              >
                {g.s}
              </div>
            );
          })}
          <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", fontSize: 132, fontWeight: 600, letterSpacing: "-0.025em", transform: `scale(${1 + t * 0.018})` }}>
            <div style={{ display: "flex", gap: 34 }}>
              <Word t={t} at={0.25} outAt={2.2}>Where</Word>
              <Word t={t} at={0.4} outAt={2.2}>do</Word>
              <Word t={t} at={0.52} outAt={2.2}>I</Word>
              <Word t={t} at={0.64} outAt={2.2}>even</Word>
              <Word t={t} at={0.95} outAt={2.28} color={CYAN} glow>begin?</Word>
            </div>
          </AbsoluteFill>
        </AbsoluteFill>
      )}

      {t >= 3.9 && t < 5.7 && (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", fontSize: 190, fontWeight: 600, letterSpacing: "-0.03em" }}>
          <div
            style={{
              color: INK,
              padding: "0 30px",
              opacity: 1 - meetOut,
              transform: `translateX(${(1 - meetIn) * -70}px) scale(${1 - meetOut * 0.35})`,
              filter: `blur(${(1 - meetIn) * 14 + meetOut * 10}px)`,
              WebkitMaskImage: `linear-gradient(100deg, #000 ${meetIn * 130 - 30}%, transparent ${meetIn * 130}%)`,
            }}
          >
            Meet
          </div>
        </AbsoluteFill>
      )}

      <AbsoluteFill style={push}>
        {letters && t > 5.7 && (
          <div style={{ position: "absolute", left: nameX, top: lockY - NAME_PX * 0.62, fontSize: NAME_PX, fontWeight: 600, lineHeight: 1.2 }}>
            {[...NAME].map((ch, i) => {
              const at = 6.0 + (NAME.length - 1 - i) * 0.022;
              const p = ramp(t, at, at + 0.95, Easing.bezier(0.2, 1.12, 0.3, 1));
              const q = Math.min(1, p);
              const ai = i >= 8;
              return (
                <span
                  key={i}
                  style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    color: ai ? CYAN : INK,
                    opacity: p > 0.02 ? 1 : 0,
                    textShadow: ai ? "0 0 44px rgba(64,240,220,.5)" : undefined,
                    filter: q < 0.97 ? `blur(${(1 - q) * 9}px)` : undefined,
                    transform: `translate(${mix(ox - nameX - 30, letters.xs[i], p)}px, ${Math.sin(q * Math.PI) * 34 * (i % 2 ? 1 : -0.6)}px) rotate(${(1 - q) * 26}deg) scale(${0.45 + 0.55 * q})`,
                  }}
                >
                  {ch}
                </span>
              );
            })}
            {/* light passing over the finished name */}
            {sweep > 0 && sweep < 1 && (
              <span
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  whiteSpace: "nowrap",
                  letterSpacing: "-0.02em",
                  color: "transparent",
                  WebkitBackgroundClip: "text",
                  backgroundImage: `linear-gradient(105deg, transparent ${sweep * 130 - 28}%, #fff ${sweep * 130 - 15}%, transparent ${sweep * 130 - 2}%)`,
                  filter: "drop-shadow(0 0 18px rgba(190,255,246,.9))",
                }}
              >
                {NAME}
              </span>
            )}
          </div>
        )}
      </AbsoluteFill>

      {t >= 2.95 && t < 8.6 && (
        <ShaderLayer t={t} mode={1} x={ox} y={oy} r={or} energy={1 - draw * 0.72} alpha={orbAlpha} glow={1.1} spin={-0.5 + (t - 3) * 0.55} />
      )}

      <AbsoluteFill style={push}>
        {ring > 0 && ring < 1 && (
          <div
            style={{
              position: "absolute",
              left: markX - 156 - ring * 190,
              top: lockY - 156 - ring * 190,
              width: 312 + ring * 380,
              height: 312 + ring * 380,
              borderRadius: "50%",
              border: `${3 * (1 - ring)}px solid ${CYAN}`,
              opacity: (1 - ring) * 0.8,
            }}
          />
        )}
        {draw > 0 && (
          <LogoVector
            size={MARK * (0.86 + 0.14 * ramp(t, 7.9, 8.7))}
            draw={draw}
            style={{
              position: "absolute",
              left: markX,
              top: lockY,
              transform: "translate(-50%,-50%)",
              filter: `drop-shadow(0 0 ${10 + 26 * Math.sin(ring * Math.PI)}px rgba(64,240,220,.75))`,
            }}
          />
        )}
        <div style={{ position: "absolute", left: 0, right: 0, top: lockY + 172, display: "flex", justifyContent: "center", gap: 16, fontSize: 60, fontWeight: 500 }}>
          {["Justice,", "within", "reach."].map((w, i) => (
            <Word key={w} t={t} at={8.85 + i * 0.16} outAt={99} color={i === 0 ? INK : "#B9DDD8"}>
              {w}
            </Word>
          ))}
        </div>
      </AbsoluteFill>

      {white > 0 && <AbsoluteFill style={{ background: "#fff", opacity: white }} />}
      {end > 0 && <AbsoluteFill style={{ background: "#03090B", opacity: end }} />}

      <Audio src={staticFile("idea/bed.wav")} />
      <Audio src={staticFile(`idea/vo-${voice}.wav`)} />
    </AbsoluteFill>
  );
};
