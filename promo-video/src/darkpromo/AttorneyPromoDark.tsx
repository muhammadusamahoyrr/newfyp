import React from "react";
import { Audio } from "@remotion/media";
import {
  AbsoluteFill,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { fonts } from "../theme";

const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);
export const DARK_PROMO_FRAMES = sec(59.0);

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const snap = Easing.bezier(0.16, 1, 0.3, 1);
const smooth = Easing.bezier(0.22, 1, 0.36, 1);
const spr = { damping: 22, stiffness: 190, mass: 0.85 };

// Palette mirroring reference dark-emerald futuristic SaaS aesthetic
const C = {
  bgDeep: "#030B09",
  bgMid: "#061611",
  surface: "rgba(8, 26, 21, 0.90)",
  surfaceSoft: "rgba(10, 32, 26, 0.72)",
  border: "rgba(44, 224, 168, 0.22)",
  borderBright: "rgba(64, 240, 200, 0.58)",
  neon: "#2CE5A7",
  cyan: "#40F0DC",
  text: "#F2FBF8",
  textMuted: "rgba(218, 242, 234, 0.62)",
  textDim: "rgba(180, 218, 206, 0.44)",
};

const PROMPT_TEXT =
  "Someone gave me a cheque that bounced in Lahore. Which law applies?";

// ---------------------------------------------------------------- Shared Starfield + Grid Floor
const HorizonGrid: React.FC<{ intensity?: number }> = ({ intensity = 1 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const scroll = (t * 48) % 60;

  // Deterministic faint emerald dust particles (zero random jitter)
  const stars = Array.from({ length: 34 }, (_, i) => ({
    x: ((i * 197 + 43) % 100),
    y: ((i * 131 + 17) % 62),
    r: 1.4 + (i % 3) * 0.9,
    op: (0.18 + ((i * 37) % 45) / 100) * (0.65 + 0.35 * Math.sin(t * 2 + i)),
  }));

  return (
    <AbsoluteFill style={{ background: C.bgDeep, overflow: "hidden" }}>
      {/* Soft radial emerald sky glow */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(1200px 580px at 50% 60%, rgba(20,115,85,0.42), rgba(6,22,17,0.2) 55%, rgba(3,11,9,0) 80%)",
          opacity: intensity,
        }}
      />

      {/* Ambient starfield */}
      {stars.map((s, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: `${s.x}%`,
            top: `${s.y}%`,
            width: s.r,
            height: s.r,
            borderRadius: "50%",
            background: C.cyan,
            opacity: s.op * intensity,
          }}
        />
      ))}

      {/* Perspective receding neon grid floor */}
      <div
        style={{
          position: "absolute",
          left: "-25%",
          right: "-25%",
          top: "58%",
          bottom: "-30%",
          perspective: 520,
          overflow: "hidden",
          opacity: intensity,
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            transformOrigin: "50% 0%",
            transform: "rotateX(74deg)",
            backgroundImage: `
              linear-gradient(to right, rgba(44,229,167,0.22) 1px, transparent 1px),
              linear-gradient(to bottom, rgba(44,229,167,0.22) 1px, transparent 1px)
            `,
            backgroundSize: "76px 60px",
            backgroundPosition: `0 ${scroll}px`,
            maskImage:
              "linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 55%, transparent 98%)",
            WebkitMaskImage:
              "linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 55%, transparent 98%)",
          }}
        />
      </div>

      {/* Crisp horizon laser line */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: "58%",
          height: 2,
          background:
            "linear-gradient(90deg, rgba(44,229,167,0) 0%, rgba(64,240,220,0.85) 50%, rgba(44,229,167,0) 100%)",
          boxShadow: "0 0 28px rgba(44,229,167,0.65)",
          opacity: intensity * 0.72,
        }}
      />
    </AbsoluteFill>
  );
};

// User's REAL logo glowing cleanly on dark surfaces
const RealLogo: React.FC<{ size: number; glow?: number }> = ({ size, glow = 1 }) => (
  <div
    style={{
      position: "relative",
      width: size,
      height: size,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
    }}
  >
    {/* Ambient emerald halo behind the shield */}
    <div
      style={{
        position: "absolute",
        inset: -size * 0.35,
        borderRadius: "50%",
        background: "radial-gradient(circle, rgba(44,229,167,0.42) 0%, rgba(44,229,167,0) 68%)",
        opacity: glow,
        pointerEvents: "none",
      }}
    />
    <Img
      src={staticFile("brand/logo-mark-dark.png")}
      style={{
        width: size,
        height: size,
        objectFit: "contain",
        position: "relative",
        filter: `drop-shadow(0 0 ${Math.round(16 * glow)}px rgba(44,229,167,0.65))`,
      }}
    />
  </div>
);

