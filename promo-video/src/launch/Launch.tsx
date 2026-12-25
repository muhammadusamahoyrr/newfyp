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
import { CalloutRing } from "../components/CalloutRing";
import { cameraTransform } from "../components/camera";
import { music } from "../config/assets";
import { brand, ease, fonts, light } from "../theme";
import { isPlaceholder, launchContact, launchCopy } from "./launch.config";
import voice from "./voice.generated.json";

/*
 * Attorney.AI launch promo, ~60 s. Every product picture is a real frame of the app
 * (public/screens/, taken from the recordings in public/footage/). Timing follows the
 * voice-over: each scene lasts at least as long as its line needs.
 */

const FPS = 30;
const f = (s: number) => Math.round(s * FPS);
type LineId = keyof typeof voice.lines;
const V = voice.lines;
const gold = "#C9A24B";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// ---------------------------------------------------------------- timeline
type Box = [number, number, number, number];
type Shot = { img: string; route: string; focus: { x: number; y: number; zoom: number }; ring?: Box; pill?: string };
const SHOTS: Record<string, Shot> = {
  intake: { img: "screens/c-intake.png", route: "/intake", focus: { x: 0.5, y: 0.4, zoom: 1.3 }, ring: [0.476, 0.326, 0.168, 0.082], pill: "Criminal · Cheque bounce" },
  questions: { img: "screens/c-questions.png", route: "/intake", focus: { x: 0.6, y: 0.4, zoom: 1.3 } },
  summary: { img: "screens/c-case.png", route: "/intake", focus: { x: 0.36, y: 0.74, zoom: 1.55 }, ring: [0.15, 0.805, 0.26, 0.08], pill: "PPC 1860 · Section 489-F" },
  match: { img: "screens/c-match.png", route: "/lawyers", focus: { x: 0.75, y: 0.24, zoom: 1.45 }, ring: [0.61, 0.135, 0.36, 0.17], pill: "AI-recommended match" },
  book: { img: "screens/c-book.png", route: "/lawyers", focus: { x: 0.5, y: 0.5, zoom: 1.2 } },
  chat: { img: "screens/c-chat.png", route: "/chat", focus: { x: 0.6, y: 0.3, zoom: 1.35 }, ring: [0.38, 0.135, 0.49, 0.2] },
  research: { img: "screens/l-research.png", route: "/lawyer/ai-assistant", focus: { x: 0.62, y: 0.48, zoom: 1.4 }, ring: [0.38, 0.39, 0.49, 0.19], pill: "3 claims · 3 supported" },
  hearing: { img: "screens/l-hearing.png", route: "/lawyer/cases", focus: { x: 0.45, y: 0.35, zoom: 1.3 }, ring: [0.14, 0.26, 0.66, 0.175] },
  draft: { img: "screens/l-draft.png", route: "/lawyer/documents", focus: { x: 0.46, y: 0.5, zoom: 1.3 }, ring: [0.285, 0.46, 0.36, 0.09] },
};

/** A product beat: which feature, which screens, which line. */
type Beat = { feature: number; shots: string[]; line: LineId };
const PRODUCT: Beat[] = [
  { feature: 0, shots: ["intake", "questions"], line: "intake" },
  { feature: 1, shots: ["summary"], line: "summary" },
  { feature: 2, shots: ["match", "book"], line: "lawyer" },
  { feature: 3, shots: ["chat"], line: "chat" },
];
const PROS = ["research", "hearing", "draft"];

const LEAD = 0.35; // voice starts this long after its scene
const need = (line: LineId, min: number, tail = 0.55) => Math.max(min, LEAD + V[line].dur + tail);
const beatSec = PRODUCT.map((b) => need(b.line, b.shots.length > 1 ? 5.4 : 4.7));

const SCENES = [
  { id: "splash", sec: need("splash", 5.6, 0.15), line: "splash" as LineId, lead: 0.2 },
  { id: "problem", sec: need("problem", 7.2), line: "problem" as LineId, lead: 0.7 },
  { id: "solution", sec: need("solution", 7.3, 0.3), line: "solution" as LineId, lead: LEAD },
  { id: "product", sec: beatSec.reduce((a, b) => a + b, 0), line: null, lead: 0 },
  { id: "pros", sec: need("pros", 9.8), line: "pros" as LineId, lead: 0.6 },
  { id: "cta", sec: 10.2, line: "cta" as LineId, lead: 0.7 },
] as const;

type SceneId = (typeof SCENES)[number]["id"];
const start: Record<string, number> = {};
const len: Record<string, number> = {};
{
  let t = 0;
  for (const s of SCENES) {
    start[s.id] = f(t);
    len[s.id] = f(s.sec);
    t += s.sec;
  }
}
export const launchTotalFrames = () => SCENES.reduce((a, s) => a + f(s.sec), 0);

/** Every voice line with its absolute start (frames). */
type Cue = { id: LineId; at: number; dur: number; text: string; vo: string };
const CUES: Cue[] = (() => {
  const out: Cue[] = [];
  for (const s of SCENES) {
    if (s.line) out.push({ id: s.line, at: start[s.id] + f(s.lead), dur: f(V[s.line].dur), text: V[s.line].text, vo: V[s.line].vo });
  }
  let t = start.product;
  PRODUCT.forEach((b, i) => {
    out.push({ id: b.line, at: t + f(LEAD), dur: f(V[b.line].dur), text: V[b.line].text, vo: V[b.line].vo });
    t += f(beatSec[i]);
  });
  return out.sort((a, b) => a.at - b.at);
})();

