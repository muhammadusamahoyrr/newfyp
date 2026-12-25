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
import { music } from "../config/assets";
import { brand, fonts, light } from "../theme";
import {
  BrowserStage3D,
  CaptionPill,
  EyebrowPill,
  GOLD,
  GlassCard,
  KineticWords,
  LovioBackdrop,
  TopHUD,
  clamp,
  smoothEase,
  snapEase,
  snappySpring,
  softSpring,
} from "./motionPrimitives";
import { PipelineScene } from "./PipelineScene";
import voice from "./voice.generated.json";

const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);
type LineId = keyof typeof voice.lines;
const V = voice.lines;

const CHAPTERS = ["Problem", "Overview", "Clients", "Lawyers", "Admin", "AI Pipeline", "Stack", "Limits"];

const LEAD = 0.28; // seconds after scene start before VO speaks
const TAIL = 0.45; // clean breathing room after VO finishes
const need = (id: LineId, minSec: number) => Math.max(minSec, LEAD + V[id].dur + TAIL);

const SCENE_DEFS: { id: LineId; durSec: number; chapter: number }[] = [
  { id: "hook", durSec: need("hook", 7.0), chapter: 0 },
  { id: "brand", durSec: need("brand", 6.8), chapter: 1 },
  { id: "intake", durSec: need("intake", 6.5), chapter: 2 },
  { id: "summary", durSec: need("summary", 6.6), chapter: 2 },
  { id: "match", durSec: need("match", 6.4), chapter: 2 },
  { id: "chat", durSec: need("chat", 7.4), chapter: 2 },
  { id: "lawyer", durSec: need("lawyer", 8.8), chapter: 3 },
  { id: "admin", durSec: need("admin", 5.8), chapter: 4 },
  { id: "pipeline", durSec: need("pipeline", 10.2), chapter: 5 },
  { id: "stack", durSec: need("stack", 7.2), chapter: 6 },
  { id: "limits", durSec: need("limits", 7.5), chapter: 7 },
  { id: "outro", durSec: need("outro", 8.6), chapter: 7 },
];

const STARTS: Record<string, number> = {};
const LENS: Record<string, number> = {};
{
  let cursor = 0;
  for (const s of SCENE_DEFS) {
    STARTS[s.id] = sec(cursor);
    LENS[s.id] = sec(s.durSec);
    cursor += s.durSec;
  }
}

export const supervisorTotalFrames = () => SCENE_DEFS.reduce((acc, s) => acc + sec(s.durSec), 0);

// Smooth fade-in/out wrapper for each beat so transitions never pop harshly
const SceneShell: React.FC<{ durationFrames: number; children: React.ReactNode }> = ({
  durationFrames,
  children,
}) => {
  const frame = useCurrentFrame();
  const fadeIn = interpolate(frame, [0, 9], [0, 1], { easing: snapEase, ...clamp });
  const fadeOut = interpolate(frame, [durationFrames - 10, durationFrames], [1, 0], {
    easing: smoothEase,
    ...clamp,
  });
  const op = Math.min(fadeIn, fadeOut);
  const scale = interpolate(frame, [0, 14], [1.018, 1], { easing: snapEase, ...clamp });
  return (
    <AbsoluteFill style={{ opacity: op, transform: `scale(${scale})` }}>{children}</AbsoluteFill>
  );
};

