import React from "react";
import { Audio, Video } from "@remotion/media";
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
import { isPlaceholder, launchContact } from "../launch/launch.config";
import { brand, ease, fonts, light } from "../theme";

/*
 * "Cinematic" promo, 60 s. Live-action shots are free Pexels stock clips
 * (public/stock/, see public/stock/CREDITS.md); every product screen is a real frame of the
 * Attorney.AI app (public/screens/). The stock actors are not customers and nothing presents
 * them as a testimonial. Contact URL comes from src/launch/launch.config.ts (placeholder until set).
 */

const FPS = 30;
const f = (s: number) => Math.round(s * FPS);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const gold = "#C9A24B";
const XF = 12; // cross-fade frames between scenes

const SC = {
  keys: { from: 0, len: f(6.5) },
  face: { from: f(6.5), len: f(6) },
  laptop: { from: f(12.5), len: f(12.5) },
  split: { from: f(25), len: f(12) },
  pros: { from: f(37), len: f(10) },
  dolly: { from: f(47), len: f(6) },
  cta: { from: f(53), len: f(7) },
};
export const CINEMATIC_FRAMES = f(60);
const VO = { file: "audio/vo-cine/tagline.mp3", at: SC.dolly.from + f(0.45), dur: f(4.0) };

// ---------------------------------------------------------------- helpers
/** Scene wrapper: fades in over the previous scene, so cuts are soft dissolves. */
const Scene: React.FC<{ s: { from: number; len: number }; children: React.ReactNode; first?: boolean }> = ({ s, children, first }) => {
  const from = first ? s.from : s.from - XF;
  return (
    <Sequence from={from} durationInFrames={s.len + (first ? 0 : XF) + XF}>
      <Fade first={first}>{children}</Fade>
    </Sequence>
  );
};
const Fade: React.FC<{ children: React.ReactNode; first?: boolean }> = ({ children, first }) => {
  const frame = useCurrentFrame();
  const o = first ? 1 : interpolate(frame, [0, XF], [0, 1], { ...clamp, easing: ease });
  return <AbsoluteFill style={{ opacity: o }}>{children}</AbsoluteFill>;
};

/** Cool blue grade with a warm accent and a soft vignette, laid over live-action footage. */
const Grade: React.FC<{ warm?: [number, number] }> = ({ warm = [0.85, 0.2] }) => (
  <>
    <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(18,62,84,0.55), rgba(7,90,100,0.35))", mixBlendMode: "soft-light" }} />
    <AbsoluteFill style={{ background: "rgba(16,44,58,0.16)" }} />
    <AbsoluteFill style={{ background: `radial-gradient(circle at ${warm[0] * 100}% ${warm[1] * 100}%, rgba(255,190,110,0.22), rgba(255,190,110,0) 45%)`, mixBlendMode: "screen" }} />
    <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 55%, rgba(5,15,20,0.5) 100%)" }} />
  </>
);

/** Stock clip that fills its box, with a slow camera move (scale and drift). */
const Stock: React.FC<{
  file: string; trim?: number; rate?: number; dur: number;
  from: { s: number; x: number; y: number }; to: { s: number; x: number; y: number }; blur?: number;
}> = ({ file, trim = 0, rate = 1, dur, from, to, blur = 0 }) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, dur], [0, 1], { ...clamp, easing: (t) => t });
  const s = from.s + (to.s - from.s) * p;
  const x = from.x + (to.x - from.x) * p;
  const y = from.y + (to.y - from.y) * p;
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `scale(${s}) translate(${x}px, ${y}px)`, filter: blur ? `blur(${blur}px)` : undefined }}>
        <Video src={staticFile(file)} trimBefore={f(trim)} playbackRate={rate} muted objectFit="cover" style={{ width: "100%", height: "100%" }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Floating glass label used across scenes. */
const Glass: React.FC<{ children: React.ReactNode; style?: React.CSSProperties; dark?: boolean }> = ({ children, style, dark }) => (
  <div
    style={{
      padding: "14px 22px", borderRadius: 16, background: dark ? "rgba(12,30,38,0.62)" : "rgba(255,255,255,0.86)",
      border: `1px solid ${dark ? "rgba(64,240,220,0.35)" : "rgba(26,46,53,0.12)"}`, backdropFilter: "blur(14px)",
      boxShadow: "0 24px 60px -24px rgba(0,0,0,0.45)", fontFamily: fonts.sans, color: dark ? "#fff" : light.ink, ...style,
    }}
  >
    {children}
  </div>
);

const Pop: React.FC<{ at: number; children: React.ReactNode; dy?: number }> = ({ at, children, dy = 24 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - at, fps, config: { damping: 16, stiffness: 120, mass: 0.8 } });
  return <div style={{ opacity: p, transform: `translateY(${(1 - p) * dy}px) scale(${0.94 + 0.06 * p})` }}>{children}</div>;
};

