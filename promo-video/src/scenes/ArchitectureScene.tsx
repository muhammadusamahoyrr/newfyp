import React from "react";
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from "remotion";
import { script } from "../config/subtitles";
import { ARCH_FRAMES, TITLE_FRAMES, stepOf } from "../config/timeline";
import { SectionTitle } from "../components/SectionTitle";
import { Subtitles, VoiceOver } from "../components/Narration";
import { getLength, getPointAtLength } from "@remotion/paths";
import { brand, ease, fonts, light } from "../theme";

/**
 * The agent graphs exactly as wired in backend/app/ai/graph/supervisor.py
 * (build_graph and build_intake_graph). Node names are the code's nodes,
 * written for people. No accuracy figures: none are claimed.
 *
 * Times (seconds) are from the start of the scene.
 */

type Node = { id: string; x: number; y: number; title: string; sub: string; at: number; kind?: "io" };
type Edge = {
  from: string;
  to: string;
  at: number;
  kind?: "loop" | "branch";
  label?: string;
  /** Explicit label position [x, y, anchor] when the mid-point would sit on a node. */
  labelAt?: [number, number, "start" | "middle" | "end"];
  path?: string;
};

const NW = 236;
const NH = 78;

const NODES: Node[] = [
  { id: "q", x: 150, y: 300, title: "User question", sub: "English · Urdu · Roman Urdu", at: 2.2, kind: "io" },
  { id: "gate", x: 430, y: 300, title: "Gatekeeper", sub: "blocks prompt injection", at: 2.8 },
  { id: "cls", x: 720, y: 300, title: "Classifier", sub: "routes to a law collection", at: 3.6 },
  { id: "tri", x: 1010, y: 300, title: "Triage", sub: "legal intent check", at: 4.4 },
  { id: "clar", x: 1155, y: 140, title: "Clarification", sub: "pauses to ask the user", at: 7.4 },
  { id: "gap", x: 1300, y: 300, title: "Fact gap", sub: "finds missing facts", at: 8.2 },
  { id: "cache", x: 1600, y: 300, title: "Semantic cache", sub: "reuses past answers", at: 9.2 },
  { id: "tools", x: 1600, y: 560, title: "Legal tools", sub: "deterministic engines", at: 12.4 },
  { id: "ret", x: 1300, y: 560, title: "Retrieval", sub: "Pakistani legal corpus", at: 13.2 },
  { id: "grade", x: 1010, y: 560, title: "Retrieval grader", sub: "scores the evidence", at: 14 },
  { id: "dec", x: 720, y: 560, title: "Decision", sub: "answer, retry or stop", at: 14.8 },
  { id: "gen", x: 430, y: 560, title: "Generation", sub: "drafts a cited answer", at: 18.8 },
  { id: "hal", x: 430, y: 800, title: "Hallucination check", sub: "claims vs. sources", at: 19.8 },
  { id: "fin", x: 900, y: 800, title: "Finalizer", sub: "formats, links sources", at: 21 },
  { id: "ans", x: 1340, y: 800, title: "Cited answer", sub: "shown to the user", at: 21.8, kind: "io" },
];

const EDGES: Edge[] = [
  { from: "q", to: "gate", at: 2.7 },
  { from: "gate", to: "cls", at: 3.4 },
  { from: "cls", to: "tri", at: 4.2 },
  { from: "tri", to: "clar", at: 7.2, kind: "branch" },
  { from: "clar", to: "gap", at: 7.9, kind: "branch" },
  { from: "tri", to: "gap", at: 8 },
  { from: "gap", to: "cache", at: 9 },
  { from: "cache", to: "tools", at: 12.2, label: "miss" },
  { from: "tools", to: "ret", at: 13 },
  { from: "ret", to: "grade", at: 13.8 },
  { from: "grade", to: "dec", at: 14.6 },
  {
    from: "dec",
    to: "ret",
    at: 16,
    kind: "loop",
    label: "weak evidence: search again",
    path: "M 720 521 C 760 430, 1260 430, 1300 521",
  },
  { from: "dec", to: "gen", at: 18.6 },
  { from: "gen", to: "hal", at: 19.6 },
  {
    from: "hal",
    to: "gen",
    at: 20.4,
    kind: "loop",
    label: "unsupported: rewrite",
    labelAt: [222, 735, "end"],
    path: "M 312 800 C 210 760, 210 600, 312 560",
  },
  { from: "hal", to: "fin", at: 20.8 },
  { from: "fin", to: "ans", at: 21.6 },
  {
    from: "cache",
    to: "fin",
    at: 10,
    kind: "branch",
    label: "cache hit",
    labelAt: [1700, 672, "middle"],
    path: "M 1718 300 C 1840 300, 1840 690, 1600 690 L 1060 690 C 960 690, 900 720, 900 761",
  },
];

