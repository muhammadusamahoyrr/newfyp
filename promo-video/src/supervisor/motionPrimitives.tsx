import React from "react";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { brand, fonts, light } from "../theme";

export const GOLD = "#C9A24B";
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// Zelios / Lovio signature curves: fast snap-out, silky deceleration, subtle tactile spring
export const snapEase = Easing.bezier(0.16, 1, 0.3, 1);
export const smoothEase = Easing.bezier(0.22, 1, 0.36, 1);
export const snappySpring = { damping: 24, stiffness: 220, mass: 0.9 };
export const softSpring = { damping: 30, stiffness: 130, mass: 1 };

// ---------------------------------------------------------------- Backdrop
/**
 * Airy Lovio-inspired atmospheric backdrop:
 * soft off-white base, slow-drifting volumetric emerald/turquoise/gold orbs,
 * architectural micro-grid, and a subtle diagonal light sheen.
 */
export const LovioBackdrop: React.FC<{ variant?: "light" | "warm" | "mint" }> = ({ variant = "light" }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  const orb1Color =
    variant === "warm"
      ? "rgba(201,162,75,0.22)"
      : variant === "mint"
        ? "rgba(7,143,128,0.20)"
        : "rgba(64,240,220,0.24)";
  const orb2Color =
    variant === "mint" ? "rgba(64,240,220,0.22)" : "rgba(201,162,75,0.16)";

  return (
    <AbsoluteFill style={{ background: light.bg, overflow: "hidden" }}>
      {/* Soft ambient radial wash */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(1200px 700px at 50% -10%, rgba(255,255,255,0.95), rgba(247,248,246,0) 70%), radial-gradient(900px 600px at 50% 110%, rgba(232,237,234,0.85), rgba(247,248,246,0) 70%)",
        }}
      />

      {/* Drifting turquoise / emerald volumetric orb */}
      <div
        style={{
          position: "absolute",
          width: 1180,
          height: 1180,
          borderRadius: "50%",
          left: 1020 + Math.sin(t * 0.42) * 110,
          top: -460 + Math.cos(t * 0.35) * 70,
          background: `radial-gradient(circle, ${orb1Color} 0%, rgba(64,240,220,0) 68%)`,
        }}
      />

      {/* Drifting warm legal gold orb */}
      <div
        style={{
          position: "absolute",
          width: 980,
          height: 980,
          borderRadius: "50%",
          left: -340 + Math.cos(t * 0.38) * 90,
          top: 460 + Math.sin(t * 0.46) * 60,
          background: `radial-gradient(circle, ${orb2Color} 0%, rgba(201,162,75,0) 68%)`,
        }}
      />

      {/* Subtle emerald centre-bottom mist */}
      <div
        style={{
          position: "absolute",
          width: 1000,
          height: 600,
          borderRadius: "50%",
          left: 460 + Math.sin(t * 0.28) * 60,
          top: 760 + Math.cos(t * 0.32) * 35,
          background: "radial-gradient(circle, rgba(7,143,128,0.11) 0%, rgba(7,143,128,0) 70%)",
        }}
      />

      {/* Faint architectural dot grid */}
      <AbsoluteFill
        style={{
          backgroundImage:
            "radial-gradient(rgba(26,46,53,0.11) 1.25px, transparent 1.25px)",
          backgroundSize: "42px 42px",
          opacity: 0.42,
          maskImage:
            "radial-gradient(ellipse 80% 75% at 50% 50%, black 25%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 80% 75% at 50% 50%, black 25%, transparent 100%)",
        }}
      />

      {/* Slow sweeping diagonal sheen */}
      <div
        style={{
          position: "absolute",
          inset: -200,
          transform: `translateX(${Math.sin(t * 0.22) * 180}px) rotate(-18deg)`,
          background:
            "linear-gradient(90deg, rgba(255,255,255,0) 40%, rgba(255,255,255,0.34) 50%, rgba(255,255,255,0) 60%)",
          pointerEvents: "none",
        }}
      />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- Glass card
export const GlassCard: React.FC<{
  children: React.ReactNode;
  style?: React.CSSProperties;
  accentBorder?: boolean;
}> = ({ children, style, accentBorder }) => (
  <div
    style={{
      background: "rgba(255,255,255,0.90)",
      border: accentBorder
        ? "1px solid rgba(7,143,128,0.28)"
        : "1px solid rgba(255,255,255,0.95)",
      boxShadow:
        "0 36px 80px -28px rgba(15,28,34,0.22), 0 10px 26px -12px rgba(15,28,34,0.12), inset 0 1px 0 rgba(255,255,255,0.95)",
      borderRadius: 24,
      ...style,
    }}
  >
    {children}
  </div>
);

// ---------------------------------------------------------------- Kinetic text
export const KineticWords: React.FC<{
  text: string;
  startFrame?: number;
  stagger?: number;
  highlight?: string[];
  highlightColor?: string;
  centered?: boolean;
  style?: React.CSSProperties;
}> = ({
  text,
  startFrame = 0,
  stagger = 2.5,
  highlight = [],
  highlightColor = brand.emerald,
  centered = false,
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(" ");
  const hiSet = new Set(highlight.map((w) => w.toLowerCase()));

  return (
    <span
      style={{
        display: "inline-flex",
        flexWrap: "wrap",
        justifyContent: centered ? "center" : undefined,
        gap: "0 0.28em",
        ...style,
      }}
    >
      {words.map((word, i) => {
        const clean = word.replace(/[^a-zA-Z0-9-]/g, "").toLowerCase();
        const isHi = hiSet.has(clean);
        const p = spring({
          frame: frame - (startFrame + i * stagger),
          fps,
          config: { damping: 22, stiffness: 210, mass: 0.75 },
        });
        const y = interpolate(p, [0, 1], [34, 0]);
        const op = interpolate(p, [0, 0.45, 1], [0, 1, 1], clamp);
        return (
          <span key={`${word}-${i}`} style={{ overflow: "hidden", display: "inline-block", paddingBottom: "0.08em" }}>
            <span
              style={{
                display: "inline-block",
                transform: `translateY(${y}px)`,
                opacity: op,
                color: isHi ? highlightColor : undefined,
              }}
            >
              {word}
            </span>
          </span>
        );
      })}
    </span>
  );
};

// ---------------------------------------------------------------- Eyebrow pill
export const EyebrowPill: React.FC<{
  label: string;
  dotColor?: string;
  delay?: number;
}> = ({ label, dotColor = brand.emerald, delay = 0 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - delay, fps, config: snappySpring });
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 18px",
        borderRadius: 999,
        background: "rgba(255,255,255,0.88)",
        border: "1px solid rgba(26,46,53,0.10)",
        boxShadow: "0 8px 24px -10px rgba(15,28,34,0.16)",
        transform: `translateY(${interpolate(p, [0, 1], [16, 0])}px) scale(${interpolate(p, [0, 1], [0.92, 1])})`,
        opacity: interpolate(p, [0, 0.5, 1], [0, 1, 1], clamp),
      }}
    >
      <span
        style={{
          width: 9,
          height: 9,
          borderRadius: "50%",
          background: dotColor,
          boxShadow: `0 0 0 4px ${dotColor}28`,
        }}
      />
      <span
        style={{
          fontFamily: fonts.mono,
          fontSize: 15,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: brand.deepTeal,
          fontWeight: 500,
        }}
      >
        {label}
      </span>
    </div>
  );
};

