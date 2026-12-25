import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { evolvePath, getLength, getPointAtLength } from "@remotion/paths";
import { brand, fonts, light } from "../theme";
import { EyebrowPill, GOLD, KineticWords, clamp, snappySpring } from "./motionPrimitives";

type NodeDef = {
  id: string;
  step: string;
  label: string;
  sub: string;
  x: number; // center x on 1920 canvas
  y: number; // center y on 1080 canvas
  accent?: string;
};

// Serpentine 2-row LangGraph pipeline layout (centered symmetrically on 1920x1080)
const NODES: NodeDef[] = [
  { id: "q", step: "01", label: "Question", sub: "English / Roman Urdu", x: 360, y: 415 },
  { id: "safe", step: "02", label: "Safety Check", sub: "Scope & guardrails", x: 660, y: 415 },
  { id: "cls", step: "03", label: "Classify Area", sub: "Criminal · Civil · Family", x: 960, y: 415 },
  { id: "facts", step: "04", label: "Missing Facts", sub: "Ask only what's absent", x: 1260, y: 415 },
  { id: "rag", step: "05", label: "Chroma RAG", sub: "Pakistani statutes", x: 1560, y: 415, accent: brand.emerald },
  { id: "grade", step: "06", label: "Grade Results", sub: "Relevance scoring", x: 450, y: 650 },
  { id: "write", step: "07", label: "Write Answer", sub: "Groq / Ollama LLM", x: 790, y: 650 },
  { id: "check", step: "08", label: "Claim Check", sub: "Verify vs. source text", x: 1130, y: 650, accent: brand.emerald },
  { id: "out", step: "09", label: "Cited Answer", sub: "Exact statute refs", x: 1470, y: 650, accent: GOLD },
];

// Single continuous smooth SVG path connecting 01 -> 05 -> S-curve -> 06 -> 09
const MAIN_PATH =
  "M 360 415 L 1560 415 C 1720 415 1720 532 1560 532 L 450 532 C 290 532 290 650 450 650 L 1470 650";

// Low-confidence safety fallback branch dropping out of Node 08 (Claim Check)
const FALLBACK_PATH = "M 1130 705 L 1130 792 L 1320 792";