// ================================================================ Scene 1: Logo Horizon Intro (0.0 -> 4.2s)
const IntroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const beamW = interpolate(frame, [0, 24], [0, 100], { easing: snap, ...clamp });
  const logoIn = spring({ frame: frame - 14, fps, config: { damping: 18, stiffness: 135, mass: 1 } });
  const wordIn = spring({ frame: frame - 28, fps, config: spr });
  const subOp = interpolate(frame, [46, 68], [0, 1], clamp);
  const fadeOut = interpolate(frame, [sec(3.85), sec(4.2)], [1, 0], clamp);

  return (
    <AbsoluteFill style={{ opacity: fadeOut }}>
      <HorizonGrid intensity={interpolate(frame, [0, 28], [0.25, 1], clamp)} />

      {/* Center laser flare burst */}
      <div
        style={{
          position: "absolute",
          left: `${50 - beamW * 0.42}%`,
          width: `${beamW * 0.84}%`,
          top: "58%",
          height: 3,
          background: "linear-gradient(90deg, transparent, #B6FFF0, transparent)",
          boxShadow: "0 0 36px 4px rgba(64,240,220,0.8)",
          opacity: interpolate(frame, [0, 24, 52], [0.9, 1, 0.25], clamp),
        }}
      />

      {/* Logo + Wordmark stack */}
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          paddingBottom: 60,
          gap: 20,
        }}
      >
        <div
          style={{
            transform: `scale(${interpolate(logoIn, [0, 1], [0.58, 1])}) translateY(${interpolate(logoIn, [0, 1], [48, 0])}px)`,
            opacity: interpolate(logoIn, [0, 0.35, 1], [0, 1, 1], clamp),
          }}
        >
          <RealLogo size={172} glow={1.1} />
        </div>

        <div
          style={{
            fontFamily: fonts.sans,
            fontSize: 94,
            fontWeight: 800,
            letterSpacing: "-0.035em",
            color: C.text,
            lineHeight: 1,
            transform: `translateY(${interpolate(wordIn, [0, 1], [28, 0])}px)`,
            opacity: interpolate(wordIn, [0, 0.4, 1], [0, 1, 1], clamp),
            textShadow: "0 10px 42px rgba(44,229,167,0.28)",
          }}
        >
          Attorney<span style={{ color: C.neon }}>.AI</span>
        </div>

        <div
          style={{
            fontFamily: fonts.mono,
            fontSize: 18,
            letterSpacing: "0.22em",
            color: C.textMuted,
            opacity: subOp,
            textTransform: "uppercase",
          }}
        >
          Agentic Legal Assistance &nbsp;·&nbsp; Smart Lawyer Matching
        </div>
        <div
          style={{
            fontFamily: fonts.mono,
            fontSize: 14,
            letterSpacing: "0.28em",
            color: C.neon,
            opacity: interpolate(frame, [58, 82], [0, 0.9], clamp),
            textTransform: "uppercase",
          }}
        >
          Built for Pakistan
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ================================================================ Scene 2 & 3: Glowing Keyboard -> Laptop UI (4.2 -> 14.0s)
const KEY_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["Z", "X", "C", "V", "B", "N", "M"],
];

