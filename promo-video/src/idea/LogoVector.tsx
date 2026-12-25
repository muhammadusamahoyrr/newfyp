import React from "react";
import { evolvePath } from "@remotion/paths";

// Hand-traced from frontend/public/logo1.png (376x372). Mirrored about x = 186.
type Part = { d: string; w: number; from: number; to: number };

const mirror = (d: string) =>
  d.replace(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g, (_, x, y) => `${372 - Number(x)} ${y}`);
const circle = (x: number, y: number, r: number) =>
  `M ${x} ${y - r} C ${x + r * 0.55} ${y - r} ${x + r} ${y - r * 0.55} ${x + r} ${y} C ${x + r} ${y + r * 0.55} ${x + r * 0.55} ${y + r} ${x} ${y + r} C ${x - r * 0.55} ${y + r} ${x - r} ${y + r * 0.55} ${x - r} ${y} C ${x - r} ${y - r * 0.55} ${x - r * 0.55} ${y - r} ${x} ${y - r}`;

// The shield and the A are one solid shape (outer edge + cut-out), uncovered by two sweeping guide strokes.
const OUTER =
  "M 186 29 C 148 56 92 74 39 77 C 35 120 36 170 52 222 C 72 288 118 334 186 360 C 254 334 300 288 320 222 C 336 170 337 120 333 77 C 280 74 224 56 186 29 Z";
const HOLE =
  "M 186 58 L 148 149 L 122 158 L 164 63 C 130 82 95 92 59 95 C 55 140 58 182 71 220 C 69 240 74 252 91 260 C 108 294 140 324 186 338 C 232 324 264 294 281 260 C 298 252 303 240 301 220 C 314 182 317 140 313 95 C 277 92 242 82 208 63 L 250 158 L 224 149 Z";
const guidesHalf: Part[] = [
  { d: "M 186 36 C 148 66 98 83 46 86 C 45 132 48 182 66 228 C 88 286 134 330 190 352", w: 52, from: 0, to: 0.6 },
  { d: "M 186 30 L 130 164", w: 46, from: 0.2, to: 0.55 },
];
const GUIDES = [...guidesHalf, ...guidesHalf.map((p) => ({ ...p, d: mirror(p.d) }))];

const half: Part[] = [
  // beam
  { d: "M 186 176 C 181 160 172 154 158 156 C 140 159 126 173 108 169", w: 6, from: 0.45, to: 0.75 },
  // pan
  { d: "M 108 176 L 82 231 L 134 231 L 108 176", w: 4, from: 0.6, to: 0.9 },
  { d: "M 81 232 C 86 253 130 253 135 232", w: 5, from: 0.7, to: 0.95 },
  // circuit line
  { d: "M 167 180 L 171 187 L 171 271 L 158 287 L 158 326", w: 5, from: 0.55, to: 0.9 },
  // nodes
  { d: circle(108, 168, 3.2), w: 6.8, from: 0.7, to: 0.85 },
  { d: circle(163, 175, 6), w: 4.5, from: 0.5, to: 0.65 },
];
const LINES: Part[] = [
  ...half,
  ...half.map((p) => ({ ...p, d: mirror(p.d) })),
  { d: circle(186, 120, 6), w: 4.5, from: 0.4, to: 0.55 },
  { d: "M 186 127 L 186 340", w: 6, from: 0.45, to: 0.85 },
];

const strokes = (parts: Part[], draw: number, stroke: string) =>
  parts.map((p, i) => {
    const t = Math.min(1, Math.max(0, (draw - p.from) / (p.to - p.from)));
    if (t <= 0) return null;
    return <path key={i} d={p.d} fill="none" stroke={stroke} strokeWidth={p.w} strokeLinejoin="round" {...(t < 1 ? evolvePath(t, p.d) : {})} />;
  });

export const LogoVector: React.FC<{ size: number; draw?: number; color?: string; id?: string; style?: React.CSSProperties }> = ({ size, draw = 1, color, id = "lg", style }) => {
  const paint = color ?? `url(#${id})`;
  return (
    <svg width={size} height={size} viewBox="0 8 372 372" style={{ overflow: "visible", ...style }}>
      <defs>
        <linearGradient id={id} x1="60" y1="30" x2="300" y2="350" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#F4FFFD" />
          <stop offset="0.45" stopColor="#7FF6E6" />
          <stop offset="1" stopColor="#17B7A3" />
        </linearGradient>
        <mask id={`${id}-m`} maskUnits="userSpaceOnUse" x="0" y="0" width="372" height="380">
          {strokes(GUIDES, draw, "#fff")}
        </mask>
      </defs>
      <path d={`${OUTER} ${HOLE}`} fillRule="evenodd" fill={paint} mask={`url(#${id}-m)`} />
      {strokes(LINES, draw, paint)}
    </svg>
  );
};