// ================================================================ 1. Hook / Problem
const HookScene: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const promptText = "Someone gave me a cheque that bounced... which law applies?";
  const chars = Math.floor(interpolate(frame, [16, 98], [0, promptText.length], clamp));
  const typed = promptText.slice(0, chars);
  const caretOn = Math.floor(frame / 14) % 2 === 0;

  const pills = [
    { text: "Which Pakistani law applies?", x: 185, y: 270, delay: 22, rot: -4 },
    { text: "What documents do I need?", x: 1330, y: 310, delay: 36, rot: 3.5 },
    { text: "Which lawyer can I trust?", x: 240, y: 720, delay: 50, rot: -2.5 },
    { text: "How much does a case take?", x: 1320, y: 700, delay: 64, rot: 2.5 },
  ];

  const barIn = spring({ frame: frame - 10, fps, config: softSpring });

  return (
    <AbsoluteFill>
      {/* Floating blurred problem pills (Lovio ambient depth) */}
      {pills.map((p) => {
        const sp = spring({ frame: frame - p.delay, fps, config: snappySpring });
        const floatY = Math.sin((frame / fps) * 1.4 + p.delay) * 7;
        return (
          <GlassCard
            key={p.text}
            style={{
              position: "absolute",
              left: p.x,
              top: p.y + floatY,
              padding: "14px 24px",
              borderRadius: 999,
              fontFamily: fonts.sans,
              fontSize: 19,
              fontWeight: 500,
              color: brand.deepTeal,
              opacity: interpolate(sp, [0, 0.5, 1], [0, 0.85, 0.85], clamp),
              transform: `rotate(${p.rot}deg) scale(${interpolate(sp, [0, 1], [0.85, 1])}) translateY(${interpolate(sp, [0, 1], [24, 0])}px)`,
            }}
          >
            <span style={{ color: GOLD, marginRight: 8, fontWeight: 700 }}>?</span>
            {p.text}
          </GlassCard>
        );
      })}

      {/* Center hero typography + typing prompt bar */}
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          paddingBottom: 60,
          gap: 36,
        }}
      >
        <EyebrowPill label="The Problem in Pakistan" dotColor={GOLD} delay={2} />
        <div
          style={{
            fontFamily: fonts.serif,
            fontSize: 70,
            fontWeight: 600,
            lineHeight: 1.08,
            color: brand.deepTeal,
            textAlign: "center",
            maxWidth: 1180,
            letterSpacing: "-0.03em",
          }}
        >
          <KineticWords
            text="Legal help feels confusing and hard to find."
            highlight={["confusing", "hard"]}
            highlightColor={GOLD}
            centered
            startFrame={6}
            stagger={3}
          />
        </div>

        {/* Simulated search/prompt bar */}
        <GlassCard
          accentBorder
          style={{
            width: 880,
            padding: "22px 28px",
            borderRadius: 24,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            transform: `translateY(${interpolate(barIn, [0, 1], [32, 0])}px) scale(${interpolate(barIn, [0, 1], [0.94, 1])})`,
            opacity: interpolate(barIn, [0, 0.4, 1], [0, 1, 1], clamp),
          }}
        >
          <div style={{ fontFamily: fonts.sans, fontSize: 25, color: brand.deepTeal, fontWeight: 500 }}>
            {typed}
            <span
              style={{
                display: "inline-block",
                width: 3,
                height: 26,
                background: brand.emerald,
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
              borderRadius: 14,
              background: brand.deepTeal,
              color: brand.turquoise,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 22,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            →
          </div>
        </GlassCard>

        <div
          style={{
            fontFamily: fonts.sans,
            fontSize: 20,
            color: light.inkSoft,
            opacity: interpolate(frame, [dur - 50, dur - 24], [1, 0.9], clamp),
          }}
        >
          Ordinary citizens shouldn&apos;t have to navigate laws alone.
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ================================================================ 2. Brand Reveal
const BrandScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoIn = spring({ frame: frame - 4, fps, config: { damping: 20, stiffness: 150, mass: 1 } });
  const ringRot = (frame / fps) * 14;
  const subIn = spring({ frame: frame - 26, fps, config: softSpring });

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", paddingBottom: 40 }}>
      {/* Soft orbiting rings behind emblem */}
      <div
        style={{
          position: "absolute",
          width: 430,
          height: 430,
          borderRadius: "50%",
          border: "1.5px solid rgba(7,143,128,0.16)",
          transform: `rotate(${ringRot}deg) scale(${interpolate(logoIn, [0, 1], [0.7, 1])})`,
          opacity: interpolate(logoIn, [0, 0.4, 1], [0, 1, 1], clamp),
        }}
      >
        <span
          style={{
            position: "absolute",
            top: -7,
            left: "50%",
            width: 14,
            height: 14,
            borderRadius: "50%",
            background: brand.turquoise,
            boxShadow: `0 0 18px ${brand.turquoise}`,
          }}
        />
      </div>

      {/* 3D floating brand tile */}
      <GlassCard
        style={{
          width: 138,
          height: 138,
          borderRadius: 36,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 34,
          boxShadow:
            "0 36px 76px -22px rgba(7,143,128,0.34), 0 14px 28px -12px rgba(15,28,34,0.18), inset 0 1px 0 #FFFFFF",
          transform: `perspective(1000px) rotateX(${interpolate(logoIn, [0, 1], [28, 0])}deg) scale(${interpolate(logoIn, [0, 1], [0.65, 1])}) translateY(${Math.sin((frame / fps) * 1.6) * 5}px)`,
          opacity: interpolate(logoIn, [0, 0.3, 1], [0, 1, 1], clamp),
        }}
      >
        <Img
          src={staticFile("brand/logo-mark.png")}
          style={{ width: 82, height: 82, objectFit: "contain" }}
        />
      </GlassCard>

      <div
        style={{
          fontFamily: fonts.serif,
          fontSize: 96,
          fontWeight: 600,
          color: brand.deepTeal,
          letterSpacing: "-0.04em",
          lineHeight: 1.0,
          marginBottom: 20,
        }}
      >
        <KineticWords text="Attorney.AI" startFrame={12} stagger={3} highlight={["Attorney.AI"]} highlightColor={brand.deepTeal} />
      </div>

      <div
        style={{
          fontFamily: fonts.sans,
          fontSize: 30,
          fontWeight: 500,
          color: brand.emerald,
          letterSpacing: "-0.01em",
          marginBottom: 30,
          opacity: interpolate(subIn, [0, 0.4, 1], [0, 1, 1], clamp),
          transform: `translateY(${interpolate(subIn, [0, 1], [18, 0])}px)`,
        }}
      >
        Agentic Legal Assistance &amp; Smart Lawyer Matching
      </div>

      {/* Role split pill */}
      <div
        style={{
          display: "flex",
          gap: 16,
          opacity: interpolate(subIn, [0.3, 1], [0, 1], clamp),
          transform: `translateY(${interpolate(subIn, [0.3, 1], [14, 0], clamp)}px)`,
        }}
      >
        {[
          { label: "AI helps people understand", c: brand.emerald },
          { label: "Lawyers stay in charge", c: GOLD },
        ].map((chip) => (
          <GlassCard
            key={chip.label}
            style={{
              padding: "11px 22px",
              borderRadius: 999,
              display: "flex",
              alignItems: "center",
              gap: 10,
              fontFamily: fonts.sans,
              fontSize: 18,
              fontWeight: 600,
              color: brand.deepTeal,
            }}
          >
            <span style={{ width: 9, height: 9, borderRadius: "50%", background: chip.c }} />
            {chip.label}
          </GlassCard>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// ================================================================ 3. Guided Intake
const IntakeScene: React.FC<{ dur: number }> = ({ dur }) => (
  <AbsoluteFill>
    {/* Left editorial column */}
    <div
      style={{
        position: "absolute",
        left: 88,
        top: 260,
        width: 500,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 22,
        zIndex: 10,
      }}
    >
      <EyebrowPill label="01 · Client Flow" dotColor={brand.emerald} delay={2} />
      <div
        style={{
          fontFamily: fonts.serif,
          fontSize: 56,
          fontWeight: 600,
          lineHeight: 1.08,
          color: brand.deepTeal,
          letterSpacing: "-0.028em",
        }}
      >
        <KineticWords text="Guided intake in simple words." highlight={["Guided", "simple"]} startFrame={6} stagger={2.5} />
      </div>
      <div style={{ fontFamily: fonts.sans, fontSize: 22, lineHeight: 1.5, color: light.inkSoft }}>
        Explain what happened naturally. The AI identifies your matter and asks only for the facts that are missing.
      </div>
    </div>

    {/* Right 3D Browser stage */}
    <div style={{ position: "absolute", left: 625, top: 185 }}>
      <BrowserStage3D
        img="screens/c-intake.png"
        route="/intake"
        width={1205}
        height={678}
        durationFrames={dur}
        focusFrom={{ x: 0.5, y: 0.44, zoom: 1.12 }}
        focusTo={{ x: 0.54, y: 0.48, zoom: 1.24 }}
        tiltFrom={{ rx: 5, ry: -9, rz: 0, s: 0.94 }}
        tiltTo={{ rx: 1, ry: -2, rz: 0, s: 1.0 }}
        ring={[0.476, 0.326, 0.168, 0.082]}
        ringPill="Criminal · Cheque bounce"
        ringDelay={22}
        cursor={{ from: [0.28, 0.62], to: [0.56, 0.37], clickAt: 34 }}
      />
    </div>
  </AbsoluteFill>
);

// ================================================================ 4. Case Summary
const SummaryScene: React.FC<{ dur: number }> = ({ dur }) => (
  <AbsoluteFill>
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: 100,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 14,
        zIndex: 10,
      }}
    >
      <EyebrowPill label="02 · Structured Case & Laws" dotColor={GOLD} delay={0} />
      <div
        style={{
          fontFamily: fonts.serif,
          fontSize: 52,
          fontWeight: 600,
          color: brand.deepTeal,
          letterSpacing: "-0.025em",
        }}
      >
        <KineticWords text="Story turned into relevant Pakistani laws." highlight={["Pakistani", "laws."]} startFrame={4} stagger={2.5} />
      </div>
    </div>

    <div style={{ position: "absolute", left: 370, top: 274 }}>
      <BrowserStage3D
        img="screens/c-case.png"
        route="/intake/summary"
        width={1180}
        height={664}
        durationFrames={dur}
        focusFrom={{ x: 0.46, y: 0.42, zoom: 1.15 }}
        focusTo={{ x: 0.36, y: 0.72, zoom: 1.48 }}
        tiltFrom={{ rx: 6, ry: 4, s: 0.94 }}
        tiltTo={{ rx: 1, ry: 0, s: 1.0 }}
        ring={[0.145, 0.805, 0.25, 0.085]}
        ringPill="PPC 1860 · Section 489-F"
        ringDelay={34}
      />
    </div>
  </AbsoluteFill>
);

// ================================================================ 5. Lawyer Matching
const MatchScene: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const split = Math.round(dur * 0.62);
  const showBook = frame >= split;
  const bookOp = interpolate(frame, [split - 10, split + 10], [0, 1], clamp);

  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          left: 88,
          top: 260,
          width: 470,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 22,
          zIndex: 10,
        }}
      >
        <EyebrowPill label="03 · Smart Matching" dotColor={brand.emerald} delay={0} />
        <div
          style={{
            fontFamily: fonts.serif,
            fontSize: 54,
            fontWeight: 600,
            lineHeight: 1.08,
            color: brand.deepTeal,
            letterSpacing: "-0.028em",
          }}
        >
          <KineticWords
            text="Right lawyer by case type & location."
            highlight={["Right", "lawyer"]}
            startFrame={4}
            stagger={2.5}
          />
        </div>
        <div style={{ fontFamily: fonts.sans, fontSize: 22, lineHeight: 1.5, color: light.inkSoft }}>
          Matched to Criminal / Cheque bounce specialists — compare profiles and book a consultation instantly.
        </div>
      </div>

      {/* Match screen */}
      <div
        style={{
          position: "absolute",
          left: 605,
          top: 190,
          opacity: 1 - bookOp * 0.9,
          transform: `translateX(${-bookOp * 40}px)`,
        }}
      >
        <BrowserStage3D
          img="screens/c-match.png"
          route="/lawyers"
          width={1220}
          height={686}
          durationFrames={dur}
          focusFrom={{ x: 0.56, y: 0.34, zoom: 1.12 }}
          focusTo={{ x: 0.72, y: 0.25, zoom: 1.38 }}
          tiltFrom={{ rx: 5, ry: -8, s: 0.94 }}
          tiltTo={{ rx: 1, ry: -2, s: 1.0 }}
          ring={[0.61, 0.135, 0.36, 0.175]}
          ringPill="AI-Recommended Match"
          ringDelay={18}
          cursor={{ from: [0.46, 0.55], to: [0.66, 0.27], clickAt: Math.round(split * 0.65) }}
        />
      </div>

      {/* Booking modal morph */}
      {showBook && (
        <div style={{ position: "absolute", left: 605, top: 190, opacity: bookOp }}>
          <BrowserStage3D
            img="screens/c-book.png"
            route="/lawyers/book"
            width={1220}
            height={686}
            durationFrames={dur - split}
            focusFrom={{ x: 0.5, y: 0.5, zoom: 1.08 }}
            focusTo={{ x: 0.5, y: 0.48, zoom: 1.18 }}
            tiltFrom={{ rx: 4, ry: -5, s: 0.96 }}
            tiltTo={{ rx: 1, ry: 0, s: 1.0 }}
          />
        </div>
      )}
    </AbsoluteFill>
  );
};