const KeyboardLaptopScene: React.FC = () => {
  const frame = useCurrentFrame(); // 0 .. sec(9.8)
  const { fps } = useVideoConfig();

  // Phase A (0 -> 5.4s): tight glowing keyboard perspective
  // Phase B (4.4s -> 9.8s): smooth camera pull-back revealing full sleek laptop screen
  const pullP = interpolate(frame, [sec(4.1), sec(5.9)], [0, 1], { easing: smooth, ...clamp });
  const typedCount = Math.floor(interpolate(frame, [10, sec(7.8)], [0, PROMPT_TEXT.length], clamp));
  const typed = PROMPT_TEXT.slice(0, typedCount);
  const lastChar = (typed[typed.length - 1] || "").toUpperCase();
  const prevChar = (typed[typed.length - 2] || "").toUpperCase();
  const caretOn = Math.floor(frame / 12) % 2 === 0;
  const sendLit = frame >= sec(8.0);
  const sendClick = interpolate(frame, [sec(8.4), sec(8.9)], [0, 1], clamp);
  const sceneOut = interpolate(frame, [sec(9.35), sec(9.8)], [1, 0], clamp);

  return (
    <AbsoluteFill
      style={{
        background: "radial-gradient(1100px 680px at 50% 48%, #072018 0%, #030B09 72%)",
        opacity: sceneOut,
        overflow: "hidden",
      }}
    >
      {/* Laptop Screen sliding into view as camera pulls back */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: `${interpolate(pullP, [0, 1], [6, 9])}%`,
          width: 1180,
          height: 615,
          transform: `translateX(-50%) scale(${interpolate(pullP, [0, 1], [0.76, 1])}) translateY(${interpolate(pullP, [0, 1], [-120, 0])}px)`,
          opacity: interpolate(pullP, [0, 0.55, 1], [0, 0.92, 1], clamp),
          borderRadius: 24,
          background: "linear-gradient(180deg, #061813 0%, #040F0C 100%)",
          border: `2px solid ${C.borderBright}`,
          boxShadow: "0 0 90px -20px rgba(44,229,167,0.35), 0 40px 100px -20px rgba(0,0,0,0.85)",
          overflow: "hidden",
          display: "flex",
        }}
      >
        {/* Minimal dark emerald sidebar */}
        <div
          style={{
            width: 225,
            background: "rgba(3,12,9,0.92)",
            borderRight: `1px solid ${C.border}`,
            padding: "22px 18px",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
            <RealLogo size={30} glow={0.7} />
            <span style={{ fontFamily: fonts.sans, fontSize: 18, fontWeight: 700, color: C.text }}>
              Attorney<span style={{ color: C.neon }}>.AI</span>
            </span>
          </div>
          {["New Consultation", "My Cases", "Lawyer Network", "Documents", "AI Chat"].map((item, i) => (
            <div
              key={item}
              style={{
                padding: "9px 12px",
                borderRadius: 10,
                background: i === 0 ? "rgba(44,229,167,0.14)" : "transparent",
                border: i === 0 ? `1px solid ${C.borderBright}` : "1px solid transparent",
                color: i === 0 ? C.cyan : C.textMuted,
                fontFamily: fonts.sans,
                fontSize: 14,
                fontWeight: i === 0 ? 600 : 400,
              }}
            >
              {item}
            </div>
          ))}
          <div
            style={{
              marginTop: "auto",
              padding: "12px 14px",
              borderRadius: 12,
              background: "rgba(44,229,167,0.08)",
              border: `1px solid ${C.border}`,
              fontFamily: fonts.mono,
              fontSize: 12,
              color: C.neon,
            }}
          >
            ● Pakistani Law DB
            <div style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>Chroma RAG ready</div>
          </div>
        </div>

        {/* Main prompt area */}
        <div
          style={{
            flex: 1,
            padding: "46px 56px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            gap: 28,
            position: "relative",
          }}
        >
          <div style={{ textAlign: "center" }}>
            <div
              style={{
                fontFamily: fonts.sans,
                fontSize: 38,
                fontWeight: 700,
                color: C.text,
                letterSpacing: "-0.025em",
                marginBottom: 8,
              }}
            >
              How can <span style={{ color: C.neon }}>Attorney.AI</span> help you today?
            </div>
            <div style={{ fontFamily: fonts.sans, fontSize: 16, color: C.textMuted }}>
              Describe your legal issue in plain English or Roman Urdu.
            </div>
          </div>

          {/* Glowing Prompt Box */}
          <div
            style={{
              width: "100%",
              maxWidth: 780,
              padding: "22px 26px",
              borderRadius: 18,
              background: "rgba(3,14,11,0.92)",
              border: `1.5px solid ${sendLit ? C.cyan : C.borderBright}`,
              boxShadow: sendLit
                ? "0 0 42px rgba(44,229,167,0.38)"
                : "0 0 24px rgba(44,229,167,0.16)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 18,
            }}
          >
            <div
              style={{
                fontFamily: fonts.sans,
                fontSize: 20,
                color: C.text,
                lineHeight: 1.45,
                minHeight: 56,
              }}
            >
              {typed}
              <span
                style={{
                  display: "inline-block",
                  width: 2.5,
                  height: 21,
                  background: C.cyan,
                  marginLeft: 3,
                  verticalAlign: "middle",
                  opacity: caretOn ? 1 : 0,
                }}
              />
            </div>

            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: "50%",
                background: sendLit
                  ? `radial-gradient(circle, ${C.cyan}, ${C.neon})`
                  : "rgba(44,229,167,0.16)",
                color: sendLit ? "#03120E" : C.neon,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 22,
                fontWeight: 800,
                flexShrink: 0,
                transform: `scale(${sendClick > 0 && sendClick < 0.7 ? 0.86 : 1})`,
                boxShadow: sendLit ? "0 0 30px rgba(64,240,220,0.85)" : "none",
              }}
            >
              →
            </div>
          </div>

          {/* Quick category pills */}
          <div style={{ display: "flex", gap: 10 }}>
            {["Cheque Bounce", "Family", "Property", "Criminal", "Civil"].map((tag, i) => (
              <div
                key={tag}
                style={{
                  padding: "7px 16px",
                  borderRadius: 999,
                  border: i === 0 ? `1px solid ${C.neon}` : `1px solid ${C.border}`,
                  background: i === 0 ? "rgba(44,229,167,0.15)" : "rgba(6,24,18,0.65)",
                  color: i === 0 ? C.cyan : C.textMuted,
                  fontFamily: fonts.mono,
                  fontSize: 12,
                }}
              >
                {tag}
              </div>
            ))}
          </div>

          {/* 3 mini action cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16, width: "100%", maxWidth: 780 }}>
            {[
              ["Understand my rights", "Plain-language legal info"],
              ["Draft a legal notice", "Send for lawyer review"],
              ["Find a lawyer", "Matched by case & city"],
            ].map(([title, sub]) => (
              <div
                key={title}
                style={{
                  padding: "14px 16px",
                  borderRadius: 12,
                  border: `1px solid ${C.border}`,
                  background: "rgba(5,20,16,0.7)",
                }}
              >
                <div style={{ fontFamily: fonts.sans, fontSize: 14, fontWeight: 600, color: C.text }}>{title}</div>
                <div style={{ fontFamily: fonts.sans, fontSize: 12, color: C.textDim, marginTop: 3 }}>{sub}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Stylized glowing 3D perspective keyboard */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: `${interpolate(pullP, [0, 1], [32, 72])}%`,
          transform: `translateX(-50%) perspective(950px) rotateX(${interpolate(pullP, [0, 1], [52, 66])}deg) scale(${interpolate(pullP, [0, 1], [1.38, 0.92])})`,
          width: 1120,
          padding: "26px 34px 36px",
          borderRadius: 22,
          background: "linear-gradient(180deg, #071914 0%, #030B08 100%)",
          border: `1.5px solid ${C.border}`,
          boxShadow: "0 -20px 80px -25px rgba(44,229,167,0.32), 0 40px 80px rgba(0,0,0,0.9)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          opacity: interpolate(pullP, [0, 0.85, 1], [1, 0.82, 0.65], clamp),
        }}
      >
        {KEY_ROWS.map((row, r) => (
          <div key={r} style={{ display: "flex", justifyContent: "center", gap: 11 }}>
            {row.map((k) => {
              const hot = k === lastChar || k === prevChar;
              return (
                <div
                  key={k}
                  style={{
                    width: 78,
                    height: 60,
                    borderRadius: 10,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: fonts.mono,
                    fontSize: 20,
                    fontWeight: 600,
                    color: hot ? "#03120E" : "rgba(182,235,216,0.58)",
                    background: hot
                      ? `linear-gradient(180deg, ${C.cyan}, ${C.neon})`
                      : "rgba(10,32,26,0.72)",
                    border: hot ? `1.5px solid #B5FFF0` : `1px solid rgba(44,229,167,0.20)`,
                    boxShadow: hot ? "0 0 26px rgba(44,229,167,0.9)" : "none",
                    transform: hot ? "translateY(3px)" : "none",
                  }}
                >
                  {k}
                </div>
              );
            })}
          </div>
        ))}
        {/* Spacebar */}
        <div style={{ display: "flex", justifyContent: "center", gap: 12, marginTop: 2 }}>
          <div
            style={{
              width: 470,
              height: 54,
              borderRadius: 10,
              background: lastChar === " " ? `linear-gradient(180deg, ${C.cyan}, ${C.neon})` : "rgba(10,32,26,0.72)",
              border: lastChar === " " ? "1.5px solid #B5FFF0" : `1px solid rgba(44,229,167,0.20)`,
              boxShadow: lastChar === " " ? "0 0 26px rgba(44,229,167,0.85)" : "none",
            }}
          />
        </div>
        {/* Subtle trackpad */}
        <div
          style={{
            margin: "12px auto 0",
            width: 300,
            height: 118,
            borderRadius: 12,
            border: "1px solid rgba(44,229,167,0.18)",
            background: "rgba(5,16,13,0.65)",
          }}
        />
      </div>

      {/* Enter-fade hint */}
      <div
        style={{
          position: "absolute",
          bottom: 24,
          left: 0,
          right: 0,
          textAlign: "center",
          fontFamily: fonts.mono,
          fontSize: 13,
          letterSpacing: "0.14em",
          color: C.textDim,
          opacity: interpolate(frame, [10, 28, sec(3.8), sec(4.5)], [0, 0.85, 0.85, 0], clamp),
        }}
      >
        TYPING IN PLAIN ENGLISH OR ROMAN URDU
      </div>

      {/* Gentle zoom pulse on click */}
      {sendClick > 0 && (
        <AbsoluteFill
          style={{
            background: "radial-gradient(circle at 65% 42%, rgba(64,240,220,0.22), transparent 60%)",
            opacity: 1 - sendClick,
            pointerEvents: "none",
          }}
        />
      )}
      <span style={{ display: "none" }}>{fps}</span>
    </AbsoluteFill>
  );
};