/** A crop of a real screenshot: box = [x, y, w, h] as fractions of the 16:9 image. */
const Crop: React.FC<{ img: string; box: [number, number, number, number]; w: number }> = ({ img, box, w }) => {
  const [bx, by, bw, bh] = box;
  const imgW = w / bw;
  const imgH = (imgW * 9) / 16;
  const h = bh * imgH;
  return (
    <div style={{ width: w, height: h, overflow: "hidden", position: "relative", borderRadius: 14 }}>
      <Img src={staticFile(img)} style={{ position: "absolute", width: imgW, height: imgH, left: -bx * imgW, top: -by * imgH }} />
    </div>
  );
};

// ---------------------------------------------------------------- logo on every frame
const Logo: React.FC = () => {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, 14], [0, 1], { ...clamp, easing: ease });
  return (
    <div
      style={{
        position: "absolute", left: 48, top: 36, display: "flex", alignItems: "center", gap: 12, padding: "8px 18px 8px 10px",
        borderRadius: 999, background: "rgba(255,255,255,0.9)", border: "1px solid rgba(26,46,53,0.1)",
        boxShadow: "0 12px 30px -14px rgba(0,0,0,0.45)", opacity: p, transform: `translateY(${(1 - p) * -12}px)`,
      }}
    >
      <Img src={staticFile("brand/logo-tile.png")} style={{ width: 44, height: 44, borderRadius: 11 }} />
      <span style={{ fontFamily: fonts.serif, fontWeight: 600, fontSize: 28, color: light.ink }}>
        Attorney<span style={{ color: brand.emerald }}>.AI</span>
      </span>
    </div>
  );
};