export const PipelineScene: React.FC<{ durationFrames: number; lowConfMode?: boolean }> = ({
  durationFrames,
  lowConfMode = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const totalLen = getLength(MAIN_PATH);
  const drawEnd = Math.round(durationFrames * (lowConfMode ? 0.25 : 0.78));
  const pathProgress = interpolate(frame, [10, drawEnd], [0, 1], clamp);
  const evolved = evolvePath(pathProgress, MAIN_PATH);
  const pulsePt = getPointAtLength(MAIN_PATH, pathProgress * totalLen);

  // Fallback branch animates near end of pipeline scene OR immediately in lowConfMode
  const fbStart = lowConfMode ? 8 : Math.round(durationFrames * 0.68);
  const fbProgress = interpolate(frame, [fbStart, fbStart + 28], [0, 1], clamp);
  const fbEvolved = evolvePath(fbProgress, FALLBACK_PATH);

  const nodeW = 228;
  const nodeH = 104;

  return (
    <AbsoluteFill>
      {/* Header */}
      <div
        style={{
          position: "absolute",
          top: 108,
          left: 0,
          right: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
          zIndex: 10,
        }}
      >
        <EyebrowPill label="LangGraph Agentic Pipeline" dotColor={brand.emerald} delay={0} />
        <div
          style={{
            fontFamily: fonts.serif,
            fontSize: 54,
            fontWeight: 600,
            color: brand.deepTeal,
            letterSpacing: "-0.025em",
            textAlign: "center",
          }}
        >
          <KineticWords
            text="Every answer is verified step by step."
            highlight={["verified"]}
            startFrame={4}
            stagger={2.5}
          />
        </div>
      </div>

      {/* SVG glowing path layer */}
      <svg
        width="1920"
        height="1080"
        viewBox="0 0 1920 1080"
        style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      >
        <defs>
          <linearGradient id="pipeGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={brand.emerald} />
            <stop offset="55%" stopColor={brand.turquoise} />
            <stop offset="100%" stopColor={GOLD} />
          </linearGradient>
          <filter id="glowSoft" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="7" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Faint base track */}
        <path
          d={MAIN_PATH}
          fill="none"
          stroke="rgba(26,46,53,0.11)"
          strokeWidth="4"
          strokeDasharray="8 10"
        />

        {/* Animated glowing flow line (double-stroke bloom, much faster than SVG feGaussianBlur) */}
        <path
          d={MAIN_PATH}
          fill="none"
          stroke="url(#pipeGrad)"
          strokeWidth="14"
          strokeLinecap="round"
          strokeOpacity="0.22"
          {...evolved}
        />
        <path
          d={MAIN_PATH}
          fill="none"
          stroke="url(#pipeGrad)"
          strokeWidth="5"
          strokeLinecap="round"
          {...evolved}
        />

        {/* Traveling photon pulse */}
        {pulsePt && pathProgress > 0.01 && pathProgress < 0.99 && (
          <g transform={`translate(${pulsePt.x}, ${pulsePt.y})`}>
            <circle r="18" fill="rgba(64,240,220,0.35)" />
            <circle r="8" fill={brand.emerald} stroke="#FFFFFF" strokeWidth="3" />
          </g>
        )}

        {/* Low-confidence safety branch */}
        <path
          d={FALLBACK_PATH}
          fill="none"
          stroke="rgba(201,162,75,0.28)"
          strokeWidth="3"
          strokeDasharray="6 6"
        />
        <path
          d={FALLBACK_PATH}
          fill="none"
          stroke={GOLD}
          strokeWidth="4"
          strokeLinecap="round"
          {...fbEvolved}
        />
      </svg>

      {/* Node cards */}
      {NODES.map((node, i) => {
        // Approximate activation progress along path for each node
        const threshold = i < 5 ? (i / 4) * 0.42 : 0.56 + ((i - 5) / 3) * 0.40;
        const active = pathProgress >= threshold - 0.02;
        const actFrame = lowConfMode ? 0 : 10 + Math.round(threshold * (drawEnd - 10));
        const pop = spring({ frame: frame - Math.max(0, actFrame - 4), fps, config: snappySpring });
        const enter = spring({ frame: frame - (4 + i * 2.5), fps, config: snappySpring });
        const accent = node.accent ?? brand.emerald;

        return (
          <div
            key={node.id}
            style={{
              position: "absolute",
              left: node.x - nodeW / 2,
              top: node.y - nodeH / 2,
              width: nodeW,
              height: nodeH,
              borderRadius: 20,
              padding: "16px 18px",
              background: active ? "rgba(255,255,255,0.96)" : "rgba(255,255,255,0.86)",
              border: active ? `2px solid ${accent}` : "1px solid rgba(26,46,53,0.11)",
              boxShadow: active
                ? `0 22px 46px -18px ${accent}52, 0 0 0 4px ${accent}16`
                : "0 12px 26px -16px rgba(15,28,34,0.16)",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: 6,
              transform: `translateY(${interpolate(enter, [0, 1], [26, 0])}px) scale(${active ? interpolate(pop, [0, 1], [0.95, 1.03]) : 0.98})`,
              opacity: interpolate(enter, [0, 0.4, 1], [0, 1, 1], clamp),
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span
                style={{
                  fontFamily: fonts.mono,
                  fontSize: 12,
                  color: active ? accent : light.inkSoft,
                  fontWeight: 500,
                }}
              >
                STEP {node.step}
              </span>
              <span
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: "50%",
                  background: active ? accent : "rgba(26,46,53,0.08)",
                  color: "#FFFFFF",
                  fontSize: 11,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {active ? "✓" : ""}
              </span>
            </div>
            <div
              style={{
                fontFamily: fonts.sans,
                fontSize: 21,
                fontWeight: 600,
                color: brand.deepTeal,
                letterSpacing: "-0.015em",
                lineHeight: 1.1,
              }}
            >
              {node.label}
            </div>
            <div
              style={{
                fontFamily: fonts.sans,
                fontSize: 13.5,
                color: light.inkSoft,
                lineHeight: 1.2,
              }}
            >
              {node.sub}
            </div>
          </div>
        );
      })}

      {/* Low-confidence fallback callout pill */}
      <div
        style={{
          position: "absolute",
          left: 1320,
          top: 752,
          padding: "16px 26px",
          borderRadius: 18,
          background: "linear-gradient(135deg, #FFFDF7, #FAF3DF)",
          border: `2px solid ${GOLD}`,
          boxShadow: "0 20px 44px -18px rgba(201,162,75,0.45)",
          display: "flex",
          alignItems: "center",
          gap: 14,
          opacity: interpolate(fbProgress, [0.3, 1], [0, 1], clamp),
          transform: `translateX(${interpolate(fbProgress, [0.3, 1], [-18, 0], clamp)}px) scale(${interpolate(fbProgress, [0.3, 1], [0.95, 1], clamp)})`,
        }}
      >
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: "50%",
            background: GOLD,
            color: "#FFFFFF",
            fontWeight: 800,
            fontSize: 18,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          !
        </div>
        <div>
          <div style={{ fontFamily: fonts.sans, fontSize: 17, fontWeight: 700, color: brand.deepTeal }}>
            Low confidence? It says so.
          </div>
          <div style={{ fontFamily: fonts.sans, fontSize: 13.5, color: light.inkSoft }}>
            Never guesses or fabricates citations
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