// ================================================================ Scene 4: Agent Workflow + Reasoning Graph + Case Assessment (14.0 -> 27.3s)
const WORKFLOW_STEPS = [
  { title: "Understanding your query", sub: "Intent: dishonoured cheque recovery", time: "0.8s" },
  { title: "Classifying the matter", sub: "Criminal · Cheque bounce · Punjab", time: "0.9s" },
  { title: "Searching Pakistani statutes", sub: "Chroma RAG · PPC 1860 §489-F", time: "1.2s" },
  { title: "Verifying claims vs. sources", sub: "Automated evidence check", time: "1.1s" },
  { title: "Matching qualified lawyers", sub: "Criminal & debt recovery in Lahore", time: "1.3s" },
];

const GRAPH_NODES = [
  { id: "q", label: "Your query", x: 105, y: 185 },
  { id: "safe", label: "Safety check", x: 255, y: 85 },
  { id: "cls", label: "Classify", x: 255, y: 280 },
  { id: "rag", label: "Chroma RAG", x: 425, y: 120 },
  { id: "ppc", label: "PPC §489-F", x: 425, y: 250 },
  { id: "chk", label: "Claim check", x: 595, y: 185 },
  { id: "mat", label: "Lawyer match", x: 745, y: 185 },
];
const GRAPH_EDGES = [
  [0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 5], [5, 6], [1, 4], [2, 3],
];