// ---------------------------------------------------------------- shared pieces
const Backdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  return (
    <AbsoluteFill style={{ background: light.bg, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute", width: 1100, height: 1100, borderRadius: "50%",
          left: 1100 + Math.sin(t / 5) * 90, top: -420 + Math.cos(t / 6) * 60,
          background: "radial-gradient(circle, rgba(64,240,220,0.22), rgba(64,240,220,0) 65%)",
        }}
      />
      <div
        style={{
          position: "absolute", width: 900, height: 900, borderRadius: "50%",
          left: -380 + Math.cos(t / 7) * 70, top: 520 + Math.sin(t / 5) * 50,
          background: "radial-gradient(circle, rgba(201,162,75,0.14), rgba(201,162,75,0) 65%)",
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: "radial-gradient(rgba(26,46,53,0.08) 1.2px, transparent 1.2px)",
          backgroundSize: "34px 34px",
          backgroundPosition: `${frame * 0.12}px ${frame * 0.06}px`,
          maskImage: "radial-gradient(ellipse at 50% 45%, black 25%, transparent 78%)",
          WebkitMaskImage: "radial-gradient(ellipse at 50% 45%, black 25%, transparent 78%)",
        }}
      />
    </AbsoluteFill>
  );
};

/** Fade/scale wrapper so scenes hand over smoothly. */
const SceneShell: React.FC<{ dur: number; children: React.ReactNode; noExit?: boolean }> = ({ dur, children, noExit }) => {
  const frame = useCurrentFrame();
  const inP = interpolate(frame, [0, 12], [0, 1], { ...clamp, easing: ease });
  const outP = noExit ? 0 : interpolate(frame, [dur - 10, dur], [0, 1], clamp);
  return (
    <AbsoluteFill
      style={{
        opacity: inP * (1 - outP),
        transform: `scale(${1.03 - 0.03 * inP - 0.02 * outP})`,
        filter: `blur(${(1 - inP) * 8 + outP * 6}px)`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

const Kicker: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = brand.emerald }) => (
  <div style={{ fontFamily: fonts.mono, fontSize: 18, letterSpacing: 4, color, textTransform: "uppercase" }}>{children}</div>
);

/** A real screenshot on a floating 3D browser card, with camera move, ring and tag. */
const ScreenCard: React.FC<{
  shot: Shot; W: number; left: number; top: number; dur: number; ringAt?: number; tilt?: number;
}> = ({ shot, W, left, top, dur, ringAt = 1.2, tilt = -6 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const H = Math.round((W * 9) / 16);
  const CH = 34;
  const enter = spring({ frame, fps, config: { damping: 22, stiffness: 80, mass: 1 } });
  const exit = interpolate(frame, [dur - 12, dur], [0, 1], { ...clamp, easing: ease });
  const zIn = interpolate(frame, [f(0.4), f(1.2)], [0, 1], { ...clamp, easing: ease });
  const zoom = 1 + (shot.focus.zoom - 1) * zIn;
  const half = 0.5 / zoom;
  const cx = Math.min(1 - half, Math.max(half, 0.5 + (shot.focus.x - 0.5) * zIn));
  const cy = Math.min(1 - half, Math.max(half, 0.5 + (shot.focus.y - 0.5) * zIn));
  const pill = spring({ frame: frame - f(ringAt + 0.25), fps, config: { damping: 14, stiffness: 140, mass: 0.7 } });
  const float = Math.sin(frame / 36) * 4;
  const rotY = tilt + (1 - enter) * -24 + exit * 6;
  const x = (1 - enter) * 700 - exit * 160;
  const z = (1 - enter) * -400 - exit * 520;
  const opacity = Math.min(interpolate(enter, [0, 0.3], [0, 1], clamp), 1 - exit);
  return (
    <AbsoluteFill style={{ perspective: 2400, perspectiveOrigin: "50% 45%" }}>
      <div
        style={{
          position: "absolute", left, top: top + float, width: W, height: H + CH, transformStyle: "preserve-3d",
          transform: `translateX(${x}px) translateZ(${z}px) rotateY(${rotY}deg) rotateX(3deg)`, opacity,
        }}
      >
        <div
          style={{
            position: "absolute", inset: 0, borderRadius: 16, overflow: "hidden", background: "#fff",
            border: `1px solid ${light.line}`,
            boxShadow: "0 60px 110px -40px rgba(15,28,34,0.45), 0 18px 36px -18px rgba(15,28,34,0.25)",
          }}
        >
          <div style={{ height: CH, display: "flex", alignItems: "center", gap: 8, padding: "0 16px", background: "#F1F3F1", borderBottom: `1px solid ${light.line}` }}>
            {[0, 1, 2].map((i) => (
              <span key={i} style={{ width: 11, height: 11, borderRadius: 6, background: "rgba(26,46,53,0.18)" }} />
            ))}
            <span style={{ marginLeft: 14, padding: "2px 14px", borderRadius: 12, background: "#fff", border: `1px solid ${light.line}`, fontFamily: fonts.mono, fontSize: 13, color: light.inkSoft, minWidth: 300 }}>
              {shot.route}
            </span>
          </div>
          <div style={{ position: "relative", width: W, height: H, overflow: "hidden" }}>
            <div style={{ position: "absolute", inset: 0, transform: cameraTransform({ x: cx, y: cy, zoom }, W, H) }}>
              <Img src={staticFile(shot.img)} style={{ width: W, height: H }} />
              {shot.ring ? <CalloutRing callout={{ at: ringAt, box: shot.ring }} W={W} H={H} zoom={zoom} /> : null}
            </div>
          </div>
        </div>
        {shot.pill ? (
          <div
            style={{
              position: "absolute", right: 30, top: -28, transform: `translateZ(60px) scale(${0.7 + pill * 0.3})`, opacity: pill,
              padding: "12px 24px", borderRadius: 999, background: brand.emerald, color: "#fff", fontFamily: fonts.sans,
              fontWeight: 600, fontSize: 25, boxShadow: "0 18px 40px -12px rgba(7,143,128,0.55)", display: "flex", gap: 10, alignItems: "center",
            }}
          >
            <span style={{ fontSize: 20 }}>✓</span>
            {shot.pill}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- logo (always on screen)
const LOGO_SMALL = 50;
const CORNER = { x: 56, y: 40 };
const SPLASH_LOGO = { size: 200, cx: 960, cy: 330 };

/** The logo: large in the splash, then it flies to the top-left corner and stays there. */
const PersistentLogo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const appear = spring({ frame: frame - 6, fps, config: { damping: 13, stiffness: 110, mass: 0.9 } });
  // splash: centred, then moves left with the title group at 2.1 s
  const shift = interpolate(frame, [f(2.1), f(2.9)], [0, 1], { ...clamp, easing: ease });
  const bigCx = SPLASH_LOGO.cx - 400 * shift;
  const bigCy = SPLASH_LOGO.cy + 20 * shift;
  const bigSize = SPLASH_LOGO.size * (1 - 0.18 * shift);
  // flight to the corner at the end of the splash
  const fly = interpolate(frame, [len.splash - f(0.6), len.splash + f(0.1)], [0, 1], { ...clamp, easing: ease });
  const size = bigSize + (LOGO_SMALL - bigSize) * fly;
  const cx = bigCx + (CORNER.x + LOGO_SMALL / 2 - bigCx) * fly;
  const cy = bigCy + (CORNER.y + LOGO_SMALL / 2 - bigCy) * fly;
  const tile = 1 - interpolate(fly, [0.55, 1], [0, 1], clamp);
  const word = interpolate(frame, [len.splash - f(0.1), len.splash + f(0.5)], [0, 1], { ...clamp, easing: ease });
  const onDark = interpolate(frame, [start.cta, start.cta + 12], [0, 1], clamp);
  const spin = (1 - appear) * -40;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute", left: cx - size / 2, top: cy - size / 2, width: size, height: size,
          transform: `scale(${0.4 + 0.6 * appear}) rotate(${spin}deg)`, opacity: Math.min(1, appear * 1.4),
        }}
      >
        <Img
          src={staticFile("brand/logo-tile.png")}
          style={{ position: "absolute", inset: 0, width: size, height: size, borderRadius: size * 0.22, opacity: tile, boxShadow: `0 ${size * 0.18}px ${size * 0.4}px -${size * 0.12}px rgba(15,28,34,${0.55 * tile})` }}
        />
        <Img src={staticFile("brand/logo-mark.png")} style={{ position: "absolute", inset: 0, width: size, height: size, opacity: 1 - tile }} />
      </div>
      <div
        style={{
          position: "absolute", left: CORNER.x + LOGO_SMALL + 12, top: CORNER.y + 8, opacity: word,
          transform: `translateX(${(1 - word) * -14}px)`, fontFamily: fonts.serif, fontWeight: 600, fontSize: 30,
          color: onDark > 0.5 ? "#fff" : light.ink, letterSpacing: -0.3,
        }}
      >
        Attorney<span style={{ color: onDark > 0.5 ? brand.turquoise : brand.emerald }}>.AI</span>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 1. splash
const Motif: React.FC<{ d: string; from: [number, number]; delay: number; size?: number }> = ({ d, from, delay, size = 120 }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [delay, delay + 16], [0, 1], { ...clamp, easing: ease });
  const gone = interpolate(frame, [delay + 14, delay + 24], [0, 1], clamp);
  const x = SPLASH_LOGO.cx + from[0] * (1 - p) - size / 2;
  const y = SPLASH_LOGO.cy + from[1] * (1 - p) - size / 2;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ position: "absolute", left: x, top: y, opacity: (1 - gone) * Math.min(1, p * 2), transform: `scale(${1 - 0.6 * p})` }}>
      <path d={d} fill="none" stroke={brand.emerald} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - Math.min(1, p * 1.6)} />
    </svg>
  );
};
const SCALES = "M50 14 V86 M30 86 H70 M18 30 H82 M18 30 L8 56 H28 Z M82 30 L72 56 H92 Z M50 14 m-4 0 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0";
const DOC = "M26 10 H62 L76 24 V90 H26 Z M62 10 V24 H76 M36 40 H66 M36 52 H66 M36 64 H58 M36 76 H50";
const SECTION_MARK = "M62 22 C56 12 36 12 36 26 C36 40 64 38 64 54 C64 66 44 68 38 58 M38 78 C44 88 64 88 64 74 C64 60 36 62 36 46 C36 34 56 32 62 42";
const GAVEL = "M30 30 L56 56 M22 38 L38 22 L52 36 L36 52 Z M48 64 L84 90 M58 54 L86 82";