// ================================================================ 6. Chat + Simple Docs
const ChatDocsScene: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const leftIn = spring({ frame: frame - 2, fps, config: softSpring });
  const rightIn = spring({ frame: frame - 18, fps, config: softSpring });
  const shift = interpolate(frame, [dur * 0.45, dur * 0.58], [0, 1], { easing: smoothEase, ...clamp });

  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          top: 96,
          left: 0,
          right: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 14,
        }}
      >
        <EyebrowPill label="04 · Bilingual Chat & Legal Docs" dotColor={brand.emerald} delay={0} />
        <div
          style={{
            fontFamily: fonts.serif,
            fontSize: 50,
            fontWeight: 600,
            color: brand.deepTeal,
            letterSpacing: "-0.025em",
          }}
        >
          <KineticWords text="Cited answers & instant draft notices." highlight={["Cited", "draft"]} startFrame={4} stagger={2.5} />
        </div>
      </div>

      {/* Left: English / Roman Urdu chat */}
      <div
        style={{
          position: "absolute",
          left: 84,
          top: 295,
          opacity: interpolate(leftIn, [0, 0.4, 1], [0, 1, 1], clamp),
          transform: `translateY(${interpolate(leftIn, [0, 1], [48, 0])}px) scale(${1.02 - shift * 0.05})`,
        }}
      >
        <BrowserStage3D
          img="screens/c-chat.png"
          route="/chat"
          width={860}
          height={540}
          durationFrames={dur}
          focusFrom={{ x: 0.58, y: 0.28, zoom: 1.25 }}
          focusTo={{ x: 0.56, y: 0.26, zoom: 1.32 }}
          tiltFrom={{ rx: 4, ry: 7, s: 0.96 }}
          tiltTo={{ rx: 1.5, ry: 4, s: 1.0 }}
          ring={[0.38, 0.135, 0.49, 0.21]}
          ringPill="English · Roman Urdu · Cited"
          ringDelay={18}
        />
      </div>

      {/* Right: Simple legal notice draft */}
      <div
        style={{
          position: "absolute",
          right: 84,
          top: 295,
          opacity: interpolate(rightIn, [0, 0.4, 1], [0, 1, 1], clamp),
          transform: `translateY(${interpolate(rightIn, [0, 1], [54, 0])}px) scale(${0.97 + shift * 0.05})`,
        }}
      >
        <BrowserStage3D
          img="screens/c-draft.png"
          route="/documents"
          width={860}
          height={540}
          durationFrames={dur}
          focusFrom={{ x: 0.52, y: 0.34, zoom: 1.15 }}
          focusTo={{ x: 0.58, y: 0.22, zoom: 1.24 }}
          tiltFrom={{ rx: 4, ry: -7, s: 0.96 }}
          tiltTo={{ rx: 1.5, ry: -4, s: 1.0 }}
          ring={[0.91, 0.012, 0.08, 0.036]}
          ringPill="Send to lawyer"
          ringDelay={Math.round(dur * 0.48)}
        />
      </div>
    </AbsoluteFill>
  );
};