const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));

/** Straight connector between node borders (horizontal or vertical neighbours). */
const autoPath = (a: Node, b: Node) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const sx = a.x + Math.sign(dx) * (NW / 2);
    const ex = b.x - Math.sign(dx) * (NW / 2);
    if (dy === 0) return `M ${sx} ${a.y} L ${ex} ${b.y}`;
    return `M ${sx} ${a.y} C ${sx + dx * 0.4} ${a.y}, ${ex - dx * 0.4} ${b.y}, ${ex} ${b.y}`;
  }
  const sy = a.y + Math.sign(dy) * (NH / 2);
  const ey = b.y - Math.sign(dy) * (NH / 2);
  return `M ${a.x} ${sy} L ${b.x} ${ey}`;
};

const EdgeView: React.FC<{ e: Edge; t: number }> = ({ e, t }) => {
  const d = e.path ?? autoPath(byId[e.from], byId[e.to]);
  const p = interpolate(t, [e.at, e.at + 0.6], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  if (p <= 0) return null;
  const dashed = e.kind === "branch";
  const color = e.kind === "loop" ? brand.emerald : light.ink;
  const id = `${e.from}-${e.to}`;
  // the travelling "token" runs once along the edge right after it draws
  const tokenP = interpolate(t, [e.at + 0.4, e.at + 1.3], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <g>
      <path
        id={id}
        d={d}
        fill="none"
        stroke={color}
        strokeOpacity={e.kind === "loop" ? 0.95 : 0.55}
        strokeWidth={e.kind === "loop" ? 2.5 : 2}
        pathLength={1}
        strokeDasharray={dashed ? "0.012 0.01" : "1"}
        strokeDashoffset={dashed ? 0 : 1 - p}
        opacity={dashed ? p : 1}
        markerEnd={p > 0.95 ? `url(#arrow-${e.kind === "loop" ? "em" : "ink"})` : undefined}
      />
      {tokenP > 0 && tokenP < 1 ? <Token d={d} p={tokenP} /> : null}
      {e.label ? <EdgeLabel d={d} text={e.label} o={p} loop={e.kind === "loop"} at={e.labelAt} /> : null}
    </g>
  );
};

/** Frame-driven dot along the edge (SMIL animation would not follow Remotion's clock). */
const Token: React.FC<{ d: string; p: number }> = ({ d, p }) => {
  const pt = getPointAtLength(d, getLength(d) * p);
  if (!pt) return null;
  return <circle cx={pt.x} cy={pt.y} r={6} fill={brand.turquoise} stroke={brand.emerald} strokeWidth={1.5} />;
};

const EdgeLabel: React.FC<{ d: string; text: string; o: number; loop: boolean; at?: Edge["labelAt"] }> = ({ d, text, o, loop, at }) => {
  // label sits at the path's mid-point (computed from its numbers' bounding box)
  const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0);
  const ys = nums.filter((_, i) => i % 2 === 1);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = loop ? Math.min(...ys) + 6 : (Math.min(...ys) + Math.max(...ys)) / 2;
  const [lx, ly, anchor] = at ?? [cx, cy, "middle"];
  return (
    <text
      x={lx}
      y={ly}
      textAnchor={anchor}
      fontFamily={fonts.mono}
      fontSize={17}
      fill={loop ? brand.emerald : light.inkSoft}
      opacity={o}
      style={{ paintOrder: "stroke", stroke: light.bg, strokeWidth: 8 }}
    >
      {text}
    </text>
  );
};