const Splash: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const shift = interpolate(frame, [f(2.1), f(2.9)], [0, 1], { ...clamp, easing: ease });
  const name = launchCopy.name.split("");
  const tag = spring({ frame: frame - f(1.15), fps, config: { damping: 200, stiffness: 120 } });
  const underline = interpolate(frame, [f(1.35), f(1.95)], [0, 1], { ...clamp, easing: ease });
  const out = interpolate(frame, [dur - f(0.42), dur], [0, 1], { ...clamp, easing: ease });
  const ring = interpolate(frame, [f(0.35), f(1.1)], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill>
      {/* legal motifs converge into the logo */}
      <Motif d={SCALES} from={[-620, -180]} delay={0} />
      <Motif d={DOC} from={[600, -200]} delay={2} />
      <Motif d={SECTION_MARK} from={[-560, 260]} delay={4} />
      <Motif d={GAVEL} from={[620, 240]} delay={3} />
      {/* shock ring when the logo lands */}
      <div
        style={{
          position: "absolute", left: SPLASH_LOGO.cx - 160, top: SPLASH_LOGO.cy - 160, width: 320, height: 320, borderRadius: "50%",
          border: `3px solid ${brand.turquoise}`, transform: `scale(${0.5 + ring * 1.6})`, opacity: (1 - ring) * 0.8,
        }}
      />
      {/* title group: centred, then slides left so a real screen can rise beside it */}
      <div
        style={{
          position: "absolute", left: 560 - 400 * shift, top: 470 + 30 * shift, width: 800, textAlign: "center",
          opacity: 1 - out, transform: `translateY(${-out * 30}px)`,
        }}
      >
        <div style={{ fontFamily: fonts.serif, fontWeight: 600, fontSize: 118 - 14 * shift, color: light.ink, letterSpacing: -2, lineHeight: 1.05 }}>
          {name.map((ch, i) => {
            const p = spring({ frame: frame - f(0.55) - i * 1.6, fps, config: { damping: 15, stiffness: 150, mass: 0.7 } });
            const ai = i >= name.length - 3;
            return (
              <span key={i} style={{ display: "inline-block", opacity: p, color: ai ? brand.emerald : light.ink, transform: `translateY(${(1 - p) * 50}px) scale(${0.8 + 0.2 * p})` }}>
                {ch}
              </span>
            );
          })}
        </div>
        <div style={{ marginTop: 14, display: "inline-block", position: "relative", opacity: tag, transform: `translateY(${(1 - tag) * 16}px)` }}>
          <span style={{ fontFamily: fonts.sans, fontWeight: 500, fontSize: 46, color: light.ink }}>{launchCopy.tagline}</span>
          <div style={{ position: "absolute", left: 0, bottom: -10, height: 5, borderRadius: 3, width: `${underline * 100}%`, background: `linear-gradient(90deg, ${brand.emerald}, ${gold})` }} />
        </div>
      </div>
      {/* a real screen rises at 2.1 s, so the product is on screen within 3 s */}
      <Sequence from={f(2.1)} layout="none">
        <AbsoluteFill style={{ opacity: 1 - out }}>
          <ScreenCard shot={{ ...SHOTS.summary, ring: undefined, pill: undefined, focus: { x: 0.5, y: 0.5, zoom: 1 } }} W={900} left={930} top={250} dur={dur} tilt={-14} />
        </AbsoluteFill>
      </Sequence>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 2. problem
const Paper: React.FC<{ label: string; x: number; y: number; r: number; delay: number; tint: string }> = ({ label, x, y, r, delay, tint }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - delay, fps, config: { damping: 16, stiffness: 70, mass: 1 } });
  const bob = Math.sin((frame + delay * 7) / 22) * 8;
  const spin = Math.sin((frame + delay * 3) / 40) * 4;
  return (
    <div
      style={{
        position: "absolute", left: x, top: y + bob, width: 150, height: 190, borderRadius: 10, background: "#fff",
        border: `1px solid ${light.line}`, boxShadow: "0 22px 40px -18px rgba(15,28,34,0.35)", padding: 14,
        transform: `translate(${(1 - p) * -260}px, ${(1 - p) * 120}px) rotate(${r + spin + (1 - p) * -40}deg) scale(${0.6 + 0.4 * p})`,
        opacity: p,
      }}
    >
      <div style={{ fontFamily: fonts.mono, fontSize: 15, fontWeight: 500, color: "#fff", background: tint, borderRadius: 5, padding: "3px 8px", display: "inline-block" }}>{label}</div>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} style={{ marginTop: 12, height: 7, borderRadius: 4, width: `${[92, 80, 88, 60, 84, 50][i]}%`, background: "rgba(26,46,53,0.13)" }} />
      ))}
    </div>
  );
};