// ---------------------------------------------------------------- 1. keyboard close-up
const Keys: React.FC = () => {
  const frame = useCurrentFrame();
  const words = ["Every", "legal", "journey", "starts", "with", "a", "question."];
  return (
    <AbsoluteFill>
      <Stock file="stock/px-3114534.mp4" trim={0.5} rate={0.85} dur={SC.keys.len} from={{ s: 1.22, x: 40, y: 20 }} to={{ s: 1.06, x: -10, y: -10 }} />
      <Grade warm={[0.15, 0.85]} />
      {/* soft light streaks drifting across, like a rack of screen glow */}
      {[0, 1, 2].map((i) => {
        const x = interpolate(frame, [0, SC.keys.len], [-600 + i * 500, 900 + i * 500]);
        return <div key={i} style={{ position: "absolute", top: 160 + i * 260, left: x, width: 520, height: 3, borderRadius: 2, background: "linear-gradient(90deg, transparent, rgba(64,240,220,0.75), transparent)", filter: "blur(1px)", opacity: 0.6 }} />;
      })}
      <div style={{ position: "absolute", left: 120, bottom: 150, maxWidth: 1200 }}>
        <div style={{ fontFamily: fonts.serif, fontWeight: 600, fontSize: 84, lineHeight: 1.1, color: "#fff", textShadow: "0 6px 30px rgba(0,0,0,0.45)" }}>
          {words.map((w, i) => {
            const p = interpolate(frame, [f(0.7) + i * 5, f(0.7) + i * 5 + 12], [0, 1], { ...clamp, easing: ease });
            return (
              <span key={i} style={{ display: "inline-block", marginRight: 22, opacity: p, transform: `translateY(${(1 - p) * 26}px)`, filter: `blur(${(1 - p) * 6}px)`, color: w === "question." ? brand.turquoise : "#fff" }}>
                {w}
              </span>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 2. laptop with the real app + AI pipeline
const SCREEN_W = 1180;
const SCREEN_H = Math.round((SCREEN_W * 9) / 16);
const NODES = ["Safety check", "Classify legal area", "Find missing facts", "Search Pakistani law", "Grade the sources", "Write the answer", "Check every claim"];
const NODE_T0 = 3.6;
const NODE_STEP = 0.62;
const CASE_AT = NODE_T0 + NODES.length * NODE_STEP + 0.3;

const Bokeh: React.FC = () => {
  const frame = useCurrentFrame();
  const dots = [
    [180, 220, 120, "rgba(64,240,220,0.35)"], [1700, 180, 160, "rgba(64,140,240,0.3)"], [1560, 860, 140, "rgba(201,162,75,0.32)"],
    [260, 840, 180, "rgba(7,143,128,0.28)"], [980, 120, 90, "rgba(64,240,220,0.25)"], [1300, 520, 70, "rgba(255,200,130,0.25)"],
  ] as const;
  return (
    <AbsoluteFill style={{ background: "linear-gradient(160deg, #EEF4F6 0%, #F7F8F6 45%, #E6F0F1 100%)" }}>
      {dots.map(([x, y, r, c], i) => (
        <div key={i} style={{ position: "absolute", left: x - r + Math.sin(frame / 50 + i) * 20, top: y - r + Math.cos(frame / 60 + i) * 14, width: r * 2, height: r * 2, borderRadius: "50%", background: c, filter: "blur(30px)" }} />
      ))}
    </AbsoluteFill>
  );
};

const LaptopScreen: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / FPS;
  const showCase = t >= CASE_AT;
  const shot = showCase
    ? { img: "screens/c-case.png", focus: { x: 0.36, y: 0.74, zoom: 1.5 }, ring: [0.15, 0.805, 0.26, 0.08] as [number, number, number, number] }
    : { img: "screens/c-intake.png", focus: { x: 0.5, y: 0.42, zoom: 1.15 }, ring: [0.476, 0.326, 0.168, 0.082] as [number, number, number, number] };
  const local = showCase ? frame - f(CASE_AT) : frame;
  const zIn = interpolate(local, [f(0.3), f(1.2)], [0, 1], { ...clamp, easing: ease });
  const zoom = 1 + (shot.focus.zoom - 1) * zIn;
  const half = 0.5 / zoom;
  const cx = Math.min(1 - half, Math.max(half, 0.5 + (shot.focus.x - 0.5) * zIn));
  const cy = Math.min(1 - half, Math.max(half, 0.5 + (shot.focus.y - 0.5) * zIn));
  const swap = showCase ? interpolate(local, [0, 10], [0, 1], clamp) : 1;
  // scan line while the AI works
  const scanning = t >= NODE_T0 && t < CASE_AT;
  const scanY = ((frame - f(NODE_T0)) % 40) / 40;
  const pill = spring({ frame: local - f(1.4), fps, config: { damping: 14, stiffness: 140 } });
  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "#fff" }}>
      <div style={{ position: "absolute", inset: 0, opacity: swap, transform: cameraTransform({ x: cx, y: cy, zoom }, SCREEN_W, SCREEN_H) }}>
        <Img src={staticFile(shot.img)} style={{ width: SCREEN_W, height: SCREEN_H }} />
        {showCase || t > 1.6 ? <CalloutRing callout={{ at: showCase ? 1.25 : 1.6, box: shot.ring }} W={SCREEN_W} H={SCREEN_H} zoom={zoom} /> : null}
      </div>
      {scanning ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: `${scanY * 100}%`, height: 90, background: "linear-gradient(180deg, rgba(64,240,220,0), rgba(64,240,220,0.22), rgba(64,240,220,0))" }} />
      ) : null}
      {showCase ? (
        <div style={{ position: "absolute", right: 26, top: 22, opacity: pill, transform: `scale(${0.7 + 0.3 * pill})`, padding: "12px 22px", borderRadius: 999, background: brand.emerald, color: "#fff", fontFamily: fonts.sans, fontWeight: 600, fontSize: 24, boxShadow: "0 18px 40px -12px rgba(7,143,128,0.55)" }}>
          ✓ PPC 1860 · Section 489-F
        </div>
      ) : null}
    </div>
  );
};