const WorkflowScene: React.FC = () => {
  const frame = useCurrentFrame(); // 0 .. sec(13.3)
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: spr });
  const pct = Math.round(interpolate(frame, [20, sec(8.0)], [0, 100], clamp));
  const completedSteps = Math.floor(interpolate(frame, [20, sec(8.0)], [0, 5], clamp));
  const showAssess = frame >= sec(8.7);
  const scanX = interpolate(frame, [sec(8.7), sec(9.45)], [-40, 1040], { easing: snap, ...clamp });
  const assessOp = interpolate(frame, [sec(8.7), sec(9.2)], [0, 1], clamp);
  const btnHover = frame >= sec(11.3);
  const outOp = interpolate(frame, [sec(12.85), sec(13.3)], [1, 0], clamp);

  return (
    <AbsoluteFill
      style={{
        background: "radial-gradient(1200px 720px at 30% 40%, #072219 0%, #030B09 75%)",
        opacity: outOp,
      }}
    >
      {/* Top thin navbar */}
      <div
        style={{
          position: "absolute",
          top: 26,
          left: 48,
          right: 48,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <RealLogo size={36} glow={0.8} />
          <span style={{ fontFamily: fonts.sans, fontSize: 22, fontWeight: 700, color: C.text }}>
            Attorney<span style={{ color: C.neon }}>.AI</span>
          </span>
          <span
            style={{
              marginLeft: 14,
              padding: "5px 14px",
              borderRadius: 999,
              border: `1px solid ${C.border}`,
              background: "rgba(44,229,167,0.08)",
              fontFamily: fonts.mono,
              fontSize: 12,
              color: C.neon,
            }}
          >
            ● LangGraph Agent Running
          </span>
        </div>

        {/* User query pill */}
        <div
          style={{
            padding: "10px 20px",
            borderRadius: 12,
            background: "rgba(10,38,30,0.85)",
            border: `1px solid ${C.border}`,
            fontFamily: fonts.sans,
            fontSize: 14,
            color: C.text,
            maxWidth: 620,
          }}
        >
          “Someone gave me a cheque that bounced in Lahore. Which law applies?”
        </div>
      </div>

      {/* Main 2-column grid */}
      <div
        style={{
          position: "absolute",
          top: 108,
          left: 58,
          right: 58,
          bottom: 54,
          display: "grid",
          gridTemplateColumns: "1fr 1.15fr",
          gap: 30,
          transform: `translateY(${interpolate(enter, [0, 1], [32, 0])}px)`,
        }}
      >
        {/* LEFT: Agent Workflow */}
        <div
          style={{
            borderRadius: 24,
            background: C.surface,
            border: `1px solid ${C.border}`,
            padding: "30px 32px",
            display: "flex",
            flexDirection: "column",
            gap: 18,
            boxShadow: "0 30px 70px -28px rgba(0,0,0,0.8)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontFamily: fonts.sans, fontSize: 26, fontWeight: 700, color: C.text }}>
              Agent workflow
            </div>
            <div style={{ fontFamily: fonts.mono, fontSize: 14, color: C.neon }}>
              {completedSteps} / 5 complete
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 6 }}>
            {WORKFLOW_STEPS.map((st, i) => {
              const done = i < completedSteps;
              const active = i === completedSteps && completedSteps < 5;
              return (
                <div
                  key={st.title}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 16,
                    padding: "16px 20px",
                    borderRadius: 16,
                    background: done
                      ? "rgba(44,229,167,0.10)"
                      : active
                        ? "rgba(64,240,220,0.08)"
                        : "rgba(5,18,14,0.65)",
                    border: done
                      ? `1px solid ${C.borderBright}`
                      : active
                        ? `1px solid ${C.cyan}`
                        : `1px solid rgba(44,229,167,0.10)`,
                    boxShadow: active ? "0 0 28px -8px rgba(64,240,220,0.45)" : "none",
                  }}
                >
                  <div
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: "50%",
                      background: done ? C.neon : active ? "rgba(64,240,220,0.22)" : "rgba(255,255,255,0.06)",
                      border: done || active ? `1.5px solid ${C.cyan}` : "1px solid rgba(255,255,255,0.16)",
                      color: done ? "#03120E" : C.cyan,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 14,
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    {done ? "✓" : active ? "•" : ""}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div
                      style={{
                        fontFamily: fonts.sans,
                        fontSize: 19,
                        fontWeight: 600,
                        color: done || active ? C.text : C.textDim,
                      }}
                    >
                      {st.title}
                    </div>
                    <div style={{ fontFamily: fonts.mono, fontSize: 12.5, color: done ? C.cyan : C.textDim, marginTop: 3 }}>
                      {st.sub}
                    </div>
                  </div>
                  <div style={{ fontFamily: fonts.mono, fontSize: 12, color: done ? C.neon : C.textDim }}>
                    {done ? st.time : active ? "working..." : ""}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Reasoning Graph (phase 1) -> Case Assessment Card (phase 2) */}
        <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 24 }}>
          {/* Reasoning Graph card */}
          <div
            style={{
              flex: 1.2,
              borderRadius: 24,
              background: C.surface,
              border: `1px solid ${C.border}`,
              padding: "26px 30px",
              opacity: showAssess ? 0.25 : 1,
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontFamily: fonts.sans, fontSize: 22, fontWeight: 700, color: C.text }}>
                Reasoning graph
              </div>
              <div style={{ fontFamily: fonts.mono, fontSize: 12, color: C.neon }}>● Live pipeline</div>
            </div>

            <svg width="860" height="360" viewBox="0 0 860 360" style={{ width: "100%", height: "86%" }}>
              {GRAPH_EDGES.map(([a, b], i) => {
                const na = GRAPH_NODES[a];
                const nb = GRAPH_NODES[b];
                const lit = pct >= (i / GRAPH_EDGES.length) * 90 + 6;
                return (
                  <g key={i}>
                    <line
                      x1={na.x}
                      y1={na.y}
                      x2={nb.x}
                      y2={nb.y}
                      stroke={lit ? C.neon : "rgba(44,229,167,0.14)"}
                      strokeWidth={lit ? 2.5 : 1.5}
                      strokeOpacity={lit ? 0.85 : 0.45}
                    />
                  </g>
                );
              })}
              {GRAPH_NODES.map((n, i) => {
                const lit = pct >= (i / GRAPH_NODES.length) * 92;
                return (
                  <g key={n.id}>
                    {lit && <circle cx={n.x} cy={n.y} r="30" fill="rgba(44,229,167,0.16)" />}
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r="14"
                      fill={lit ? C.cyan : "#072119"}
                      stroke={lit ? "#C2FFF2" : C.border}
                      strokeWidth="2.5"
                    />
                    <text
                      x={n.x}
                      y={n.id === "safe" || n.id === "rag" ? n.y - 26 : n.y + 38}
                      textAnchor="middle"
                      fill={lit ? C.text : C.textDim}
                      fontSize="15"
                      fontFamily={fonts.mono}
                    >
                      {n.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Bottom radial progress gauge + summary strip */}
          <div
            style={{
              height: 230,
              borderRadius: 24,
              background: C.surface,
              border: `1px solid ${C.border}`,
              padding: "24px 36px",
              display: "flex",
              alignItems: "center",
              gap: 38,
              opacity: showAssess ? 0.15 : 1,
            }}
          >
            {/* Radial gauge */}
            <svg width="160" height="160" viewBox="0 0 160 160">
              <circle cx="80" cy="80" r="64" fill="none" stroke="rgba(44,229,167,0.14)" strokeWidth="10" />
              <circle
                cx="80"
                cy="80"
                r="64"
                fill="none"
                stroke={C.neon}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${2 * Math.PI * 64}`}
                strokeDashoffset={`${2 * Math.PI * 64 * (1 - pct / 100)}`}
                transform="rotate(-90 80 80)"
              />
              <text x="80" y="84" textAnchor="middle" fill={C.text} fontSize="34" fontWeight="700" fontFamily={fonts.sans}>
                {pct}%
              </text>
              <text x="80" y="106" textAnchor="middle" fill={C.textMuted} fontSize="13" fontFamily={fonts.mono}>
                analyzed
              </text>
            </svg>

            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
              {[
                ["Pipeline stage", `${completedSteps} of 5 verified`],
                ["Grounding check", "Chroma Pakistani Law RAG"],
                ["Safety policy", "Low confidence → says so"],
              ].map(([k, v]) => (
                <div key={k} style={{ display: "flex", justifyContent: "space-between", borderBottom: `1px solid rgba(44,229,167,0.12)`, paddingBottom: 10 }}>
                  <span style={{ fontFamily: fonts.sans, fontSize: 17, color: C.textMuted }}>{k}</span>
                  <span style={{ fontFamily: fonts.mono, fontSize: 16, color: C.cyan }}>{v}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Case Assessment overlay morph (with luminous sweep) */}
          {showAssess && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                borderRadius: 24,
                background: "linear-gradient(160deg, rgba(6,28,22,0.97), rgba(4,16,13,0.98))",
                border: `2px solid ${C.borderBright}`,
                boxShadow: "0 0 80px -22px rgba(44,229,167,0.5)",
                padding: "46px 50px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: assessOp,
                overflow: "hidden",
              }}
            >
              {/* Luminous vertical laser scan */}
              {frame < sec(9.6) && (
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: scanX,
                    width: 4,
                    background: C.cyan,
                    boxShadow: "0 0 36px 8px rgba(64,240,220,0.7)",
                  }}
                />
              )}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ fontFamily: fonts.sans, fontSize: 34, fontWeight: 700, color: C.text }}>
                  Case assessment
                </div>
                <span
                  style={{
                    padding: "7px 18px",
                    borderRadius: 999,
                    background: "rgba(44,229,167,0.18)",
                    border: `1px solid ${C.neon}`,
                    fontFamily: fonts.mono,
                    fontSize: 14,
                    color: C.cyan,
                  }}
                >
                  Ready
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
                {[
                  ["MATTER", "Criminal · Dishonoured cheque (bounce)"],
                  ["APPLICABLE LAW", "Pakistan Penal Code (PPC) 1860 — Section 489-F"],
                  ["SUGGESTED FIRST STEP", "Preserve bank return slip & consult a criminal / recovery lawyer"],
                ].map(([label, val]) => (
                  <div key={label} style={{ borderBottom: `1px solid rgba(44,229,167,0.14)`, paddingBottom: 18 }}>
                    <div style={{ fontFamily: fonts.mono, fontSize: 12, letterSpacing: "0.14em", color: C.neon, marginBottom: 6 }}>
                      {label}
                    </div>
                    <div style={{ fontFamily: fonts.sans, fontSize: 25, fontWeight: 600, color: C.text }}>
                      {val}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <div style={{ fontFamily: fonts.sans, fontSize: 14, color: C.textDim, marginBottom: 16 }}>
                  AI legal information only — not legal advice. Always consult a licensed lawyer.
                </div>
                <div
                  style={{
                    width: "100%",
                    padding: "20px 28px",
                    borderRadius: 16,
                    background: `linear-gradient(90deg, ${C.neon}, ${C.cyan})`,
                    color: "#03130F",
                    fontFamily: fonts.sans,
                    fontSize: 24,
                    fontWeight: 800,
                    textAlign: "center",
                    boxShadow: btnHover ? "0 0 46px rgba(64,240,220,0.85)" : "0 0 26px rgba(44,229,167,0.45)",
                    transform: btnHover ? "scale(0.98)" : "scale(1)",
                  }}
                >
                  Find matching lawyers →
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ================================================================ Scene 5: Real Human + Smart Lawyer Matching (27.3 -> 41.3s)
const LAWYERS = [
  { initials: "TM", name: "Adv. Tariq Mehmood", spec: "Criminal · Cheque bounce (489-F)", meta: "Lahore · Urdu & English", score: 95, best: true },
  { initials: "SK", name: "Adv. Sadia Kanwal", spec: "Civil & Debt Recovery", meta: "Punjab · Consultation available", score: 89, best: false },
  { initials: "IH", name: "Adv. Imran Haider", spec: "Criminal & Litigation", meta: "Lahore · Verified profile", score: 84, best: false },
];

const HumanMatchingScene: React.FC = () => {
  const frame = useCurrentFrame(); // 0 .. sec(14.0)
  const { fps } = useVideoConfig();

  const orbPulse = 1 + 0.08 * Math.sin((frame / fps) * 4);
  const confirmed = frame >= sec(9.0);
  const outOp = interpolate(frame, [sec(13.55), sec(14.0)], [1, 0], clamp);

  return (
    <AbsoluteFill style={{ background: C.bgDeep, opacity: outOp }}>
      {/* LEFT HALF: REAL HUMAN (photorealistic studio portrait + REAL logo on laptop lid!) */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: "50%",
          height: "100%",
          overflow: "hidden",
          borderRight: `2px solid ${C.borderBright}`,
          boxShadow: "18px 0 60px -20px rgba(44,229,167,0.32)",
        }}
      >
        <Img
          src={staticFile("human/client-closeup.jpg")}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "50% 30%",
            transform: `scale(${interpolate(frame, [0, sec(14)], [1.06, 1.12], clamp)})`,
          }}
        />
        {/* Moody emerald cinematic tint blend */}
        <AbsoluteFill
          style={{
            background:
              "linear-gradient(180deg, rgba(4,18,14,0.22) 0%, rgba(4,18,14,0.08) 55%, rgba(4,18,14,0.52) 100%)",
          }}
        />
        {/* USER'S REAL LOGO glowing softly on the blank matte laptop lid */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "83%",
            transform: "translate(-50%, -50%)",
            opacity: 0.9,
          }}
        >
          <RealLogo size={58} glow={0.9} />
        </div>
        {/* Subtle bottom pill caption */}
        <div
          style={{
            position: "absolute",
            bottom: 32,
            left: 34,
            padding: "8px 18px",
            borderRadius: 999,
            background: "rgba(3,12,9,0.78)",
            border: `1px solid ${C.borderBright}`,
            fontFamily: fonts.mono,
            fontSize: 13,
            color: C.cyan,
          }}
        >
          ● Verified match · Lahore
        </div>
      </div>

      {/* RIGHT HALF: Pulsing AI Orb + Matched Lawyer Cards */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: 0,
          width: "50%",
          height: "100%",
          background: "radial-gradient(620px 620px at 50% 24%, rgba(28,175,130,0.24), #030B09 72%)",
          padding: "42px 58px",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <RealLogo size={26} glow={0.6} />
            <span style={{ fontFamily: fonts.sans, fontSize: 19, fontWeight: 700, color: C.text }}>
              Smart Lawyer Matching
            </span>
          </div>
          <span style={{ fontFamily: fonts.mono, fontSize: 12, color: C.neon }}>● Live match</span>
        </div>

        {/* Glowing AI core orb */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 12, marginBottom: 24 }}>
          <div
            style={{
              width: 112,
              height: 112,
              borderRadius: "50%",
              background: "radial-gradient(circle at 38% 34%, #B5FFF0 0%, #2CE5A7 42%, rgba(7,68,52,0.2) 80%)",
              boxShadow: "0 0 65px rgba(44,229,167,0.68)",
              transform: `scale(${orbPulse})`,
              marginBottom: 16,
            }}
          />
          <div style={{ fontFamily: fonts.mono, fontSize: 13, color: C.neon, marginBottom: 6 }}>
            Attorney.AI Agent
          </div>
          <div style={{ fontFamily: fonts.sans, fontSize: 22, fontWeight: 600, color: C.text }}>
            I found 3 matching lawyers for your case.
          </div>
        </div>

        {/* Lawyer cards */}
        <div style={{ display: "flex", flexDirection: "column", gap: 15 }}>
          {LAWYERS.map((lw, i) => {
            const p = spring({ frame: frame - (sec(2.8) + i * 16), fps, config: spr });
            return (
              <div
                key={lw.name}
                style={{
                  padding: "18px 22px",
                  borderRadius: 18,
                  background: lw.best ? "rgba(10,44,34,0.92)" : "rgba(6,22,18,0.88)",
                  border: lw.best ? `2px solid ${C.neon}` : `1px solid ${C.border}`,
                  boxShadow: lw.best ? "0 0 36px -10px rgba(44,229,167,0.45)" : "none",
                  display: "flex",
                  alignItems: "center",
                  gap: 16,
                  opacity: interpolate(p, [0, 0.4, 1], [0, 1, 1], clamp),
                  transform: `translateY(${interpolate(p, [0, 1], [28, 0])}px)`,
                }}
              >
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    background: lw.best ? "rgba(44,229,167,0.22)" : "rgba(255,255,255,0.06)",
                    border: `1px solid ${C.borderBright}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: fonts.mono,
                    fontSize: 16,
                    fontWeight: 700,
                    color: C.cyan,
                    flexShrink: 0,
                  }}
                >
                  {lw.initials}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ fontFamily: fonts.sans, fontSize: 19, fontWeight: 700, color: C.text }}>
                      {lw.name}
                    </span>
                    {lw.best && (
                      <span
                        style={{
                          padding: "3px 9px",
                          borderRadius: 999,
                          background: C.neon,
                          color: "#03130F",
                          fontFamily: fonts.mono,
                          fontSize: 10,
                          fontWeight: 700,
                        }}
                      >
                        BEST MATCH
                      </span>
                    )}
                  </div>
                  <div style={{ fontFamily: fonts.sans, fontSize: 14, color: C.cyan, marginTop: 2 }}>{lw.spec}</div>
                  <div style={{ fontFamily: fonts.mono, fontSize: 12, color: C.textDim, marginTop: 2 }}>{lw.meta}</div>
                </div>
                {/* Radial match score ring */}
                <svg width="62" height="62" viewBox="0 0 62 62">
                  <circle cx="31" cy="31" r="25" fill="none" stroke="rgba(44,229,167,0.16)" strokeWidth="5" />
                  <circle
                    cx="31"
                    cy="31"
                    r="25"
                    fill="none"
                    stroke={lw.best ? C.cyan : C.neon}
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={`${2 * Math.PI * 25}`}
                    strokeDashoffset={`${2 * Math.PI * 25 * (1 - lw.score / 100)}`}
                    transform="rotate(-90 31 31)"
                  />
                  <text x="31" y="36" textAnchor="middle" fill={C.text} fontSize="14" fontWeight="700" fontFamily={fonts.mono}>
                    {lw.score}%
                  </text>
                </svg>
              </div>
            );
          })}
        </div>

        {/* CTA / Confirmed button */}
        <div
          style={{
            marginTop: "auto",
            marginBottom: 14,
            padding: "20px 26px",
            borderRadius: 16,
            background: confirmed
              ? "linear-gradient(90deg, #10B981, #2CE5A7)"
              : `linear-gradient(90deg, ${C.neon}, ${C.cyan})`,
            color: "#03130F",
            fontFamily: fonts.sans,
            fontSize: 22,
            fontWeight: 800,
            textAlign: "center",
            boxShadow: confirmed
              ? "0 0 46px rgba(44,229,167,0.75)"
              : "0 0 28px rgba(44,229,167,0.45)",
          }}
        >
          {confirmed
            ? "✓ Consultation confirmed — Today, 4:30 PM"
            : "Book consultation with Adv. Tariq Mehmood"}
        </div>
        <div style={{ fontFamily: fonts.mono, fontSize: 11, color: C.textDim, textAlign: "center" }}>
          Illustrative match results shown for demonstration
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ================================================================ Scene 6: Wide Real Human Office Pull-Back (41.3 -> 52.3s)
const OfficeHeroScene: React.FC = () => {
  const frame = useCurrentFrame(); // 0 .. sec(11.0)
  const { fps } = useVideoConfig();

  const zoom = interpolate(frame, [0, sec(10.5)], [1.16, 1.0], { easing: smooth, ...clamp });
  const outOp = interpolate(frame, [sec(10.5), sec(11.0)], [1, 0], clamp);

  const pills = [
    { text: "Agentic AI legal guidance", x: 64, y: 268, delay: 14 },
    { text: "Smart lawyer matching", x: 1470, y: 268, delay: 28 },
    { text: "Verified lawyers across Pakistan", x: 64, y: 745, delay: 42 },
    { text: "Private & secure by design", x: 1438, y: 745, delay: 56 },
  ];

  return (
    <AbsoluteFill style={{ background: C.bgDeep, opacity: outOp, overflow: "hidden" }}>
      {/* Scaled camera wrapper so composited laptop logo stays locked to the laptop lid */}
      <AbsoluteFill style={{ transform: `scale(${zoom})`, transformOrigin: "50% 56%" }}>
        <Img
          src={staticFile("human/client-office.jpg")}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
        {/* Subtle dark edge vignette for pill readability */}
        <AbsoluteFill
          style={{
            background:
              "radial-gradient(ellipse 68% 68% at 50% 50%, rgba(4,16,12,0.06) 0%, rgba(3,11,9,0.58) 100%)",
          }}
        />
        {/* USER'S REAL LOGO glowing cleanly on the blank matte laptop lid */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "75.8%",
            transform: "translate(-50%, -50%)",
            opacity: 0.92,
          }}
        >
          <RealLogo size={54} glow={0.95} />
        </div>
      </AbsoluteFill>

      {/* Floating emerald feature pills */}
      {pills.map((p) => {
        const sp = spring({ frame: frame - p.delay, fps, config: spr });
        return (
          <div
            key={p.text}
            style={{
              position: "absolute",
              left: p.x,
              top: p.y,
              padding: "13px 22px",
              borderRadius: 999,
              background: "rgba(4,20,15,0.86)",
              border: `1.5px solid ${C.borderBright}`,
              boxShadow: "0 18px 44px -14px rgba(0,0,0,0.75)",
              display: "flex",
              alignItems: "center",
              gap: 12,
              fontFamily: fonts.sans,
              fontSize: 19,
              fontWeight: 600,
              color: C.text,
              opacity: interpolate(sp, [0, 0.4, 1], [0, 1, 1], clamp),
              transform: `translateY(${interpolate(sp, [0, 1], [20, 0])}px)`,
            }}
          >
            <span
              style={{
                width: 24,
                height: 24,
                borderRadius: "50%",
                background: C.neon,
                color: "#03130F",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 13,
                fontWeight: 800,
              }}
            >
              ✓
            </span>
            {p.text}
          </div>
        );
      })}

      {/* Bottom tagline synchronized with VO */}
      <div
        style={{
          position: "absolute",
          bottom: 58,
          left: 0,
          right: 0,
          display: "flex",
          justifyContent: "center",
          opacity: interpolate(frame, [sec(3.8), sec(4.8)], [0, 1], clamp),
        }}
      >
        <div
          style={{
            padding: "16px 38px",
            borderRadius: 999,
            background: "rgba(3,12,9,0.82)",
            border: `1px solid ${C.borderBright}`,
            fontFamily: fonts.sans,
            fontSize: 32,
            fontWeight: 600,
            color: C.text,
            letterSpacing: "-0.015em",
            boxShadow: "0 20px 55px rgba(0,0,0,0.7)",
          }}
        >
          Experience intelligent legal assistance with{" "}
          <span style={{ color: C.neon, fontWeight: 800 }}>Attorney.AI</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ================================================================ Scene 7: Horizon Logo Outro (52.3 -> 59.0s)
const OutroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoIn = spring({ frame: frame - 6, fps, config: spr });
  const textIn = spring({ frame: frame - 18, fps, config: spr });
  const pillIn = spring({ frame: frame - 32, fps, config: spr });

  return (
    <AbsoluteFill>
      <HorizonGrid intensity={1} />
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          paddingBottom: 38,
          gap: 20,
        }}
      >
        <div
          style={{
            transform: `scale(${interpolate(logoIn, [0, 1], [0.72, 1])})`,
            opacity: interpolate(logoIn, [0, 0.35, 1], [0, 1, 1], clamp),
          }}
        >
          <RealLogo size={156} glow={1.2} />
        </div>

        <div
          style={{
            fontFamily: fonts.sans,
            fontSize: 88,
            fontWeight: 800,
            letterSpacing: "-0.035em",
            color: C.text,
            lineHeight: 1,
            opacity: interpolate(textIn, [0, 0.4, 1], [0, 1, 1], clamp),
            transform: `translateY(${interpolate(textIn, [0, 1], [22, 0])}px)`,
          }}
        >
          Attorney<span style={{ color: C.neon }}>.AI</span>
        </div>

        <div
          style={{
            fontFamily: fonts.sans,
            fontSize: 25,
            color: C.textMuted,
            opacity: interpolate(textIn, [0.25, 1], [0, 1], clamp),
            marginBottom: 14,
          }}
        >
          Intelligent legal help. The right lawyer, matched in minutes.
        </div>

        {/* Glowing URL capsule */}
        <div
          style={{
            padding: "16px 46px",
            borderRadius: 999,
            border: `2px solid ${C.borderBright}`,
            background: "rgba(5,24,18,0.86)",
            boxShadow: "0 0 42px rgba(44,229,167,0.38)",
            fontFamily: fonts.sans,
            fontSize: 30,
            fontWeight: 700,
            color: C.text,
            letterSpacing: "0.02em",
            opacity: interpolate(pillIn, [0, 0.4, 1], [0, 1, 1], clamp),
            transform: `scale(${interpolate(pillIn, [0, 1], [0.92, 1])})`,
          }}
        >
          www.attorneyai.pk
        </div>

        <div
          style={{
            fontFamily: fonts.mono,
            fontSize: 16,
            letterSpacing: "0.14em",
            color: C.neon,
            opacity: interpolate(frame, [46, 68], [0, 0.95], clamp),
          }}
        >
          Start your consultation today →
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ================================================================ Master Composition (59.0s)
export const AttorneyPromoDark: React.FC = () => {
  const frame = useCurrentFrame();
  const sfxVol = interpolate(frame, [0, 18, DARK_PROMO_FRAMES - 45, DARK_PROMO_FRAMES], [0, 0.85, 0.85, 0], clamp);

  return (
    <AbsoluteFill style={{ background: C.bgDeep }}>
      {/* Synced futuristic soundtrack + keyboard typing + chimes + whooshes */}
      <Audio src={staticFile("audio/dark-promo-sfx.wav")} volume={sfxVol} />

      {/* Crisp English voice-over line synced to Scene 6 bottom tagline */}
      <Sequence from={sec(45.2)} durationInFrames={sec(5.5)}>
        <Audio src={staticFile("audio/dark-outro-vo.mp3")} volume={1.0} />
      </Sequence>

      <Sequence from={sec(0)} durationInFrames={sec(4.2)}>
        <IntroScene />
      </Sequence>
      <Sequence from={sec(4.2)} durationInFrames={sec(9.8)}>
        <KeyboardLaptopScene />
      </Sequence>
      <Sequence from={sec(14.0)} durationInFrames={sec(13.3)}>
        <WorkflowScene />
      </Sequence>
      <Sequence from={sec(27.3)} durationInFrames={sec(14.0)}>
        <HumanMatchingScene />
      </Sequence>
      <Sequence from={sec(41.3)} durationInFrames={sec(11.0)}>
        <OfficeHeroScene />
      </Sequence>
      <Sequence from={sec(52.3)} durationInFrames={sec(6.7)}>
        <OutroScene />
      </Sequence>
    </AbsoluteFill>
  );
};