/** A respectful flat illustration: a person at a desk, reading a notice and thinking. */
const Person: React.FC = () => {
  const frame = useCurrentFrame();
  const tilt = Math.sin(frame / 30) * 2.5;
  const q = (i: number) => {
    const t = ((frame + i * 26) % 80) / 80;
    return { y: -t * 70, o: Math.sin(t * Math.PI) };
  };
  return (
    <svg width={640} height={600} viewBox="0 0 640 600" style={{ position: "absolute", left: 150, top: 300 }}>
      <rect x={210} y={250} width={220} height={250} rx={40} fill="#DDE5E2" />
      <path d="M220 470 C220 360 250 300 320 300 C390 300 420 360 420 470 Z" fill={brand.emerald} />
      <path d="M300 300 L320 350 L340 300" fill="none" stroke="#066E63" strokeWidth={6} strokeLinecap="round" />
      <g transform={`rotate(${tilt} 320 220)`}>
        <path d="M250 230 C250 150 390 150 390 230 C390 300 360 320 320 320 C280 320 250 300 250 230 Z" fill={brand.deepTeal} />
        <ellipse cx={320} cy={225} rx={52} ry={60} fill="#C98E6B" />
        <path d="M262 214 C270 150 372 150 378 214 C360 184 290 180 262 214 Z" fill={brand.deepTeal} />
        <ellipse cx={300} cy={236} rx={5} ry={6} fill="#2B1F1A" />
        <ellipse cx={340} cy={236} rx={5} ry={6} fill="#2B1F1A" />
        <path d="M292 218 Q300 212 308 217 M332 217 Q340 212 348 218" stroke="#2B1F1A" strokeWidth={3} fill="none" strokeLinecap="round" />
        <path d="M308 266 Q320 260 332 266" stroke="#7A4A35" strokeWidth={3.5} fill="none" strokeLinecap="round" />
      </g>
      <rect x={60} y={470} width={520} height={26} rx={8} fill={brand.deepTeal} />
      <rect x={100} y={496} width={18} height={100} fill="#24404A" />
      <rect x={522} y={496} width={18} height={100} fill="#24404A" />
      <g transform="rotate(-6 320 420)">
        <rect x={250} y={360} width={150} height={110} rx={6} fill="#fff" stroke="rgba(26,46,53,0.25)" />
        <rect x={262} y={372} width={60} height={10} rx={3} fill={gold} />
        {[0, 1, 2, 3].map((i) => (
          <rect key={i} x={262} y={394 + i * 16} width={[120, 100, 112, 70][i]} height={6} rx={3} fill="rgba(26,46,53,0.18)" />
        ))}
      </g>
      <circle cx={256} cy={438} r={16} fill="#C98E6B" />
      <circle cx={394} cy={428} r={16} fill="#C98E6B" />
      {[0, 1, 2].map((i) => {
        const m = q(i);
        return (
          <text key={i} x={420 + i * 40} y={170 + m.y} fontFamily="Literata, Georgia, serif" fontWeight={600} fontSize={44 - i * 6} fill={i === 1 ? gold : brand.emerald} opacity={m.o}>
            ?
          </text>
        );
      })}
    </svg>
  );
};