// ---------------------------------------------------------------- Browser 3D stage
export type FocusRect = { x: number; y: number; zoom: number };
export type CalloutBox = [number, number, number, number]; // [x, y, w, h] normalized 0..1

export const BrowserStage3D: React.FC<{
  img: string;
  route: string;
  focusFrom?: FocusRect;
  focusTo?: FocusRect;
  ring?: CalloutBox;
  ringPill?: string;
  ringDelay?: number;
  tiltFrom?: { rx: number; ry: number; rz?: number; s?: number };
  tiltTo?: { rx: number; ry: number; rz?: number; s?: number };
  width?: number;
  height?: number;
  durationFrames: number;
  enterDelay?: number;
  cursor?: {
    from: [number, number];
    to: [number, number];
    clickAt?: number; // frame offset
  };
}> = ({
  img,
  route,
  focusFrom = { x: 0.5, y: 0.5, zoom: 1.0 },
  focusTo = focusFrom,
  ring,
  ringPill,
  ringDelay = 16,
  tiltFrom = { rx: 6, ry: -7, rz: 0, s: 0.94 },
  tiltTo = { rx: 1.5, ry: 2, rz: 0, s: 1.0 },
  width = 1140,
  height = 642,
  durationFrames,
  enterDelay = 0,
  cursor,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame: frame - enterDelay, fps, config: softSpring });
  const moveP = interpolate(frame, [0, durationFrames], [0, 1], {
    easing: smoothEase,
    ...clamp,
  });

  const fz = Math.max(1, interpolate(moveP, [0, 1], [focusFrom.zoom, focusTo.zoom]));
  const half = 0.5 / fz;
  const rawFx = interpolate(moveP, [0, 1], [focusFrom.x, focusTo.x]);
  const rawFy = interpolate(moveP, [0, 1], [focusFrom.y, focusTo.y]);
  const fx = Math.min(1 - half, Math.max(half, rawFx));
  const fy = Math.min(1 - half, Math.max(half, rawFy));

  const rx = interpolate(moveP, [0, 1], [tiltFrom.rx, tiltTo.rx]);
  const ry = interpolate(moveP, [0, 1], [tiltFrom.ry, tiltTo.ry]);
  const rz = interpolate(moveP, [0, 1], [tiltFrom.rz ?? 0, tiltTo.rz ?? 0]);
  const sc = interpolate(enter, [0, 1], [tiltFrom.s ?? 0.9, 1]) * interpolate(moveP, [0, 1], [0.985, 1.02]);
  const ty = interpolate(enter, [0, 1], [54, 0]) + Math.sin((frame / fps) * 1.1) * 4;
  const op = interpolate(enter, [0, 0.38, 1], [0, 1, 1], clamp);

  const ringP = spring({ frame: frame - ringDelay, fps, config: snappySpring });
  const pulse = 0.5 + 0.5 * Math.sin((frame / fps) * 4.5);

  const barH = 44;
  const contentH = height;

  return (
    <div
      style={{
        perspective: 1800,
        opacity: op,
        transform: `translateY(${ty}px)`,
      }}
    >
      <div
        style={{
          width,
          borderRadius: 22,
          overflow: "hidden",
          background: "#FFFFFF",
          border: "1px solid rgba(26,46,53,0.12)",
          boxShadow:
            "0 55px 110px -36px rgba(15,28,34,0.34), 0 18px 36px -18px rgba(15,28,34,0.18), 0 0 0 1px rgba(255,255,255,0.7) inset",
          transform: `rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) scale(${sc})`,
          transformStyle: "preserve-3d",
        }}
      >
        {/* Minimal glass browser chrome */}
        <div
          style={{
            height: barH,
            background: "linear-gradient(180deg, rgba(252,253,252,0.98), rgba(242,245,243,0.96))",
            borderBottom: "1px solid rgba(26,46,53,0.08)",
            display: "flex",
            alignItems: "center",
            padding: "0 16px",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", gap: 7 }}>
            <span style={{ width: 11, height: 11, borderRadius: "50%", background: "#E5E7EB" }} />
            <span style={{ width: 11, height: 11, borderRadius: "50%", background: "#E5E7EB" }} />
            <span style={{ width: 11, height: 11, borderRadius: "50%", background: "#E5E7EB" }} />
          </div>
          <div
            style={{
              margin: "0 auto",
              padding: "4px 20px",
              borderRadius: 999,
              background: "rgba(255,255,255,0.9)",
              border: "1px solid rgba(26,46,53,0.08)",
              fontFamily: fonts.mono,
              fontSize: 13,
              color: light.inkSoft,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: brand.emerald }} />
            attorney.ai{route}
          </div>
          <div style={{ width: 48 }} />
        </div>

        {/* Viewport with zoomed real UI screenshot */}
        <div
          style={{
            position: "relative",
            width,
            height: contentH,
            overflow: "hidden",
            background: "#F5F7F6",
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: 0,
              transformOrigin: "center center",
              transform: `scale(${fz}) translate(${(0.5 - fx) * width}px, ${(0.5 - fy) * contentH}px)`,
            }}
          >
            <Img
              src={staticFile(img)}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
              }}
            />

            {/* Callout highlight box inside camera space so it locks to the UI */}
            {ring && (
              <div
                style={{
                  position: "absolute",
                  left: `${ring[0] * 100}%`,
                  top: `${ring[1] * 100}%`,
                  width: `${ring[2] * 100}%`,
                  height: `${ring[3] * 100}%`,
                  borderRadius: 14,
                  border: `3px solid ${brand.emerald}`,
                  background: `rgba(64,240,220,${0.09 + pulse * 0.05})`,
                  boxShadow: `0 0 0 ${4 + pulse * 5}px rgba(7,143,128,${0.18 - pulse * 0.07}), 0 12px 30px -10px rgba(7,143,128,0.45)`,
                  opacity: interpolate(ringP, [0, 0.35, 1], [0, 1, 1], clamp),
                  transform: `scale(${interpolate(ringP, [0, 1], [1.08, 1])})`,
                  pointerEvents: "none",
                }}
              >
                {ringPill && (
                  <div
                    style={{
                      position: "absolute",
                      top: -36,
                      left: 0,
                      padding: "5px 12px",
                      borderRadius: 999,
                      background: brand.deepTeal,
                      color: "#FFFFFF",
                      fontFamily: fonts.mono,
                      fontSize: 12,
                      fontWeight: 500,
                      whiteSpace: "nowrap",
                      boxShadow: "0 10px 24px -8px rgba(15,28,34,0.45)",
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                    }}
                  >
                    <span style={{ width: 6, height: 6, borderRadius: "50%", background: brand.turquoise }} />
                    {ringPill}
                  </div>
                )}
              </div>
            )}

            {/* Simulated smooth pointer cursor */}
            {cursor && (
              <AnimatedCursor
                from={cursor.from}
                to={cursor.to}
                clickAt={cursor.clickAt}
                width={width}
                height={contentH}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- Animated SVG cursor
export const AnimatedCursor: React.FC<{
  from: [number, number];
  to: [number, number];
  clickAt?: number;
  width: number;
  height: number;
}> = ({ from, to, clickAt = 32, width, height }) => {
  const frame = useCurrentFrame();
  const move = interpolate(frame, [4, Math.max(10, clickAt - 4)], [0, 1], {
    easing: snapEase,
    ...clamp,
  });
  // Arc slightly upward so cursor path feels human rather than robotic linear
  const arc = Math.sin(move * Math.PI) * -0.05;
  const cx = interpolate(move, [0, 1], [from[0], to[0]]) * width;
  const cy = (interpolate(move, [0, 1], [from[1], to[1]]) + arc) * height;

  const isVisible = frame >= 3;
  const clickP = interpolate(frame, [clickAt, clickAt + 16], [0, 1], clamp);
  const pressScale =
    frame >= clickAt - 2 && frame <= clickAt + 5
      ? interpolate(frame, [clickAt - 2, clickAt + 1, clickAt + 5], [1, 0.84, 1], clamp)
      : 1;

  if (!isVisible) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: cx,
        top: cy,
        pointerEvents: "none",
        zIndex: 20,
      }}
    >
      {/* Ripple on click */}
      {clickP > 0 && clickP < 1 && (
        <div
          style={{
            position: "absolute",
            left: -22,
            top: -22,
            width: 44,
            height: 44,
            borderRadius: "50%",
            border: `2.5px solid ${brand.emerald}`,
            transform: `scale(${0.4 + clickP * 1.45})`,
            opacity: 1 - clickP,
          }}
        />
      )}
      <svg
        width="30"
        height="34"
        viewBox="0 0 24 28"
        style={{
          transform: `scale(${pressScale})`,
          transformOrigin: "2px 2px",
          filter: "drop-shadow(0 6px 10px rgba(15,28,34,0.34))",
        }}
      >
        <path
          d="M2.5 2.5 L2.5 22.5 L7.8 17.5 L11.7 25 L14.8 23.4 L11 16 L18 16 Z"
          fill={brand.deepTeal}
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};

// ---------------------------------------------------------------- Top chapter strip
export const TopHUD: React.FC<{ activeChapter: number; chapters: string[] }> = ({
  activeChapter,
  chapters,
}) => (
  <div
    style={{
      position: "absolute",
      top: 30,
      left: 56,
      right: 56,
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      zIndex: 50,
    }}
  >
    {/* Brand mark */}
    <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
      <Img
        src={staticFile("brand/logo-mark.png")}
        style={{ width: 32, height: 32, objectFit: "contain" }}
      />
      <span
        style={{
          fontFamily: fonts.serif,
          fontSize: 20,
          fontWeight: 600,
          color: brand.deepTeal,
          letterSpacing: "-0.02em",
        }}
      >
        Attorney<span style={{ color: brand.emerald }}>.AI</span>
      </span>
    </div>

    {/* Compact chapter dots pill */}
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "7px 14px",
        borderRadius: 999,
        background: "rgba(255,255,255,0.88)",
        border: "1px solid rgba(26,46,53,0.08)",
        boxShadow: "0 8px 24px -14px rgba(15,28,34,0.22)",
      }}
    >
      {chapters.map((label, i) => {
        const active = i === activeChapter;
        const done = i < activeChapter;
        return (
          <div
            key={label}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: active ? "3px 11px" : "3px 5px",
              borderRadius: 999,
              background: active ? brand.deepTeal : "transparent",
              transition: "all 0.2s",
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: active
                  ? brand.turquoise
                  : done
                    ? brand.emerald
                    : "rgba(26,46,53,0.20)",
              }}
            />
            {active && (
              <span
                style={{
                  fontFamily: fonts.mono,
                  fontSize: 11,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: "#FFFFFF",
                }}
              >
                {label}
              </span>
            )}
          </div>
        );
      })}
    </div>

    {/* Presenter tag */}
    <div
      style={{
        fontFamily: fonts.mono,
        fontSize: 12,
        letterSpacing: "0.05em",
        color: light.inkSoft,
      }}
    >
      SUPERVISOR BRIEFING
    </div>
  </div>
);

// ---------------------------------------------------------------- Caption pill
export const CaptionPill: React.FC<{ text: string; opacity: number }> = ({ text, opacity }) => {
  if (!text || opacity <= 0.01) return null;
  return (
    <div
      style={{
        position: "absolute",
        bottom: 34,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        padding: "0 90px",
        zIndex: 60,
        opacity,
        transform: `translateY(${(1 - opacity) * 8}px)`,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          maxWidth: 1220,
          padding: "11px 26px",
          borderRadius: 999,
          background: "rgba(15,28,34,0.90)",
          border: "1px solid rgba(255,255,255,0.14)",
          boxShadow: "0 16px 40px -14px rgba(15,28,34,0.42)",
          color: "#FFFFFF",
          fontFamily: fonts.sans,
          fontSize: 21,
          fontWeight: 500,
          textAlign: "center",
          lineHeight: 1.35,
          letterSpacing: "-0.005em",
        }}
      >
        {text}
      </div>
    </div>
  );
};