const NodeView: React.FC<{ n: Node; t: number; active: boolean }> = ({ n, t, active }) => {
  const p = interpolate(t, [n.at, n.at + 0.5], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  if (p <= 0) return null;
  const io = n.kind === "io";
  return (
    <div
      style={{
        position: "absolute",
        left: n.x - NW / 2,
        top: n.y - NH / 2,
        width: NW,
        height: NH,
        borderRadius: io ? NH / 2 : 12,
        background: io ? light.ink : active ? "rgba(64,240,220,0.16)" : light.surface,
        border: `1.5px solid ${io ? light.ink : active ? brand.emerald : light.line}`,
        boxShadow: "0 10px 24px -14px rgba(15,28,34,0.35)",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: "0 18px",
        opacity: p,
        transform: `translateY(${(1 - p) * 12}px) scale(${0.96 + p * 0.04})`,
      }}
    >
      <div style={{ fontFamily: fonts.sans, fontWeight: 600, fontSize: 22, color: io ? light.bg : light.ink }}>{n.title}</div>
      <div style={{ fontFamily: fonts.sans, fontSize: 15.5, color: io ? "rgba(247,248,246,0.7)" : light.inkSoft, marginTop: 2 }}>
        {n.sub}
      </div>
    </div>
  );
};

const PHASES = [
  { at: 2, text: "Safety and understanding" },
  { at: 7, text: "Facts before answers" },
  { at: 12, text: "Evidence from Pakistani law" },
  { at: 18.4, text: "Checked before it is shown" },
];

const INTAKE = ["Retrieval", "Retrieval grader", "Evidence gate", "Intake analysis", "Hallucination check", "Finalizer"];

export const ArchitectureScene: React.FC<{ showSubtitles?: boolean }> = ({ showSubtitles = true }) => {
  const frame = useCurrentFrame();
  // The diagram is choreographed on a 30 s clock; after the title card it is played
  // faster so the whole build fits ARCH_FRAMES.
  const real = frame / 30;
  const T0 = TITLE_FRAMES / 30;
  const t = real <= T0 ? real : T0 + (real - T0) * ((30 - T0) / (ARCH_FRAMES / 30 - T0));
  const phase = [...PHASES].reverse().find((p) => t >= p.at);

  // Which node is "live": the most recent one to appear.
  const live = [...NODES].reverse().find((n) => t >= n.at && t < 23.6);

  // At 23.6 s the chat graph steps back and the intake graph draws below it.
  const back = interpolate(t, [23.6, 24.6], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <AbsoluteFill style={{ background: light.bg }}>
      <div style={{ position: "absolute", left: 120, top: 40, fontFamily: fonts.mono, fontSize: 18, letterSpacing: 3, color: brand.emerald }}>
        {stepOf("architecture")} · INSIDE THE AI ENGINE · LANGGRAPH
      </div>
      {phase ? (
        <div
          key={phase.text}
          style={{ position: "absolute", left: 120, top: 72, fontFamily: fonts.serif, fontWeight: 600, fontSize: 44, color: light.ink }}
        >
          {back > 0.5 ? "Case intake: its own evidence-gated graph" : phase.text}
        </div>
      ) : null}

      <AbsoluteFill
        style={{
          transformOrigin: "50% 0%",
          transform: `translateY(${back * 60}px) scale(${1 - back * 0.3})`,
          opacity: 1 - back * 0.55,
        }}
      >
        <AbsoluteFill style={{ top: 90 }}>
          <svg width={1920} height={1000} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
            <defs>
              <marker id="arrow-ink" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={light.ink} fillOpacity={0.6} />
              </marker>
              <marker id="arrow-em" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={brand.emerald} />
              </marker>
            </defs>
            {EDGES.map((e) => (
              <EdgeView key={`${e.from}-${e.to}`} e={e} t={t} />
            ))}
          </svg>
          {NODES.map((n) => (
            <NodeView key={n.id} n={n} t={t} active={live?.id === n.id} />
          ))}
          <div
            style={{
              position: "absolute",
              left: 1155 - 220,
              top: 140 - 82,
              width: 440,
              textAlign: "center",
              fontFamily: fonts.mono,
              fontSize: 15,
              color: brand.emerald,
              opacity: interpolate(t, [8.4, 9], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            }}
          >
            state saved in MongoDB · resumable
          </div>
        </AbsoluteFill>
      </AbsoluteFill>

      {/* Intake graph (build_intake_graph): a straight, gated pipeline. */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 860, display: "flex", justifyContent: "center", gap: 18 }}>
        {INTAKE.map((name, i) => {
          const p = interpolate(t, [24.4 + i * 0.35, 24.9 + i * 0.35], [0, 1], { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          return (
            <React.Fragment key={name}>
              <div
                style={{
                  opacity: p,
                  transform: `translateY(${(1 - p) * 14}px)`,
                  padding: "16px 22px",
                  borderRadius: 12,
                  background: name === "Evidence gate" ? "rgba(64,240,220,0.18)" : light.surface,
                  border: `1.5px solid ${name === "Evidence gate" ? brand.emerald : light.line}`,
                  fontFamily: fonts.sans,
                  fontWeight: 600,
                  fontSize: 22,
                  color: light.ink,
                  boxShadow: "0 10px 24px -14px rgba(15,28,34,0.35)",
                }}
              >
                {name}
              </div>
              {i < INTAKE.length - 1 ? (
                <div style={{ alignSelf: "center", color: brand.emerald, fontSize: 26, opacity: p }}>→</div>
              ) : null}
            </React.Fragment>
          );
        })}
      </div>

      <Sequence durationInFrames={TITLE_FRAMES}>
        <SectionTitle step={stepOf("architecture")} title="Inside the AI engine" kicker="LangGraph" />
      </Sequence>

      <VoiceOver lines={script.architecture} />
      <Subtitles lines={script.architecture} show={showSubtitles} />
    </AbsoluteFill>
  );
};