// ================================================================ 7. Lawyer Workspace
const LawyerScene: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Spotlight cycles cleanly across 3 real lawyer workspace modules
  const activeIdx = frame < dur * 0.33 ? 0 : frame < dur * 0.67 ? 1 : 2;
  const panels = [
    {
      label: "Appointments & Hearings",
      img: "screens/l-hearing.png",
      route: "/lawyer/cases",
      tag: "Cases & schedule in one view",
      x: 80,
      ry: 8,
    },
    {
      label: "Cited Research Check",
      img: "screens/l-research.png",
      route: "/lawyer/ai-assistant",
      tag: "3 claims · 3 supported",
      x: 540,
      ry: 0,
    },
    {
      label: "~44 Drafting Templates",
      img: "screens/l-draft.png",
      route: "/lawyer/documents",
      tag: "Lawyer always reviews & edits",
      x: 1000,
      ry: -8,
    },
  ];

  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          top: 96,
          left: 0,
          right: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 14,
        }}
      >
        <EyebrowPill label="For Lawyers" dotColor={GOLD} delay={0} />
        <div
          style={{
            fontFamily: fonts.serif,
            fontSize: 52,
            fontWeight: 600,
            color: brand.deepTeal,
            letterSpacing: "-0.025em",
          }}
        >
          <KineticWords
            text="One workspace for cases, research & drafting."
            highlight={["research", "drafting."]}
            startFrame={4}
            stagger={2.5}
          />
        </div>
      </div>

      {/* 3 fanned glass panels */}
      {panels.map((p, i) => {
        const isActive = i === activeIdx;
        const enter = spring({ frame: frame - (6 + i * 6), fps, config: softSpring });
        const sc = isActive ? 1.07 : 0.89;
        const z = isActive ? 30 : 10 + i;
        const lift = isActive ? -18 : 26;

        return (
          <div
            key={p.label}
            style={{
              position: "absolute",
              left: p.x,
              top: 315 + lift + interpolate(enter, [0, 1], [60, 0]),
              width: 840,
              zIndex: z,
              perspective: 1600,
              opacity: interpolate(enter, [0, 0.35, 1], [0, 1, isActive ? 1 : 0.72], clamp),
              transform: `scale(${sc})`,
            }}
          >
            <div
              style={{
                borderRadius: 22,
                overflow: "hidden",
                background: "#FFFFFF",
                border: isActive ? `2px solid ${brand.emerald}` : "1px solid rgba(26,46,53,0.12)",
                boxShadow: isActive
                  ? "0 55px 110px -30px rgba(7,143,128,0.34), 0 18px 40px -18px rgba(15,28,34,0.22)"
                  : "0 26px 56px -28px rgba(15,28,34,0.25)",
                transform: `rotateY(${isActive ? 0 : p.ry}deg)`,
              }}
            >
              <div
                style={{
                  padding: "12px 18px",
                  background: isActive ? brand.deepTeal : "#F3F5F4",
                  color: isActive ? "#FFFFFF" : brand.deepTeal,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontFamily: fonts.sans,
                  fontSize: 16,
                  fontWeight: 600,
                }}
              >
                <span>{p.label}</span>
                <span
                  style={{
                    fontFamily: fonts.mono,
                    fontSize: 12,
                    color: isActive ? brand.turquoise : light.inkSoft,
                  }}
                >
                  {p.tag}
                </span>
              </div>
              <Img
                src={staticFile(p.img)}
                style={{ width: 840, height: 472, objectFit: "cover", display: "block" }}
              />
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// ================================================================ 8. Admin Panel
const AdminScene: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const approved = frame >= Math.round(dur * 0.42);
  const cardIn = spring({ frame: frame - 8, fps, config: softSpring });

  const tiles = [
    { title: "Lawyer Approvals", desc: "Verify Bar Council credentials & activate profiles", badge: approved ? "Verified ✓" : "Pending" },
    { title: "User Management", desc: "Manage clients, lawyers, and account access", badge: "Active" },
    { title: "Payments & Billing", desc: "Monitor consultation transactions & payouts", badge: "Tracked" },
    { title: "System Settings", desc: "Configure AI models, guardrails & templates", badge: "Synced" },
  ];

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", paddingBottom: 30 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, marginBottom: 42 }}>
        <EyebrowPill label="For Administrators" dotColor={brand.emerald} delay={0} />
        <div
          style={{
            fontFamily: fonts.serif,
            fontSize: 56,
            fontWeight: 600,
            color: brand.deepTeal,
            letterSpacing: "-0.025em",
          }}
        >
          <KineticWords text="Complete platform governance." highlight={["governance."]} startFrame={4} stagger={3} />
        </div>
      </div>

      {/* Glass control grid (explicitly clean conceptual overview) */}
      <GlassCard
        style={{
          width: 1180,
          padding: 36,
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 22,
          transform: `perspective(1600px) rotateX(${interpolate(cardIn, [0, 1], [10, 0])}deg) scale(${interpolate(cardIn, [0, 1], [0.92, 1])})`,
          opacity: interpolate(cardIn, [0, 0.35, 1], [0, 1, 1], clamp),
        }}
      >
        {tiles.map((t, i) => {
          const sp = spring({ frame: frame - (12 + i * 5), fps, config: snappySpring });
          const isApproveTile = i === 0;
          return (
            <div
              key={t.title}
              style={{
                padding: "26px 28px",
                borderRadius: 20,
                background: isApproveTile && approved ? "rgba(7,143,128,0.08)" : "rgba(247,248,246,0.9)",
                border:
                  isApproveTile && approved
                    ? `1.5px solid ${brand.emerald}`
                    : "1px solid rgba(26,46,53,0.08)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 16,
                transform: `translateY(${interpolate(sp, [0, 1], [22, 0])}px)`,
                opacity: interpolate(sp, [0, 0.4, 1], [0, 1, 1], clamp),
              }}
            >
              <div>
                <div style={{ fontFamily: fonts.sans, fontSize: 24, fontWeight: 600, color: brand.deepTeal, marginBottom: 8 }}>
                  {t.title}
                </div>
                <div style={{ fontFamily: fonts.sans, fontSize: 17, color: light.inkSoft, lineHeight: 1.45 }}>
                  {t.desc}
                </div>
              </div>
              <div
                style={{
                  padding: "7px 14px",
                  borderRadius: 999,
                  background: isApproveTile && approved ? brand.emerald : isApproveTile ? "#FEF3C7" : brand.deepTeal,
                  color: isApproveTile && !approved ? "#92400E" : "#FFFFFF",
                  fontFamily: fonts.mono,
                  fontSize: 13,
                  fontWeight: 500,
                  whiteSpace: "nowrap",
                }}
              >
                {t.badge}
              </div>
            </div>
          );
        })}
      </GlassCard>
    </AbsoluteFill>
  );
};

// ================================================================ 10. Tech Stack
const StackScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const items = [
    { name: "Next.js", role: "Frontend Web UI", tag: "React" },
    { name: "FastAPI", role: "Async Python API", tag: "Backend" },
    { name: "LangGraph", role: "Agentic Pipeline", tag: "AI Flow" },
    { name: "MongoDB", role: "Cases, Users & Docs", tag: "Database" },
    { name: "Chroma DB", role: "Pakistani Law Vectors", tag: "RAG" },
    { name: "Groq & Ollama", role: "Cloud + Local LLMs", tag: "Inference" },
  ];

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", paddingBottom: 30 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, marginBottom: 42 }}>
        <EyebrowPill label="Architecture & Tech Stack" dotColor={brand.emerald} delay={0} />
        <div
          style={{
            fontFamily: fonts.serif,
            fontSize: 56,
            fontWeight: 600,
            color: brand.deepTeal,
            letterSpacing: "-0.025em",
          }}
        >
          <KineticWords text="Modern, modular & transparent." highlight={["modular", "transparent."]} startFrame={4} stagger={3} />
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 355px)",
          gap: 24,
        }}
      >
        {items.map((item, i) => {
          const sp = spring({ frame: frame - (8 + i * 4.5), fps, config: snappySpring });
          return (
            <GlassCard
              key={item.name}
              accentBorder={i === 2 || i === 4}
              style={{
                padding: "30px 28px",
                transform: `translateY(${interpolate(sp, [0, 1], [32, 0])}px) scale(${interpolate(sp, [0, 1], [0.92, 1])})`,
                opacity: interpolate(sp, [0, 0.4, 1], [0, 1, 1], clamp),
              }}
            >
              <div
                style={{
                  fontFamily: fonts.mono,
                  fontSize: 12,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: brand.emerald,
                  marginBottom: 14,
                }}
              >
                {item.tag}
              </div>
              <div
                style={{
                  fontFamily: fonts.sans,
                  fontSize: 30,
                  fontWeight: 700,
                  color: brand.deepTeal,
                  letterSpacing: "-0.02em",
                  marginBottom: 6,
                }}
              >
                {item.name}
              </div>
              <div style={{ fontFamily: fonts.sans, fontSize: 17, color: light.inkSoft }}>{item.role}</div>
            </GlassCard>
          );
        })}
      </div>

      {/* Honest confidence note */}
      <GlassCard
        style={{
          marginTop: 32,
          padding: "14px 28px",
          borderRadius: 999,
          border: `1.5px solid ${GOLD}`,
          display: "flex",
          alignItems: "center",
          gap: 12,
          fontFamily: fonts.sans,
          fontSize: 19,
          fontWeight: 600,
          color: brand.deepTeal,
          opacity: interpolate(frame, [34, 52], [0, 1], clamp),
        }}
      >
        <span style={{ color: GOLD }}>●</span>
        When confidence is low, the system says so instead of guessing.
      </GlassCard>
    </AbsoluteFill>
  );
};