const AiPanel: React.FC = () => {
  const frame = useCurrentFrame();
  const t = frame / FPS;
  const show = interpolate(t, [NODE_T0 - 0.5, NODE_T0], [0, 1], { ...clamp, easing: ease });
  return (
    <div style={{ position: "absolute", right: 60, top: 190, width: 400, opacity: show, transform: `translateX(${(1 - show) * 60}px) perspective(1200px) rotateY(-12deg)` }}>
      <Glass style={{ padding: "22px 24px" }}>
        <div style={{ fontFamily: fonts.mono, fontSize: 15, letterSpacing: 3, color: brand.emerald }}>AI AGENT · LANGGRAPH</div>
        {NODES.map((n, i) => {
          const at = NODE_T0 + i * NODE_STEP;
          const on = interpolate(t, [at, at + 0.2], [0, 1], clamp);
          const active = t >= at && t < at + NODE_STEP;
          return (
            <div key={n} style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 14 }}>
              <div
                style={{
                  width: 26, height: 26, borderRadius: 13, flex: "0 0 auto",
                  background: on > 0.5 ? brand.emerald : "rgba(26,46,53,0.1)",
                  boxShadow: active ? `0 0 0 6px rgba(64,240,220,0.35), 0 0 24px ${brand.turquoise}` : "none",
                  color: "#fff", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center",
                }}
              >
                {on > 0.5 && !active ? "✓" : ""}
              </div>
              <div style={{ fontSize: 23, fontWeight: 600, color: on > 0.5 ? light.ink : "rgba(26,46,53,0.4)" }}>{n}</div>
            </div>
          );
        })}
      </Glass>
    </div>
  );
};

const LaptopScene: React.FC = () => {
  const frame = useCurrentFrame();
  // camera glides from the keyboard up to the screen
  const g = interpolate(frame, [0, f(3.2)], [0, 1], { ...clamp, easing: ease });
  const camScale = 2.1 - 1.12 * g;
  const camY = -330 * (1 - g);
  const camX = interpolate(frame, [f(3.6), f(4.6)], [0, -160], { ...clamp, easing: ease });
  const keyBlur = g * 5; // focus moves from keys to screen
  const bgBlur = 6 + g * 4;
  const LW = SCREEN_W + 48;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ filter: `blur(${bgBlur}px)` }}>
        <Bokeh />
      </AbsoluteFill>
      <AbsoluteFill style={{ transform: `translate(${camX}px, ${camY}px) scale(${camScale})`, transformOrigin: "50% 62%" }}>
        <div style={{ position: "absolute", left: (1920 - LW) / 2, top: 92, width: LW, perspective: 2400 }}>
          {/* lid */}
          <div style={{ width: LW, padding: 24, borderRadius: "22px 22px 8px 8px", background: "linear-gradient(180deg, #1F2A30, #12191D)", boxShadow: "0 40px 90px -30px rgba(10,30,40,0.6)" }}>
            <div style={{ position: "relative", width: SCREEN_W, height: SCREEN_H, borderRadius: 6, overflow: "hidden" }}>
              <LaptopScreen />
              <div style={{ position: "absolute", inset: 0, background: "linear-gradient(125deg, rgba(255,255,255,0.12), rgba(255,255,255,0) 40%)" }} />
            </div>
          </div>
          {/* keyboard deck seen from the front */}
          <div style={{ filter: `blur(${keyBlur}px)`, transformOrigin: "50% 0%", transform: "rotateX(62deg)" }}>
            <div style={{ width: LW + 120, marginLeft: -60, height: 520, borderRadius: "10px 10px 34px 34px", background: "linear-gradient(180deg, #C9D0D3, #AEB7BB)", padding: "40px 90px", boxSizing: "border-box" }}>
              {[0, 1, 2, 3, 4].map((r) => (
                <div key={r} style={{ display: "flex", gap: 10, marginBottom: 10 }}>
                  {Array.from({ length: 14 }).map((_, k) => {
                    const lit = (k * 7 + r * 3 + Math.floor(frame / 4)) % 23 === 0 && frame < f(3.4);
                    return <div key={k} style={{ flex: r === 4 && k === 6 ? 6 : 1, height: 58, borderRadius: 8, background: lit ? brand.turquoise : "#2A3439", boxShadow: lit ? `0 0 18px ${brand.turquoise}` : "inset 0 -3px 0 rgba(0,0,0,0.35)" }} />;
                  })}
                </div>
              ))}
              <div style={{ margin: "26px auto 0", width: 420, height: 150, borderRadius: 14, background: "rgba(0,0,0,0.12)" }} />
            </div>
          </div>
        </div>
      </AbsoluteFill>
      <AiPanel />
      <div style={{ position: "absolute", left: 120, bottom: 70, opacity: interpolate(frame, [f(4), f(4.6)], [0, 1], clamp) }}>
        <Glass>
          <span style={{ fontSize: 26, fontWeight: 600 }}>{frame < f(CASE_AT) ? "The AI agent is reading the case…" : "A structured case, with the law that applies"}</span>
        </Glass>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 3. user's face (medium shot)