const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const a = spring({ frame: frame - f(0.5), fps, config: { damping: 18, stiffness: 110 } });
  const b = spring({ frame: frame - f(2.9), fps, config: { damping: 18, stiffness: 110 } });
  return (
    <AbsoluteFill>
      <Person />
      <Paper label="NOTICE" x={120} y={170} r={-10} delay={6} tint={brand.deepTeal} />
      <Paper label="FIR" x={640} y={150} r={8} delay={12} tint="#B5523B" />
      <Paper label="AGREEMENT" x={40} y={470} r={-4} delay={18} tint={brand.emerald} />
      <Paper label="CHEQUE" x={760} y={420} r={10} delay={24} tint={gold} />
      <div style={{ position: "absolute", left: 1040, top: 300, width: 820 }}>
        <Kicker>Masla</Kicker>
        <div style={{ marginTop: 22, fontFamily: fonts.serif, fontWeight: 600, fontSize: 80, lineHeight: 1.1, color: light.ink, opacity: a, transform: `translateX(${(1 - a) * 60}px)` }}>
          {launchCopy.problem[0]}
        </div>
        <div style={{ marginTop: 26, fontFamily: fonts.serif, fontWeight: 600, fontSize: 80, lineHeight: 1.1, color: brand.emerald, opacity: b, transform: `translateX(${(1 - b) * 60}px)` }}>
          {launchCopy.problem[1]}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 3. solution
const ICONS = [
  "M18 24 H82 V66 H46 L30 80 V66 H18 Z M32 40 H68 M32 52 H58",
  "M14 22 H46 C50 22 50 26 50 26 C50 26 50 22 54 22 H86 V80 H54 C50 80 50 84 50 84 C50 84 50 80 46 80 H14 Z M50 26 V84 M24 36 H40 M24 48 H40 M60 36 H76 M60 48 H76",
  "M50 18 m-12 0 a12 12 0 1 0 24 0 a12 12 0 1 0 -24 0 M26 66 C26 46 74 46 74 66 V74 H26 Z M60 58 L70 52 L84 64 L74 72",
];

const Solution: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const voiceLen = f(V.solution.dur);
  const at = [0.02, 0.36, 0.66].map((p) => f(LEAD) + Math.round(voiceLen * p));
  const head = spring({ frame: frame - 4, fps, config: { damping: 200, stiffness: 120 } });
  const W = 470;
  const gap = 90;
  const left0 = (1920 - (3 * W + 2 * gap)) / 2;
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", top: 190, width: "100%", textAlign: "center", opacity: head, transform: `translateY(${(1 - head) * 20}px)` }}>
        <Kicker>Hal · 3 aasaan qadam</Kicker>
        <div style={{ marginTop: 14, fontFamily: fonts.serif, fontWeight: 600, fontSize: 62, color: light.ink }}>
          Attorney<span style={{ color: brand.emerald }}>.AI</span> ke saath
        </div>
      </div>
      {[0, 1].map((i) => {
        const p = interpolate(frame, [at[i + 1] - 10, at[i + 1] + 6], [0, 1], { ...clamp, easing: ease });
        const x0 = left0 + (i + 1) * W + i * gap + 6;
        return (
          <div key={i} style={{ position: "absolute", left: x0, top: 600, width: gap - 12, height: 4, borderRadius: 2, background: "rgba(26,46,53,0.12)" }}>
            <div style={{ width: `${p * 100}%`, height: 4, borderRadius: 2, background: `linear-gradient(90deg, ${brand.emerald}, ${gold})` }} />
            <div style={{ position: "absolute", right: -6, top: -8, fontSize: 18, color: brand.emerald, opacity: p }}>▶</div>
          </div>
        );
      })}
      {launchCopy.steps.map((s, i) => {
        const p = spring({ frame: frame - at[i], fps, config: { damping: 14, stiffness: 120, mass: 0.8 } });
        const active = frame >= at[i] && (i === 2 || frame < at[i + 1] + 12);
        const draw = interpolate(frame, [at[i], at[i] + 20], [0, 1], { ...clamp, easing: ease });
        return (
          <div
            key={i}
            style={{
              position: "absolute", left: left0 + i * (W + gap), top: 430, width: W, height: 340, borderRadius: 26, background: "#fff",
              border: `2px solid ${active ? brand.emerald : light.line}`, boxShadow: active ? "0 40px 80px -30px rgba(7,143,128,0.45)" : light.shadow,
              padding: 36, opacity: p, transform: `translateY(${(1 - p) * 70}px) scale(${0.9 + 0.1 * p + (active ? 0.02 : 0)})`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <svg width={96} height={96} viewBox="0 0 100 100">
                <rect x={0} y={0} width={100} height={100} rx={24} fill="rgba(64,240,220,0.18)" />
                <path d={ICONS[i]} fill="none" stroke={brand.emerald} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />
              </svg>
              <div style={{ fontFamily: fonts.mono, fontSize: 44, fontWeight: 500, color: i === 2 ? gold : "rgba(26,46,53,0.25)" }}>0{i + 1}</div>
            </div>
            <div style={{ marginTop: 34, fontFamily: fonts.sans, fontWeight: 600, fontSize: 40, lineHeight: 1.2, color: light.ink }}>{s}</div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 4. product
const FeatureList: React.FC<{ active: number; progress: number }> = ({ active, progress }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ position: "absolute", left: 70, top: 220, width: 540 }}>
      <Kicker>Asal product · real screens</Kicker>
      {launchCopy.features.map((ft, i) => {
        const p = spring({ frame: frame - 4 - i * 4, fps, config: { damping: 200, stiffness: 120 } });
        const on = i === active;
        const done = i < active;
        return (
          <div
            key={i}
            style={{
              marginTop: i === 0 ? 26 : 14, padding: "20px 22px", borderRadius: 18, position: "relative", overflow: "hidden",
              background: on ? "#fff" : "transparent", border: `1.5px solid ${on ? "rgba(7,143,128,0.45)" : "transparent"}`,
              boxShadow: on ? "0 24px 50px -24px rgba(7,143,128,0.45)" : "none", opacity: p * (on ? 1 : 0.62), transform: `translateX(${(1 - p) * -40}px)`,
              display: "flex", gap: 18, alignItems: "flex-start",
            }}
          >
            <div
              style={{
                flex: "0 0 auto", width: 44, height: 44, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center",
                background: on ? brand.emerald : done ? "rgba(7,143,128,0.16)" : "rgba(26,46,53,0.08)", color: on ? "#fff" : brand.emerald,
                fontFamily: fonts.mono, fontSize: 19, fontWeight: 500,
              }}
            >
              {done ? "✓" : i + 1}
            </div>
            <div>
              <div style={{ fontFamily: fonts.sans, fontWeight: 600, fontSize: 31, color: light.ink }}>{ft.title}</div>
              <div style={{ marginTop: 4, fontFamily: fonts.sans, fontSize: 22, color: light.inkSoft }}>{ft.sub}</div>
            </div>
            {on ? <div style={{ position: "absolute", left: 0, bottom: 0, height: 4, width: `${progress * 100}%`, background: `linear-gradient(90deg, ${brand.emerald}, ${gold})` }} /> : null}
          </div>
        );
      })}
    </div>
  );
};

const Product: React.FC = () => {
  const frame = useCurrentFrame();
  const starts: number[] = [];
  let t = 0;
  for (const s of beatSec) {
    starts.push(t);
    t += f(s);
  }
  let active = 0;
  starts.forEach((s, i) => {
    if (frame >= s) active = i;
  });
  const progress = interpolate(frame, [starts[active], starts[active] + f(beatSec[active])], [0, 1], clamp);
  return (
    <AbsoluteFill>
      <FeatureList active={active} progress={progress} />
      {PRODUCT.map((b, i) => {
        const total = f(beatSec[i]);
        const each = Math.floor(total / b.shots.length);
        return b.shots.map((id, j) => {
          const d = each + (j === b.shots.length - 1 ? 0 : 6);
          return (
            <Sequence key={`${i}-${j}`} from={starts[i] + j * each} durationInFrames={d}>
              <ScreenCard shot={SHOTS[id]} W={1190} left={660} top={150} dur={d} ringAt={j === 0 ? 1.15 : 0.9} tilt={-5} />
            </Sequence>
          );
        });
      })}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 5. legal professionals
const Pros: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const head = spring({ frame: frame - 2, fps, config: { damping: 200, stiffness: 120 } });
  const each = Math.floor(dur / PROS.length);
  const idx = Math.min(PROS.length - 1, Math.floor(frame / each));
  const ctl = spring({ frame: frame - f(1.4), fps, config: { damping: 14, stiffness: 120 } });
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 0, width: "100%", top: 96, textAlign: "center", opacity: head, transform: `translateY(${(1 - head) * 20}px)` }}>
        <div style={{ fontFamily: fonts.serif, fontWeight: 600, fontSize: 54, color: light.ink }}>
          For clients <span style={{ color: gold }}>and</span> legal professionals
        </div>
      </div>
      <div style={{ position: "absolute", left: 70, top: 300, width: 340 }}>
        {launchCopy.pros.map((p, i) => {
          const on = i === idx;
          return (
            <div
              key={i}
              style={{
                marginTop: 16, padding: "16px 20px", borderRadius: 14, fontFamily: fonts.sans, fontWeight: 600, fontSize: 25,
                background: on ? brand.emerald : "#fff", color: on ? "#fff" : light.ink, border: `1px solid ${on ? brand.emerald : light.line}`,
                boxShadow: on ? "0 18px 40px -16px rgba(7,143,128,0.6)" : "none", transform: `scale(${on ? 1.04 : 1})`,
              }}
            >
              {p}
            </div>
          );
        })}
        <div
          style={{
            marginTop: 34, padding: "16px 18px", borderRadius: 14, background: "rgba(201,162,75,0.14)", border: `1.5px solid ${gold}`,
            fontFamily: fonts.sans, fontWeight: 600, fontSize: 22, color: light.ink, opacity: ctl, transform: `translateY(${(1 - ctl) * 20}px)`,
          }}
        >
          <span style={{ color: gold }}>✎ </span>
          {launchCopy.prosControl}
        </div>
      </div>
      {PROS.map((id, i) => {
        const last = i === PROS.length - 1;
        const d = last ? dur - i * each : each + 6;
        return (
          <Sequence key={id} from={i * each} durationInFrames={d}>
            <ScreenCard shot={SHOTS[id]} W={1180} left={520} top={218} dur={last ? d + 20 : d} ringAt={0.95} tilt={-4} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 6. call to action
const ContactSlot: React.FC<{ label: string; value: string; delay: number }> = ({ label, value, delay }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - delay, fps, config: { damping: 200, stiffness: 120 } });
  const empty = isPlaceholder(value);
  if (empty && !launchContact.showPlaceholderSlots) return null;
  return (
    <div
      style={{
        padding: "14px 22px", borderRadius: 14, minWidth: 300, opacity: p, transform: `translateY(${(1 - p) * 16}px)`,
        border: empty ? "2px dashed rgba(64,240,220,0.55)" : "1px solid rgba(255,255,255,0.18)", background: empty ? "transparent" : "rgba(255,255,255,0.07)",
      }}
    >
      <div style={{ fontFamily: fonts.mono, fontSize: 15, letterSpacing: 2, color: brand.turquoise }}>{label}</div>
      <div style={{ marginTop: 4, fontFamily: fonts.sans, fontWeight: 600, fontSize: 27, color: empty ? "rgba(255,255,255,0.55)" : "#fff" }}>{value}</div>
    </div>
  );
};

const Cta: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const bg = interpolate(frame, [0, 14], [0, 1], { ...clamp, easing: ease });
  const logo = spring({ frame: frame - 4, fps, config: { damping: 14, stiffness: 100 } });
  const nameP = spring({ frame: frame - 10, fps, config: { damping: 200, stiffness: 120 } });
  const btn = spring({ frame: frame - f(0.9), fps, config: { damping: 12, stiffness: 140, mass: 0.8 } });
  const btn2 = spring({ frame: frame - f(1.15), fps, config: { damping: 200, stiffness: 120 } });
  const voiceEnd = f(0.7 + V.cta.dur);
  const fine = interpolate(frame, [voiceEnd, voiceEnd + 14], [0, 1], { ...clamp, easing: ease });
  const shine = interpolate(frame % f(2.4), [0, f(0.9)], [-30, 130], clamp);
  const qrEmpty = isPlaceholder(launchContact.qrCode);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ opacity: bg, background: `radial-gradient(ellipse at 50% 30%, #23434D 0%, ${brand.deepTeal} 45%, ${brand.navy} 100%)` }} />
      <AbsoluteFill style={{ opacity: bg * 0.5, backgroundImage: "radial-gradient(rgba(64,240,220,0.12) 1.2px, transparent 1.2px)", backgroundSize: "34px 34px" }} />
      <div style={{ position: "absolute", top: 120, width: "100%", display: "flex", flexDirection: "column", alignItems: "center" }}>
        <Img src={staticFile("brand/logo-tile.png")} style={{ width: 150, height: 150, borderRadius: 34, transform: `scale(${0.5 + 0.5 * logo})`, opacity: logo, boxShadow: "0 30px 70px -20px rgba(64,240,220,0.35)" }} />
        <div style={{ marginTop: 22, fontFamily: fonts.serif, fontWeight: 600, fontSize: 92, color: "#fff", letterSpacing: -1.5, opacity: nameP, transform: `translateY(${(1 - nameP) * 20}px)` }}>
          Attorney<span style={{ color: brand.turquoise }}>.AI</span>
        </div>
        <div style={{ marginTop: 4, fontFamily: fonts.sans, fontWeight: 500, fontSize: 34, color: "rgba(255,255,255,0.78)", opacity: nameP }}>{launchCopy.tagline}</div>
        <div style={{ marginTop: 40, display: "flex", gap: 22, alignItems: "center" }}>
          <div
            style={{
              position: "relative", overflow: "hidden", padding: "22px 42px", borderRadius: 999, background: brand.turquoise, color: brand.deepTeal,
              fontFamily: fonts.sans, fontWeight: 600, fontSize: 36, transform: `scale(${0.6 + 0.4 * btn})`, opacity: btn,
              boxShadow: "0 26px 60px -18px rgba(64,240,220,0.6)",
            }}
          >
            {launchCopy.primaryCta} →
            <div style={{ position: "absolute", top: 0, bottom: 0, left: `${shine}%`, width: 60, background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.65), transparent)", transform: "skewX(-20deg)" }} />
          </div>
          <div
            style={{
              padding: "20px 34px", borderRadius: 999, background: "rgba(201,162,75,0.2)", border: `2px solid ${gold}`, color: "#fff",
              fontFamily: fonts.sans, fontWeight: 600, fontSize: 30, opacity: btn2, transform: `translateX(${(1 - btn2) * 30}px)`,
            }}
          >
            {launchCopy.secondaryCta}
          </div>
        </div>
        <div style={{ marginTop: 40, display: "flex", gap: 18, alignItems: "stretch" }}>
          <ContactSlot label="WEBSITE" value={launchContact.website} delay={f(1.4)} />
          <ContactSlot label="EMAIL" value={launchContact.email} delay={f(1.55)} />
          <ContactSlot label="WHATSAPP" value={launchContact.whatsapp} delay={f(1.7)} />
          {qrEmpty ? (
            launchContact.showPlaceholderSlots ? (
              <div style={{ width: 110, borderRadius: 14, border: "2px dashed rgba(64,240,220,0.55)", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", fontFamily: fonts.mono, fontSize: 13, color: "rgba(255,255,255,0.55)", opacity: btn2 }}>
                QR CODE
                <br />
                ASSET
              </div>
            ) : null
          ) : (
            <Img src={staticFile(launchContact.qrCode)} style={{ width: 110, height: 110, borderRadius: 12, background: "#fff", padding: 6, opacity: btn2 }} />
          )}
        </div>
      </div>
      {/* small print appears once the voice has finished, so it never sits under a caption */}
      <div style={{ position: "absolute", bottom: 46, width: "100%", textAlign: "center", opacity: fine }}>
        <div style={{ fontFamily: fonts.sans, fontSize: 24, color: "rgba(255,255,255,0.86)" }}>{launchCopy.disclaimer}</div>
        <div style={{ marginTop: 10, fontFamily: fonts.sans, fontSize: 18, color: "rgba(255,255,255,0.5)" }}>{launchCopy.credit}</div>
      </div>
      <AbsoluteFill style={{ background: "#000", opacity: interpolate(frame, [dur - 10, dur], [0, 1], clamp) }} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- captions
/** Burned-in captions: one voice line at a time, at most two lines, words light up as spoken. */
const Captions: React.FC = () => {
  const frame = useCurrentFrame();
  const cue = CUES.find((c) => frame >= c.at - 3 && frame < c.at + c.dur + 6);
  if (!cue) return null;
  const local = frame - cue.at;
  const inP = interpolate(local, [-3, 4], [0, 1], clamp);
  const outP = interpolate(local, [cue.dur, cue.dur + 6], [0, 1], clamp);
  const words = cue.text.split(" ");
  const total = cue.text.length;
  // edge-tts adds ~0.1 s of lead silence and a short tail; light words across the spoken part
  const spoken = interpolate(local, [f(0.12), cue.dur - f(0.25)], [0, total], clamp);
  let acc = 0;
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 38, pointerEvents: "none" }}>
      <div
        style={{
          maxWidth: 1560, padding: "14px 30px", borderRadius: 16, background: "rgba(15,28,34,0.9)", border: "1px solid rgba(255,255,255,0.16)", textAlign: "center",
          fontFamily: fonts.sans, fontWeight: 600, fontSize: 34, lineHeight: 1.35, color: "rgba(255,255,255,0.55)",
          opacity: inP * (1 - outP), transform: `translateY(${(1 - inP) * 10}px)`, boxShadow: "0 18px 40px -16px rgba(0,0,0,0.45)",
        }}
      >
        {words.map((w, i) => {
          const lit = acc <= spoken;
          acc += w.length + 1;
          return (
            <span key={i} style={{ color: lit ? "#fff" : undefined }}>
              {w}
              {i < words.length - 1 ? " " : ""}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- audio
const musicVolume = (frame: number, total: number) => {
  const speaking = CUES.some((c) => frame >= c.at - 6 && frame < c.at + c.dur + 6);
  const near = CUES.reduce((m, c) => {
    const d = frame < c.at ? c.at - frame : frame > c.at + c.dur ? frame - (c.at + c.dur) : 0;
    return Math.min(m, d);
  }, 1e9);
  const duck = speaking ? 1 : interpolate(near, [6, 18], [1, 0], clamp);
  const base = 0.5 - (0.5 - 0.17) * duck;
  const fadeIn = interpolate(frame, [0, 24], [0, 1], clamp);
  const fadeOut = interpolate(frame, [total - f(2.6), total - 4], [1, 0], clamp);
  return base * fadeIn * fadeOut;
};

// ---------------------------------------------------------------- composition
export const Launch: React.FC = () => {
  const total = launchTotalFrames();
  const S = (id: SceneId) => ({ from: start[id], durationInFrames: len[id] });
  return (
    <AbsoluteFill style={{ background: light.bg }}>
      <Backdrop />
      <Sequence {...S("splash")}>
        <SceneShell dur={len.splash} noExit>
          <Splash dur={len.splash} />
        </SceneShell>
      </Sequence>
      <Sequence {...S("problem")}>
        <SceneShell dur={len.problem}>
          <Problem />
        </SceneShell>
      </Sequence>
      <Sequence {...S("solution")}>
        <SceneShell dur={len.solution}>
          <Solution />
        </SceneShell>
      </Sequence>
      <Sequence {...S("product")}>
        <SceneShell dur={len.product}>
          <Product />
        </SceneShell>
      </Sequence>
      <Sequence {...S("pros")}>
        <SceneShell dur={len.pros}>
          <Pros dur={len.pros} />
        </SceneShell>
      </Sequence>
      <Sequence {...S("cta")}>
        <Cta dur={len.cta} />
      </Sequence>
      <PersistentLogo />
      <Captions />
      {CUES.map((c, i) => (
        <Sequence key={i} from={c.at} durationInFrames={c.dur + 6} layout="none">
          <Audio src={staticFile(c.vo)} />
        </Sequence>
      ))}
      {music.file ? <Audio src={staticFile(music.file)} volume={(fr) => musicVolume(fr, total)} /> : null}
    </AbsoluteFill>
  );
};