// ================================================================ 11. Honest Limits
const LimitsScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const limits = [
    {
      title: "Legal information, not legal advice",
      desc: "Attorney.AI supports understanding and preparation — it never replaces a licensed lawyer.",
    },
    {
      title: "Coverage is still expanding",
      desc: "Core criminal, family, and rent laws are indexed; contract law coverage is not fully added yet.",
    },
    {
      title: "Templates await formal legal review",
      desc: "Wording across the ~44 drafting templates has not yet been reviewed by a practising lawyer.",
    },
  ];

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", paddingBottom: 30 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, marginBottom: 42 }}>
        <EyebrowPill label="Honest Limitations" dotColor={GOLD} delay={0} />
        <div
          style={{
            fontFamily: fonts.serif,
            fontSize: 56,
            fontWeight: 600,
            color: brand.deepTeal,
            letterSpacing: "-0.025em",
          }}
        >
          <KineticWords text="Clear about what it can — and can't — do." highlight={["Clear"]} highlightColor={GOLD} startFrame={4} stagger={2.5} />
        </div>
      </div>

      <GlassCard
        style={{
          width: 1120,
          padding: "36px 46px",
          borderLeft: `6px solid ${GOLD}`,
          display: "flex",
          flexDirection: "column",
          gap: 28,
        }}
      >
        {limits.map((l, i) => {
          const sp = spring({ frame: frame - (12 + i * 8), fps, config: softSpring });
          return (
            <div
              key={l.title}
              style={{
                display: "flex",
                gap: 22,
                alignItems: "flex-start",
                opacity: interpolate(sp, [0, 0.4, 1], [0, 1, 1], clamp),
                transform: `translateX(${interpolate(sp, [0, 1], [-22, 0])}px)`,
              }}
            >
              <div
                style={{
                  fontFamily: fonts.mono,
                  fontSize: 15,
                  color: GOLD,
                  fontWeight: 600,
                  paddingTop: 5,
                }}
              >
                0{i + 1}
              </div>
              <div>
                <div style={{ fontFamily: fonts.sans, fontSize: 27, fontWeight: 600, color: brand.deepTeal, marginBottom: 6 }}>
                  {l.title}
                </div>
                <div style={{ fontFamily: fonts.sans, fontSize: 20, color: light.inkSoft, lineHeight: 1.45 }}>
                  {l.desc}
                </div>
              </div>
            </div>
          );
        })}
      </GlassCard>
    </AbsoluteFill>
  );
};