const Face: React.FC = () => (
  <AbsoluteFill>
    <Stock file="stock/px-8632782.mp4" trim={0.3} rate={0.9} dur={SC.face.len + 2 * XF} from={{ s: 1.04, x: 0, y: 0 }} to={{ s: 1.18, x: -60, y: 30 }} />
    <Grade warm={[0.1, 0.6]} />
    <div style={{ position: "absolute", left: 110, top: 300 }}>
      <Pop at={f(0.8)}>
        <Glass dark style={{ width: 560 }}>
          <div style={{ fontSize: 34, fontWeight: 600 }}>A bounced cheque. A legal notice.</div>
        </Glass>
      </Pop>
      <div style={{ height: 18 }} />
      <Pop at={f(2.0)}>
        <Glass dark style={{ width: 560 }}>
          <div style={{ fontSize: 34, fontWeight: 600 }}>Which law applies? <span style={{ color: brand.turquoise }}>What now?</span></div>
        </Glass>
      </Pop>
    </div>
  </AbsoluteFill>
);

// ---------------------------------------------------------------- 4. split screen: user + AI avatar with matches
const Avatar: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - 8, fps, config: { damping: 14, stiffness: 90 } });
  const pulse = 1 + Math.sin(frame / 9) * 0.03;
  return (
    <div style={{ position: "absolute", left: 960 + 480 - 170, top: 330, width: 340, height: 340, transform: `scale(${p})` }}>
      <div style={{ position: "absolute", inset: -60, borderRadius: "50%", background: "radial-gradient(circle, rgba(64,240,220,0.45), rgba(64,240,220,0) 65%)", transform: `scale(${pulse})` }} />
      <svg width={340} height={340} viewBox="0 0 340 340" style={{ position: "absolute", inset: 0 }}>
        {[0, 1, 2].map((i) => (
          <ellipse key={i} cx={170} cy={170} rx={160 - i * 18} ry={60 + i * 20} fill="none" stroke={i === 1 ? gold : brand.emerald} strokeWidth={2} strokeDasharray="6 10" opacity={0.7} transform={`rotate(${frame * (0.8 + i * 0.4) * (i % 2 ? -1 : 1) + i * 60} 170 170)`} />
        ))}
      </svg>
      <div style={{ position: "absolute", left: 90, top: 90, width: 160, height: 160, borderRadius: 40, overflow: "hidden", boxShadow: `0 0 50px ${brand.turquoise}`, transform: `scale(${pulse})` }}>
        <Img src={staticFile("brand/logo-tile.png")} style={{ width: 160, height: 160 }} />
      </div>
    </div>
  );
};