// ================================================================ 12. Outro / One-line Summary
const OutroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const mark = spring({ frame: frame - 2, fps, config: softSpring });
  const footer = spring({ frame: frame - 34, fps, config: softSpring });

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", paddingBottom: 40, paddingLeft: 140, paddingRight: 140 }}>
      <Img
        src={staticFile("brand/logo-mark.png")}
        style={{
          width: 78,
          height: 78,
          objectFit: "contain",
          marginBottom: 28,
          transform: `scale(${interpolate(mark, [0, 1], [0.75, 1])})`,
          opacity: interpolate(mark, [0, 0.4, 1], [0, 1, 1], clamp),
        }}
      />

      <div
        style={{
          fontFamily: fonts.serif,
          fontSize: 48,
          fontWeight: 600,
          color: brand.deepTeal,
          textAlign: "center",
          lineHeight: 1.24,
          letterSpacing: "-0.025em",
          maxWidth: 1320,
          marginBottom: 42,
        }}
      >
        <KineticWords
          text="Attorney.AI helps ordinary people in Pakistan understand their legal problem, see the laws that apply, and reach the right lawyer — while empowering lawyers with AI tools for research, cases & drafting."
          highlight={["Attorney.AI", "understand", "right", "lawyer"]}
          centered
          startFrame={6}
          stagger={1.8}
        />
      </div>

      <GlassCard
        style={{
          padding: "16px 32px",
          borderRadius: 999,
          display: "flex",
          alignItems: "center",
          gap: 18,
          opacity: interpolate(footer, [0, 0.4, 1], [0, 1, 1], clamp),
          transform: `translateY(${interpolate(footer, [0, 1], [18, 0])}px)`,
        }}
      >
        <span style={{ fontFamily: fonts.mono, fontSize: 13, letterSpacing: "0.08em", color: brand.emerald, textTransform: "uppercase" }}>
          Supervisor Briefing
        </span>
        <span style={{ width: 5, height: 5, borderRadius: "50%", background: "rgba(26,46,53,0.25)" }} />
        <span style={{ fontFamily: fonts.sans, fontSize: 18, fontWeight: 600, color: brand.deepTeal }}>
          Dr. Tehseen Riaz Abbasi
        </span>
        <span style={{ width: 5, height: 5, borderRadius: "50%", background: "rgba(26,46,53,0.25)" }} />
        <span style={{ fontFamily: fonts.sans, fontSize: 17, color: light.inkSoft }}>
          Attorney.AI · Final Year Project
        </span>
      </GlassCard>
    </AbsoluteFill>
  );
};