const Split: React.FC = () => {
  const frame = useCurrentFrame();
  const divide = interpolate(frame, [0, 18], [0, 1], { ...clamp, easing: ease });
  const orbit = (i: number, r: number) => {
    const a = frame / 70 + (i * Math.PI * 2) / 3;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.45 };
  };
  return (
    <AbsoluteFill>
      {/* left: the user */}
      <div style={{ position: "absolute", left: 0, top: 0, width: 960 * (0.5 + 0.5 * divide) + 960 * (1 - divide) * 0.5, height: 1080, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: -480, top: 0, width: 1920, height: 1080 }}>
          <Stock file="stock/px-3044847.mp4" trim={0} rate={0.9} dur={SC.split.len + 2 * XF} from={{ s: 1.1, x: 0, y: 30 }} to={{ s: 1.2, x: 0, y: 40 }} />
          <Grade warm={[0.4, 0.15]} />
        </div>
      </div>
      {/* right: the AI at work, in the app's light theme */}
      <div style={{ position: "absolute", left: 960, top: 0, width: 960, height: 1080, overflow: "hidden", transform: `translateX(${(1 - divide) * 960}px)` }}>
        <div style={{ position: "absolute", left: -960, top: 0, width: 1920, height: 1080 }}>
          <Bokeh />
        </div>
      </div>
      <div style={{ position: "absolute", left: 958, top: 0, width: 4, height: 1080, background: `linear-gradient(180deg, transparent, ${brand.turquoise}, transparent)`, opacity: divide, boxShadow: `0 0 24px ${brand.turquoise}` }} />
      <div style={{ opacity: divide }}>
        <div style={{ position: "absolute", left: 1040, top: 150, fontFamily: fonts.mono, fontSize: 17, letterSpacing: 4, color: brand.emerald }}>SMART LAWYER MATCHING</div>
        <div style={{ position: "absolute", left: 1040, top: 182, fontFamily: fonts.serif, fontWeight: 600, fontSize: 48, color: light.ink }}>The AI finds your match</div>
        <Avatar />
        {/* real match card from the app, orbiting the avatar */}
        {[0].map((i) => {
          const o = orbit(i, 40);
          return (
            <div key={i} style={{ position: "absolute", left: 1040 + o.x, top: 700 + o.y }}>
              <Pop at={f(1.4)}>
                <div style={{ padding: 10, borderRadius: 18, background: "#fff", boxShadow: "0 30px 70px -24px rgba(7,90,100,0.45)", border: `2px solid ${brand.emerald}` }}>
                  <div style={{ position: "relative" }}>
                    <Crop img="screens/c-match.png" box={[0.61, 0.135, 0.36, 0.17]} w={780} />
                    {/* the lawyer's name and details are blurred: the promo does not single out a real person */}
                    <div style={{ position: "absolute", left: 12, right: 12, top: 88, height: 48, borderRadius: 8, backdropFilter: "blur(7px)", background: "rgba(255,255,255,0.35)" }} />
                  </div>
                </div>
              </Pop>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 1090, top: 270 }}>
          <Pop at={f(5.2)}>
            <div style={{ padding: 8, borderRadius: 16, background: "#fff", boxShadow: "0 30px 60px -24px rgba(7,90,100,0.4)", transform: "rotate(-3deg)" }}>
              <Crop img="screens/c-book.png" box={[0.0, 0.0, 1, 1]} w={300} />
            </div>
          </Pop>
        </div>
        <div style={{ position: "absolute", left: 1530, top: 300 }}>
          <Pop at={f(5.6)}>
            <Glass style={{ fontSize: 22, fontWeight: 600 }}>
              <span style={{ color: brand.emerald }}>✓</span> Book a consultation
            </Glass>
          </Pop>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 5. for legal professionals
const PROS = [
  { img: "screens/l-research.png", label: "Research with citations", ring: [0.38, 0.39, 0.49, 0.19] as [number, number, number, number], focus: { x: 0.62, y: 0.48, zoom: 1.35 } },
  { img: "screens/l-hearing.png", label: "Case management", ring: [0.14, 0.26, 0.66, 0.175] as [number, number, number, number], focus: { x: 0.45, y: 0.35, zoom: 1.25 } },
  { img: "screens/l-draft.png", label: "AI drafting · the lawyer reviews", ring: [0.285, 0.46, 0.36, 0.09] as [number, number, number, number], focus: { x: 0.46, y: 0.5, zoom: 1.25 } },
];
const ProCard: React.FC<{ p: (typeof PROS)[number]; dur: number }> = ({ p, dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const W = 1080;
  const H = Math.round((W * 9) / 16);
  const enter = spring({ frame, fps, config: { damping: 20, stiffness: 80 } });
  const exit = interpolate(frame, [dur - 12, dur], [0, 1], { ...clamp, easing: ease });
  const zIn = interpolate(frame, [f(0.4), f(1.2)], [0, 1], { ...clamp, easing: ease });
  const zoom = 1 + (p.focus.zoom - 1) * zIn;
  const half = 0.5 / zoom;
  const cx = Math.min(1 - half, Math.max(half, 0.5 + (p.focus.x - 0.5) * zIn));
  const cy = Math.min(1 - half, Math.max(half, 0.5 + (p.focus.y - 0.5) * zIn));
  return (
    <AbsoluteFill style={{ perspective: 2200 }}>
      <div
        style={{
          position: "absolute", left: 720, top: 190, width: W, height: H, borderRadius: 16, overflow: "hidden", background: "#fff",
          boxShadow: "0 0 0 1px rgba(64,240,220,0.4), 0 50px 120px -30px rgba(0,0,0,0.7)",
          transform: `translateX(${(1 - enter) * 600 - exit * 200}px) translateZ(${(1 - enter) * -300 - exit * 400}px) rotateY(${-10 + (1 - enter) * -20}deg)`,
          opacity: Math.min(enter * 2, 1 - exit),
        }}
      >
        <div style={{ position: "absolute", inset: 0, transform: cameraTransform({ x: cx, y: cy, zoom }, W, H) }}>
          <Img src={staticFile(p.img)} style={{ width: W, height: H }} />
          <CalloutRing callout={{ at: 1.0, box: p.ring }} W={W} H={H} zoom={zoom} />
        </div>
      </div>
    </AbsoluteFill>
  );
};
const Pros: React.FC = () => {
  const frame = useCurrentFrame();
  const each = Math.floor(SC.pros.len / PROS.length);
  const idx = Math.min(PROS.length - 1, Math.max(0, Math.floor((frame - XF) / each)));
  return (
    <AbsoluteFill>
      <Stock file="stock/px-7882634.mp4" trim={0} rate={0.45} dur={SC.pros.len + 2 * XF} from={{ s: 1.1, x: 0, y: 0 }} to={{ s: 1.25, x: 30, y: 20 }} blur={6} />
      <Grade warm={[0.1, 0.9]} />
      <AbsoluteFill style={{ background: "linear-gradient(90deg, rgba(10,26,32,0.78) 0%, rgba(10,26,32,0.35) 45%, rgba(10,26,32,0.1) 100%)" }} />
      <div style={{ position: "absolute", left: 110, top: 300, width: 560 }}>
        <div style={{ fontFamily: fonts.mono, fontSize: 17, letterSpacing: 4, color: brand.turquoise }}>FOR LEGAL PROFESSIONALS</div>
        <div style={{ marginTop: 12, fontFamily: fonts.serif, fontWeight: 600, fontSize: 56, lineHeight: 1.1, color: "#fff" }}>AI tools that keep the lawyer in control</div>
        {PROS.map((p, i) => (
          <div key={p.label} style={{ marginTop: i === 0 ? 34 : 14, display: "flex", alignItems: "center", gap: 14, opacity: i === idx ? 1 : 0.5 }}>
            <div style={{ width: 12, height: 12, borderRadius: 6, background: i === idx ? brand.turquoise : "rgba(255,255,255,0.5)", boxShadow: i === idx ? `0 0 16px ${brand.turquoise}` : "none" }} />
            <div style={{ fontFamily: fonts.sans, fontWeight: 600, fontSize: 28, color: "#fff" }}>{p.label}</div>
          </div>
        ))}
      </div>
      {PROS.map((p, i) => (
        <Sequence key={p.img} from={XF + i * each} durationInFrames={i === PROS.length - 1 ? SC.pros.len + XF - i * each : each + 8}>
          <ProCard p={p} dur={i === PROS.length - 1 ? SC.pros.len + XF - i * each + 20 : each + 8} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 6. dolly-out to the wide office + voice-over line
const Dolly: React.FC = () => {
  const frame = useCurrentFrame();
  const words = ["Experience", "intelligent", "legal", "assistance", "with", "Attorney.AI"];
  const voStart = VO.at - (SC.dolly.from - XF);
  return (
    <AbsoluteFill>
      <Stock file="stock/px-3044847.mp4" trim={6.0} rate={0.85} dur={SC.dolly.len + 2 * XF} from={{ s: 1.55, x: 0, y: 60 }} to={{ s: 1.0, x: 0, y: 0 }} />
      <Grade warm={[0.75, 0.1]} />
      <AbsoluteFill style={{ background: "linear-gradient(0deg, rgba(8,22,28,0.7) 0%, rgba(8,22,28,0) 50%)" }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 120, textAlign: "center" }}>
        <div style={{ fontFamily: fonts.serif, fontWeight: 600, fontSize: 76, color: "#fff", textShadow: "0 6px 30px rgba(0,0,0,0.5)" }}>
          {words.map((w, i) => {
            const at = voStart + Math.round((i / words.length) * VO.dur * 0.85);
            const p = interpolate(frame, [at, at + 10], [0, 1], { ...clamp, easing: ease });
            return (
              <span key={i} style={{ display: "inline-block", marginRight: 20, opacity: p, transform: `translateY(${(1 - p) * 20}px)`, filter: `blur(${(1 - p) * 6}px)`, color: w === "Attorney.AI" ? brand.turquoise : "#fff" }}>
                {w}
              </span>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 7. call to action
const Cta: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const logo = spring({ frame: frame - XF, fps, config: { damping: 14, stiffness: 100 } });
  const name = spring({ frame: frame - XF - 8, fps, config: { damping: 200, stiffness: 120 } });
  const urlIn = interpolate(frame, [XF + f(1.0), XF + f(1.4)], [0, 1], { ...clamp, easing: ease });
  const urlOut = interpolate(frame, [XF + f(4.6), XF + f(5.0)], [0, 1], clamp);
  const fine = interpolate(frame, [XF + f(2.0), XF + f(2.5)], [0, 1], clamp);
  const end = interpolate(frame, [SC.cta.len + XF - 14, SC.cta.len + XF], [0, 1], clamp);
  const url = launchContact.website;
  const empty = isPlaceholder(url);
  return (
    <AbsoluteFill>
      <Bokeh />
      <div style={{ position: "absolute", top: 210, width: "100%", display: "flex", flexDirection: "column", alignItems: "center" }}>
        <Img src={staticFile("brand/logo-tile.png")} style={{ width: 170, height: 170, borderRadius: 40, transform: `scale(${0.5 + 0.5 * logo})`, opacity: logo, boxShadow: "0 40px 80px -30px rgba(7,90,100,0.6)" }} />
        <div style={{ marginTop: 26, fontFamily: fonts.serif, fontWeight: 600, fontSize: 100, color: light.ink, letterSpacing: -2, opacity: name, transform: `translateY(${(1 - name) * 20}px)` }}>
          Attorney<span style={{ color: brand.emerald }}>.AI</span>
        </div>
        <div style={{ marginTop: 6, fontFamily: fonts.sans, fontWeight: 500, fontSize: 34, color: light.inkSoft, opacity: name }}>
          Agentic legal assistance & smart lawyer matching for Pakistan
        </div>
        <div style={{ marginTop: 44, height: 90, opacity: urlIn * (1 - urlOut), transform: `scale(${0.9 + 0.1 * urlIn})` }}>
          <div
            style={{
              padding: "22px 46px", borderRadius: 999, fontFamily: fonts.sans, fontWeight: 600, fontSize: 40,
              background: empty ? "transparent" : brand.emerald, color: empty ? brand.emerald : "#fff",
              border: empty ? `3px dashed ${brand.emerald}` : "none", boxShadow: empty ? "none" : "0 26px 60px -18px rgba(7,143,128,0.6)",
            }}
          >
            {url} →
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", bottom: 60, width: "100%", textAlign: "center", opacity: fine, fontFamily: fonts.sans }}>
        <div style={{ fontSize: 22, color: light.inkSoft }}>Legal information and tools; not a substitute for advice from a qualified lawyer.</div>
        <div style={{ marginTop: 8, fontSize: 16, color: "rgba(26,46,53,0.45)" }}>Stock footage: Pexels · Product screens: the Attorney.AI app</div>
      </div>
      <AbsoluteFill style={{ background: "#fff", opacity: end }} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- sound
const WHOOSH_AT = [SC.keys.from + 4, SC.laptop.from - 8, SC.face.from - 8, SC.split.from - 8, SC.pros.from - 8, SC.dolly.from - 8, SC.cta.from - 8];
const BLIP_AT = NODES.map((_, i) => SC.laptop.from + f(NODE_T0 + i * NODE_STEP));
const musicVolume = (fr: number) => {
  const inVo = fr >= VO.at - 8 && fr < VO.at + VO.dur + 8;
  const duck = inVo ? 0.18 : 0.5;
  const fadeIn = interpolate(fr, [0, 30], [0, 1], clamp);
  const fadeOut = interpolate(fr, [CINEMATIC_FRAMES - f(3), CINEMATIC_FRAMES - 4], [1, 0], clamp);
  return duck * fadeIn * fadeOut;
};

// ---------------------------------------------------------------- composition
export const Cinematic: React.FC = () => (
  <AbsoluteFill style={{ background: "#0B1A20" }}>
    <Scene s={SC.keys} first>
      <Keys />
    </Scene>
    <Scene s={SC.laptop}>
      <LaptopScene />
    </Scene>
    <Scene s={SC.face}>
      <Face />
    </Scene>
    <Scene s={SC.split}>
      <Split />
    </Scene>
    <Scene s={SC.pros}>
      <Pros />
    </Scene>
    <Scene s={SC.dolly}>
      <Dolly />
    </Scene>
    <Scene s={SC.cta}>
      <Cta />
    </Scene>
    <Logo />
    {music.file ? <Audio src={staticFile(music.file)} volume={musicVolume} /> : null}
    <Sequence from={VO.at} durationInFrames={VO.dur + 10} layout="none">
      <Audio src={staticFile(VO.file)} />
    </Sequence>
    {WHOOSH_AT.map((at, i) => (
      <Sequence key={`w${i}`} from={Math.max(0, at)} durationInFrames={30} layout="none">
        <Audio src={staticFile("audio/sfx/whoosh.wav")} volume={0.35} />
      </Sequence>
    ))}
    {BLIP_AT.map((at, i) => (
      <Sequence key={`b${i}`} from={at} durationInFrames={10} layout="none">
        <Audio src={staticFile("audio/sfx/blip.wav")} volume={0.3} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