// ================================================================ Master Composition
export const SupervisorPitch: React.FC<{ showSubtitles?: boolean }> = ({ showSubtitles = true }) => {
  const frame = useCurrentFrame();
  const total = supervisorTotalFrames();

  // Active scene lookup for TopHUD & CaptionPill
  let activeScene = SCENE_DEFS[0];
  for (const s of SCENE_DEFS) {
    if (frame >= STARTS[s.id] && frame < STARTS[s.id] + LENS[s.id]) {
      activeScene = s;
      break;
    }
  }

  const cueStart = STARTS[activeScene.id] + sec(LEAD);
  const cueEnd = cueStart + sec(V[activeScene.id].dur) + sec(0.25);
  const captionOp = showSubtitles
    ? Math.min(
        interpolate(frame, [cueStart - 4, cueStart + 6], [0, 1], clamp),
        interpolate(frame, [cueEnd - 8, cueEnd + 6], [1, 0], clamp),
      )
    : 0;

  // Soft music volume ducked cleanly beneath narration
  const musicVol = interpolate(frame, [0, 24, total - 45, total], [0, 0.14, 0.14, 0], clamp);

  return (
    <AbsoluteFill style={{ background: light.bg }}>
      <LovioBackdrop
        variant={
          activeScene.id === "hook" || activeScene.id === "limits"
            ? "warm"
            : activeScene.id === "pipeline" || activeScene.id === "stack"
              ? "mint"
              : "light"
        }
      />

      {/* Audio: gentle ambient bed + synced English narration */}
      {music.file && <Audio src={staticFile(music.file)} volume={musicVol} loop />}
      {SCENE_DEFS.map((s) => (
        <Sequence key={`vo-${s.id}`} from={STARTS[s.id] + sec(LEAD)} durationInFrames={sec(V[s.id].dur) + 8}>
          <Audio src={staticFile(V[s.id].vo)} volume={1.0} />
        </Sequence>
      ))}

      {/* Persistent minimal HUD */}
      <TopHUD activeChapter={activeScene.chapter} chapters={CHAPTERS} />

      {/* Scenes */}
      <Sequence from={STARTS.hook} durationInFrames={LENS.hook}>
        <SceneShell durationFrames={LENS.hook}>
          <HookScene dur={LENS.hook} />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.brand} durationInFrames={LENS.brand}>
        <SceneShell durationFrames={LENS.brand}>
          <BrandScene />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.intake} durationInFrames={LENS.intake}>
        <SceneShell durationFrames={LENS.intake}>
          <IntakeScene dur={LENS.intake} />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.summary} durationInFrames={LENS.summary}>
        <SceneShell durationFrames={LENS.summary}>
          <SummaryScene dur={LENS.summary} />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.match} durationInFrames={LENS.match}>
        <SceneShell durationFrames={LENS.match}>
          <MatchScene dur={LENS.match} />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.chat} durationInFrames={LENS.chat}>
        <SceneShell durationFrames={LENS.chat}>
          <ChatDocsScene dur={LENS.chat} />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.lawyer} durationInFrames={LENS.lawyer}>
        <SceneShell durationFrames={LENS.lawyer}>
          <LawyerScene dur={LENS.lawyer} />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.admin} durationInFrames={LENS.admin}>
        <SceneShell durationFrames={LENS.admin}>
          <AdminScene dur={LENS.admin} />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.pipeline} durationInFrames={LENS.pipeline}>
        <SceneShell durationFrames={LENS.pipeline}>
          <PipelineScene durationFrames={LENS.pipeline} />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.stack} durationInFrames={LENS.stack}>
        <SceneShell durationFrames={LENS.stack}>
          <StackScene />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.limits} durationInFrames={LENS.limits}>
        <SceneShell durationFrames={LENS.limits}>
          <LimitsScene />
        </SceneShell>
      </Sequence>

      <Sequence from={STARTS.outro} durationInFrames={LENS.outro}>
        <SceneShell durationFrames={LENS.outro}>
          <OutroScene />
        </SceneShell>
      </Sequence>

      {/* Bottom floating captions */}
      <CaptionPill text={V[activeScene.id].text} opacity={captionOp} />
    </AbsoluteFill>
  );
};
