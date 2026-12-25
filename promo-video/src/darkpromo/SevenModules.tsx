import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { fonts } from "../theme";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const spr = { damping: 22, stiffness: 185, mass: 0.85 };

export const D = {
  bg: "#030B09",
  card: "rgba(7, 25, 20, 0.92)",
  cardSoft: "rgba(5, 19, 15, 0.80)",
  border: "rgba(44, 229, 167, 0.22)",
  borderBright: "rgba(64, 240, 200, 0.56)",
  neon: "#2CE5A7",
  cyan: "#40F0DC",
  text: "#F2FBF8",
  muted: "rgba(218, 242, 234, 0.65)",
  dim: "rgba(180, 218, 206, 0.44)",
};

export const MODULE_NAMES = [
  "Intake",
  "AI Chat",
  "Matching",
  "Cases",
  "Lawyer Tools",
  "Documents",
  "Admin",
];

// Compact inline SVG icons matching the clean emerald module aesthetic (UI icons only — no human icons!)
const ModuleIcon: React.FC<{ idx: number; active: boolean }> = ({ idx, active }) => {
  const c = active ? "#03130F" : D.cyan;
  const paths = [
    <path key="0" d="M7 4h10v16H7z M10 8h4 M10 12h4 M10 16h2" />,
    <path key="1" d="M5 6h14v10H9l-4 4V6z" />,
    <path key="2" d="M12 3a5 5 0 0 1 5 5c0 4-5 11-5 11S7 12 7 8a5 5 0 0 1 5-5z M12 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" />,
    <path key="3" d="M4 7h16v13H4z M8 4v4 M16 4v4 M4 11h16" />,
    <path key="4" d="M12 3v18 M5 8h14 M7 8l-3 6h6l-3-6z M17 8l-3 6h6l-3-6z" />,
    <path key="5" d="M6 3h9l3 3v15H6z M15 3v3h3 M9 11h6 M9 15h6" />,
    <path key="6" d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3z" />,
  ];
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {paths[idx]}
    </svg>
  );
};

// Persistent top header + bottom 7-node timeline stepper
const ModuleChrome: React.FC<{ activeIdx: number }> = ({ activeIdx }) => (
  <>
    {/* Top bar */}
    <div
      style={{
        position: "absolute",
        top: 28,
        left: 56,
        right: 56,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        zIndex: 20,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Img src={staticFile("brand/logo-mark-dark.png")} style={{ width: 32, height: 32, objectFit: "contain" }} />
        <span style={{ fontFamily: fonts.sans, fontSize: 21, fontWeight: 700, color: D.text }}>
          Attorney<span style={{ color: D.neon }}>.AI</span>
        </span>
        <span style={{ width: 1, height: 18, background: "rgba(44,229,167,0.3)", marginLeft: 4 }} />
        <span style={{ fontFamily: fonts.mono, fontSize: 12, letterSpacing: "0.18em", color: D.muted }}>
          CORE MODULES
        </span>
      </div>
      <div style={{ fontFamily: fonts.mono, fontSize: 13, color: D.neon }}>
        0{activeIdx + 1} / 07
      </div>
    </div>

    {/* Bottom 7-node timeline stepper (sits cleanly above caption bar!) */}
    <div
      style={{
        position: "absolute",
        left: 120,
        right: 120,
        bottom: 108,
        height: 76,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        zIndex: 20,
      }}
    >
      {/* Connecting line behind dots */}
      <div
        style={{
          position: "absolute",
          left: 36,
          right: 36,
          top: 24,
          height: 2,
          background: "rgba(44,229,167,0.18)",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${(activeIdx / 6) * 100}%`,
            background: `linear-gradient(90deg, ${D.neon}, ${D.cyan})`,
            boxShadow: "0 0 12px rgba(44,229,167,0.75)",
          }}
        />
      </div>

      {MODULE_NAMES.map((name, i) => {
        const isActive = i === activeIdx;
        const isDone = i < activeIdx;
        return (
          <div
            key={name}
            style={{
              position: "relative",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 10,
              minWidth: 110,
            }}
          >
            <div
              style={{
                width: isActive ? 50 : 42,
                height: isActive ? 50 : 42,
                borderRadius: 14,
                background: isActive ? D.neon : isDone ? "rgba(44,229,167,0.22)" : "#051611",
                border: isActive
                  ? "2px solid #B6FFF0"
                  : isDone
                    ? `1.5px solid ${D.neon}`
                    : `1px solid ${D.border}`,
                boxShadow: isActive ? "0 0 28px rgba(44,229,167,0.78)" : "none",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginTop: isActive ? -4 : 0,
              }}
            >
              <ModuleIcon idx={i} active={isActive} />
            </div>
            <span
              style={{
                fontFamily: fonts.sans,
                fontSize: 13,
                fontWeight: isActive ? 700 : 500,
                color: isActive ? D.cyan : isDone ? D.text : D.dim,
              }}
            >
              {name}
            </span>
          </div>
        );
      })}
    </div>
  </>
);

// Intro slate: "One platform. Seven core modules."
export const SevenIntroScene: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const tIn = spring({ frame, fps, config: spr });
  const fadeOut = interpolate(frame, [dur - 12, dur], [1, 0], clamp);

  return (
    <AbsoluteFill
      style={{
        background: "radial-gradient(1100px 640px at 50% 45%, #07231A 0%, #030B09 74%)",
        opacity: fadeOut,
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div style={{ textAlign: "center", transform: `translateY(${interpolate(tIn, [0, 1], [28, 0])}px)`, opacity: interpolate(tIn, [0, 0.4, 1], [0, 1, 1], clamp) }}>
        <div style={{ fontFamily: fonts.sans, fontSize: 78, fontWeight: 800, color: D.text, letterSpacing: "-0.03em", lineHeight: 1.05 }}>
          One platform.
        </div>
        <div style={{ fontFamily: fonts.sans, fontSize: 78, fontWeight: 800, color: D.neon, letterSpacing: "-0.03em", lineHeight: 1.08, marginBottom: 56 }}>
          Seven core modules.
        </div>

        <div style={{ display: "flex", gap: 34, justifyContent: "center" }}>
          {MODULE_NAMES.map((name, i) => {
            const p = spring({ frame: frame - (16 + i * 4), fps, config: spr });
            return (
              <div
                key={name}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 12,
                  opacity: interpolate(p, [0, 0.4, 1], [0, 1, 1], clamp),
                  transform: `translateY(${interpolate(p, [0, 1], [24, 0])}px) scale(${interpolate(p, [0, 1], [0.88, 1])})`,
                }}
              >
                <div
                  style={{
                    width: 68,
                    height: 68,
                    borderRadius: 18,
                    background: "rgba(10,36,28,0.88)",
                    border: `1.5px solid ${D.borderBright}`,
                    boxShadow: "0 0 28px -8px rgba(44,229,167,0.45)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ModuleIcon idx={i} active={false} />
                </div>
                <span style={{ fontFamily: fonts.sans, fontSize: 15, color: D.muted, fontWeight: 500 }}>
                  {name}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// Shared split module frame (left title + pills + faint huge 0X, right animated UI mockup)
const ModuleFrame: React.FC<{
  idx: number;
  title: string;
  desc: string;
  pills: string[];
  dur: number;
  windowTitle: string;
  children: React.ReactNode;
}> = ({ idx, title, desc, pills, dur, windowTitle, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: spr });
  const fadeOut = interpolate(frame, [dur - 10, dur], [1, 0], clamp);

  return (
    <AbsoluteFill
      style={{
        background: "radial-gradient(1200px 720px at 70% 42%, #072219 0%, #030B09 76%)",
        opacity: fadeOut,
      }}
    >
      {/* Giant faint background module numeral */}
      <div
        style={{
          position: "absolute",
          left: 56,
          top: 295,
          fontFamily: fonts.sans,
          fontSize: 280,
          fontWeight: 800,
          color: "rgba(44,229,167,0.055)",
          lineHeight: 1,
          userSelect: "none",
        }}
      >
        0{idx + 1}
      </div>

      <ModuleChrome activeIdx={idx} />

      {/* Split content area */}
      <div
        style={{
          position: "absolute",
          left: 88,
          right: 88,
          top: 126,
          bottom: 224,
          display: "grid",
          gridTemplateColumns: "0.95fr 1.25fr",
          gap: 54,
          alignItems: "center",
        }}
      >
        {/* Left column */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 22,
            transform: `translateX(${interpolate(enter, [0, 1], [-28, 0])}px)`,
            opacity: interpolate(enter, [0, 0.35, 1], [0, 1, 1], clamp),
          }}
        >
          <div style={{ fontFamily: fonts.mono, fontSize: 13, letterSpacing: "0.18em", color: D.neon }}>
            MODULE 0{idx + 1} / 07
          </div>
          <div style={{ fontFamily: fonts.sans, fontSize: 56, fontWeight: 800, color: D.text, lineHeight: 1.06, letterSpacing: "-0.03em" }}>
            {title}
          </div>
          <div style={{ fontFamily: fonts.sans, fontSize: 22, color: D.muted, lineHeight: 1.48, maxWidth: 580 }}>
            {desc}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 8 }}>
            {pills.map((p) => (
              <div
                key={p}
                style={{
                  padding: "8px 16px",
                  borderRadius: 999,
                  background: "rgba(44,229,167,0.10)",
                  border: `1px solid ${D.borderBright}`,
                  fontFamily: fonts.mono,
                  fontSize: 13,
                  color: D.cyan,
                }}
              >
                ● {p}
              </div>
            ))}
          </div>
        </div>

        {/* Right glass app window */}
        <div
          style={{
            height: 495,
            borderRadius: 22,
            background: D.card,
            border: `1.5px solid ${D.borderBright}`,
            boxShadow: "0 36px 86px -24px rgba(0,0,0,0.85), 0 0 60px -22px rgba(44,229,167,0.34)",
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            transform: `translateX(${interpolate(enter, [0, 1], [36, 0])}px) scale(${interpolate(enter, [0, 1], [0.96, 1])})`,
            opacity: interpolate(enter, [0, 0.35, 1], [0, 1, 1], clamp),
          }}
        >
          <div
            style={{
              height: 46,
              background: "rgba(3,13,10,0.92)",
              borderBottom: `1px solid ${D.border}`,
              padding: "0 20px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", gap: 8 }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: "rgba(255,255,255,0.18)" }} />
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: "rgba(255,255,255,0.18)" }} />
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: D.neon }} />
            </div>
            <div style={{ fontFamily: fonts.mono, fontSize: 13, color: D.muted }}>{windowTitle}</div>
            <div style={{ width: 42 }} />
          </div>
          <div style={{ flex: 1, padding: "26px 30px", position: "relative", overflow: "hidden" }}>
            {children}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- Module 01: Smart Legal Intake
export const Module1Intake: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const prompt = "Someone gave me a cheque for PKR 250,000 that bounced in Lahore.";
  const typed = prompt.slice(0, Math.floor(interpolate(frame, [8, 66], [0, prompt.length], clamp)));
  const created = frame >= 74;

  return (
    <ModuleFrame
      idx={0}
      dur={dur}
      title="Smart Legal Intake"
      desc="Describe the problem in simple words. The AI asks only for missing facts and builds a structured case with Pakistani laws that may apply."
      pills={["Plain-language intake", "Structured case file", "Applicable laws"]}
      windowTitle="New case · Intake"
    >
      <div style={{ fontFamily: fonts.mono, fontSize: 12, color: D.neon, marginBottom: 8 }}>DESCRIBE YOUR PROBLEM</div>
      <div style={{ padding: "16px 20px", borderRadius: 14, background: "rgba(3,12,9,0.85)", border: `1px solid ${D.borderBright}`, fontFamily: fonts.sans, fontSize: 19, color: D.text, minHeight: 74 }}>
        {typed}
        <span style={{ color: D.cyan }}>|</span>
      </div>

      {created && (
        <div style={{ marginTop: 22, padding: "20px 22px", borderRadius: 16, background: "rgba(44,229,167,0.08)", border: `1px solid ${D.neon}`, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ fontFamily: fonts.mono, fontSize: 13, color: D.cyan }}>✓ Structured case created</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div>
              <div style={{ fontFamily: fonts.mono, fontSize: 11, color: D.dim }}>MATTER</div>
              <div style={{ fontFamily: fonts.sans, fontSize: 18, fontWeight: 600, color: D.text }}>Criminal · Cheque bounce</div>
            </div>
            <div>
              <div style={{ fontFamily: fonts.mono, fontSize: 11, color: D.dim }}>LOCATION</div>
              <div style={{ fontFamily: fonts.sans, fontSize: 18, fontWeight: 600, color: D.text }}>Lahore, Punjab</div>
            </div>
          </div>
          <div>
            <div style={{ fontFamily: fonts.mono, fontSize: 11, color: D.dim, marginBottom: 6 }}>LAWS THAT MAY APPLY</div>
            <div style={{ display: "inline-block", padding: "8px 16px", borderRadius: 999, background: D.neon, color: "#03130F", fontFamily: fonts.mono, fontSize: 14, fontWeight: 700 }}>
              PPC 1860 · Section 489-F
            </div>
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};

// ---------------------------------------------------------------- Module 02: AI Legal Chat
export const Module2Chat: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const replyIn = frame >= 36;
  const checkIn = frame >= 78;

  return (
    <ModuleFrame
      idx={1}
      dur={dur}
      title="AI Legal Chat"
      desc="Answers legal questions in English or Roman Urdu, with cited Pakistani sources and an automatic check for unsupported claims."
      pills={["English & Roman Urdu", "Cited sources", "Claim checking"]}
      windowTitle="AI Legal Chat"
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
        <span style={{ fontFamily: fonts.mono, fontSize: 12, color: D.muted }}>Bilingual mode</span>
        <div style={{ display: "flex", gap: 6 }}>
          <span style={{ padding: "5px 12px", borderRadius: 999, fontSize: 12, fontFamily: fonts.mono, color: D.muted, border: `1px solid ${D.border}` }}>English</span>
          <span style={{ padding: "5px 12px", borderRadius: 999, fontSize: 12, fontFamily: fonts.mono, background: D.neon, color: "#03130F", fontWeight: 700 }}>Roman Urdu</span>
        </div>
      </div>

      {/* User Roman Urdu bubble */}
      <div style={{ marginLeft: "auto", maxWidth: "78%", padding: "14px 20px", borderRadius: "16px 16px 4px 16px", background: "rgba(44,229,167,0.18)", border: `1px solid ${D.borderBright}`, fontFamily: fonts.sans, fontSize: 18, color: D.text, marginBottom: 18 }}>
        Mera landlord security deposit wapas nahi kar raha. Kya karun?
      </div>

      {replyIn && (
        <div style={{ maxWidth: "88%", padding: "16px 20px", borderRadius: "16px 16px 16px 4px", background: D.cardSoft, border: `1px solid ${D.border}`, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontFamily: fonts.sans, fontSize: 18, color: D.text, lineHeight: 1.45 }}>
            Pehle landlord ko written legal notice bhejein. Masla hal na ho to Punjab Rented Premises Act, 2009 ke tehat Rent Tribunal se rujoo kiya ja sakta hai.
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <span style={{ padding: "5px 12px", borderRadius: 999, background: "rgba(44,229,167,0.12)", border: `1px solid ${D.borderBright}`, fontFamily: fonts.mono, fontSize: 12, color: D.cyan }}>
              § Punjab Rented Premises Act, 2009
            </span>
            {checkIn && (
              <span style={{ padding: "5px 12px", borderRadius: 999, background: "rgba(16,185,129,0.2)", border: `1px solid ${D.neon}`, fontFamily: fonts.mono, fontSize: 12, color: D.neon }}>
                ✓ Claim check passed
              </span>
            )}
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};

// ---------------------------------------------------------------- Module 03: Smart Lawyer Matching
export const Module3Matching: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const cards = [
    ["TM", "Adv. Tariq Mehmood", "Cheque bounce · Lahore", "95%"],
    ["SK", "Adv. Sadia Kanwal", "Civil recovery · Punjab", "89%"],
    ["IH", "Adv. Imran Haider", "Criminal · Lahore", "84%"],
  ];

  return (
    <ModuleFrame
      idx={2}
      dur={dur}
      title="Smart Lawyer Matching"
      desc="Suggests suitable lawyers based on case type, specialization, and location — so clients reach the right expert faster."
      pills={["Case-type fit", "Location aware", "Verified profiles"]}
      windowTitle="Lawyer Matching"
    >
      <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
        <span style={{ padding: "6px 14px", borderRadius: 999, border: `1px solid ${D.borderBright}`, fontFamily: fonts.mono, fontSize: 12, color: D.cyan }}>Case: Cheque bounce</span>
        <span style={{ padding: "6px 14px", borderRadius: 999, border: `1px solid ${D.neon}`, fontFamily: fonts.mono, fontSize: 12, color: D.neon }}>Location: Lahore</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {cards.map(([ini, name, spec, score], i) => {
          const op = interpolate(frame, [10 + i * 14, 24 + i * 14], [0, 1], clamp);
          return (
            <div key={name} style={{ padding: "18px 20px", borderRadius: 16, background: i === 0 ? "rgba(44,229,167,0.12)" : D.cardSoft, border: i === 0 ? `1.5px solid ${D.neon}` : `1px solid ${D.border}`, display: "flex", alignItems: "center", gap: 16, opacity: op }}>
              <div style={{ width: 46, height: 46, borderRadius: 12, background: "rgba(44,229,167,0.18)", border: `1px solid ${D.borderBright}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: fonts.mono, fontWeight: 700, color: D.cyan }}>
                {ini}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: fonts.sans, fontSize: 19, fontWeight: 700, color: D.text }}>{name}</div>
                <div style={{ fontFamily: fonts.mono, fontSize: 12.5, color: D.muted, marginTop: 3 }}>{spec}</div>
              </div>
              <div style={{ fontFamily: fonts.mono, fontSize: 22, fontWeight: 700, color: i === 0 ? D.cyan : D.neon }}>{score}</div>
            </div>
          );
        })}
      </div>
    </ModuleFrame>
  );
};

// ---------------------------------------------------------------- Module 04: Appointments & Case Management
export const Module4Cases: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  return (
    <ModuleFrame
      idx={3}
      dur={dur}
      title="Appointments & Case Management"
      desc="Handles consultation bookings, upcoming hearing dates, case timelines, and client-lawyer communication in one clean place."
      pills={["Bookings", "Hearing reminders", "Case timeline"]}
      windowTitle="Case Dashboard"
    >
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ padding: "18px 20px", borderRadius: 16, background: "rgba(44,229,167,0.10)", border: `1px solid ${D.neon}` }}>
            <div style={{ fontFamily: fonts.mono, fontSize: 11, color: D.neon, marginBottom: 4 }}>CONSULTATION</div>
            <div style={{ fontFamily: fonts.sans, fontSize: 19, fontWeight: 700, color: D.text }}>Adv. Tariq Mehmood</div>
            <div style={{ fontFamily: fonts.mono, fontSize: 13, color: D.muted, marginTop: 4 }}>Tue 22 Dec · 4:30 PM</div>
          </div>
          <div style={{ padding: "18px 20px", borderRadius: 16, background: D.cardSoft, border: `1px solid ${D.borderBright}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontFamily: fonts.mono, fontSize: 11, color: D.cyan }}>NEXT HEARING</span>
              <span style={{ fontFamily: fonts.mono, fontSize: 11, padding: "3px 10px", borderRadius: 999, background: "rgba(44,229,167,0.18)", color: D.neon }}>Reminder on</span>
            </div>
            <div style={{ fontFamily: fonts.sans, fontSize: 19, fontWeight: 700, color: D.text, marginTop: 4 }}>Civil Court Lahore</div>
            <div style={{ fontFamily: fonts.mono, fontSize: 13, color: D.muted, marginTop: 4 }}>Tue 12 Jan · 10:00 AM</div>
          </div>
          {frame >= 36 && (
            <div style={{ padding: "14px 18px", borderRadius: 14, background: "rgba(5,19,15,0.9)", border: `1px solid ${D.border}`, fontFamily: fonts.sans, fontSize: 15, color: D.muted }}>
              Message: <span style={{ color: D.text }}>“Please attach bank return slip before hearing.”</span>
            </div>
          )}
        </div>
        <div style={{ padding: "18px 20px", borderRadius: 16, background: D.cardSoft, border: `1px solid ${D.border}` }}>
          <div style={{ fontFamily: fonts.mono, fontSize: 11, color: D.muted, marginBottom: 14 }}>CASE TIMELINE</div>
          {[["Case opened", "Done", true], ["Legal notice sent", "Done", true], ["Hearing scheduled", "Active", true], ["Decision", "Pending", false]].map(([t, s, ok]) => (
            <div key={String(t)} style={{ display: "flex", gap: 12, alignItems: "flex-start", marginBottom: 16 }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", marginTop: 6, background: ok ? D.neon : D.dim }} />
              <div>
                <div style={{ fontFamily: fonts.sans, fontSize: 16, fontWeight: 600, color: ok ? D.text : D.dim }}>{t}</div>
                <div style={{ fontFamily: fonts.mono, fontSize: 11, color: ok ? D.cyan : D.dim }}>{s}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </ModuleFrame>
  );
};

// ---------------------------------------------------------------- Module 05: Lawyer AI Tools
export const Module5Lawyer: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const drafting = frame >= dur * 0.48;
  return (
    <ModuleFrame
      idx={4}
      dur={dur}
      title="Lawyer AI Tools"
      desc="Cited legal research with automatic claim checking, plus AI-assisted drafting across ~44 templates — always reviewed and edited by the lawyer."
      pills={["Cited research", "~44 templates", "Lawyer-in-the-loop"]}
      windowTitle="Lawyer Workspace"
    >
      <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
        <span style={{ padding: "7px 18px", borderRadius: 999, fontFamily: fonts.mono, fontSize: 13, background: !drafting ? D.neon : "transparent", color: !drafting ? "#03130F" : D.muted, border: `1px solid ${D.borderBright}`, fontWeight: !drafting ? 700 : 400 }}>
          Research &amp; Citations
        </span>
        <span style={{ padding: "7px 18px", borderRadius: 999, fontFamily: fonts.mono, fontSize: 13, background: drafting ? D.neon : "transparent", color: drafting ? "#03130F" : D.muted, border: `1px solid ${D.borderBright}`, fontWeight: drafting ? 700 : 400 }}>
          Drafting (~44 Templates)
        </span>
      </div>

      {!drafting ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {[
            ["STATUTE", "Punjab Rented Premises Act, 2009 §15", "Supported"],
            ["STATUTE", "Punjab Rented Premises Act, 2009 §13", "Supported"],
            ["CASE LAW", "LHC 2025 — Eviction grounds cited", "Supported"],
          ].map(([tag, text, badge]) => (
            <div key={text} style={{ padding: "18px 20px", borderRadius: 14, background: D.cardSoft, border: `1px solid ${D.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontFamily: fonts.mono, fontSize: 11, color: D.neon }}>{tag}</div>
                <div style={{ fontFamily: fonts.sans, fontSize: 18, fontWeight: 600, color: D.text, marginTop: 3 }}>{text}</div>
              </div>
              <span style={{ padding: "5px 12px", borderRadius: 999, background: "rgba(44,229,167,0.16)", border: `1px solid ${D.neon}`, fontFamily: fonts.mono, fontSize: 12, color: D.cyan }}>
                ✓ {badge}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          {["Legal Notice", "Rent Agreement", "Power of Attorney", "Affidavit", "Sale Deed", "NDA", "Partnership Deed", "Bail Application"].map((tpl, i) => (
            <div key={tpl} style={{ padding: "15px 18px", borderRadius: 12, background: i === 0 ? "rgba(44,229,167,0.16)" : D.cardSoft, border: i === 0 ? `1.5px solid ${D.neon}` : `1px solid ${D.border}`, fontFamily: fonts.sans, fontSize: 17, fontWeight: 600, color: D.text }}>
              {tpl}
            </div>
          ))}
          <div style={{ gridColumn: "1 / -1", padding: "12px 18px", borderRadius: 12, background: "rgba(44,229,167,0.10)", border: `1px solid ${D.neon}`, fontFamily: fonts.mono, fontSize: 13, color: D.cyan }}>
            ✓ AI draft ready — Lawyer review required before sending
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};

// ---------------------------------------------------------------- Module 06: Documents & Agreements
export const Module6Docs: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const reviewed = frame >= dur * 0.5;
  return (
    <ModuleFrame
      idx={5}
      dur={dur}
      title="Documents & Agreements"
      desc="Generate simple legal notices and agreements, send them to a lawyer for review, and track every version in one secure vault."
      pills={["Client drafting", "Lawyer review", "Secure sharing"]}
      windowTitle="Documents"
    >
      <div style={{ display: "flex", gap: 16, marginBottom: 22 }}>
        {["Draft", "Lawyer review", "Ready to share"].map((st, i) => {
          const active = i === 0 || (i === 1 && reviewed) || (i === 2 && frame >= dur * 0.72);
          return (
            <div key={st} style={{ flex: 1, padding: "10px 14px", borderRadius: 10, background: active ? "rgba(44,229,167,0.18)" : D.cardSoft, border: `1px solid ${active ? D.neon : D.border}`, fontFamily: fonts.mono, fontSize: 13, color: active ? D.cyan : D.dim, textAlign: "center" }}>
              {active ? "✓ " : ""}{st}
            </div>
          );
        })}
      </div>

      {/* Document card preview */}
      <div style={{ padding: "26px 32px", borderRadius: 14, background: "rgba(240,248,244,0.96)", color: "#0B221B", display: "flex", flexDirection: "column", gap: 12, position: "relative" }}>
        <div style={{ fontFamily: fonts.serif, fontSize: 22, fontWeight: 700, textAlign: "center", letterSpacing: "0.04em" }}>
          LEGAL NOTICE — CHEQUE BOUNCE
        </div>
        <div style={{ height: 2, background: "rgba(11,34,27,0.15)" }} />
        <div style={{ fontFamily: fonts.sans, fontSize: 15, lineHeight: 1.55, color: "#1B3B31" }}>
          Notice under Section 489-F PPC &amp; Negotiable Instruments Act regarding dishonoured cheque amounting to <strong>PKR 250,000</strong>.
        </div>
        <div style={{ height: 10, width: "86%", borderRadius: 4, background: "rgba(11,34,27,0.12)" }} />
        <div style={{ height: 10, width: "74%", borderRadius: 4, background: "rgba(11,34,27,0.12)" }} />
        <div style={{ marginTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontFamily: fonts.mono, fontSize: 12, color: "#078F80" }}>Version 1 · Editable</span>
          {reviewed && (
            <span style={{ padding: "6px 14px", borderRadius: 8, border: "2px solid #078F80", fontFamily: fonts.mono, fontSize: 13, fontWeight: 700, color: "#078F80" }}>
              ✓ REVIEWED BY LAWYER
            </span>
          )}
        </div>
      </div>
    </ModuleFrame>
  );
};

// ---------------------------------------------------------------- Module 07: Admin Panel
export const Module7Admin: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const verified = frame >= dur * 0.45;
  return (
    <ModuleFrame
      idx={6}
      dur={dur}
      title="Admin Panel"
      desc="Approve verified lawyers, manage users and consultation payments, and control platform-wide AI and module settings."
      pills={["Lawyer verification", "Users & payments", "Module settings"]}
      windowTitle="Admin Console"
    >
      <div style={{ display: "grid", gridTemplateColumns: "1.15fr 0.85fr", gap: 20 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontFamily: fonts.mono, fontSize: 11, color: D.muted, marginBottom: 4 }}>VERIFICATION QUEUE</div>
          {[
            ["Adv. Bilal Ahmed", "Islamabad · Bar licence uploaded", true],
            ["Adv. Hira Javed", "Karachi · Review pending", false],
            ["Adv. Kamran Shah", "Lahore · Under verification", false],
          ].map(([name, info, isFirst]) => (
            <div key={String(name)} style={{ padding: "14px 16px", borderRadius: 12, background: D.cardSoft, border: `1px solid ${isFirst && verified ? D.neon : D.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <div>
                <div style={{ fontFamily: fonts.sans, fontSize: 16, fontWeight: 600, color: D.text }}>{name}</div>
                <div style={{ fontFamily: fonts.mono, fontSize: 11, color: D.dim, marginTop: 2 }}>{info}</div>
              </div>
              <span style={{ padding: "5px 12px", borderRadius: 8, background: isFirst && verified ? D.neon : "rgba(44,229,167,0.14)", color: isFirst && verified ? "#03130F" : D.cyan, fontFamily: fonts.mono, fontSize: 12, fontWeight: 700 }}>
                {isFirst && verified ? "Verified" : "Review"}
              </span>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
          <div style={{ fontFamily: fonts.mono, fontSize: 11, color: D.muted, marginBottom: 4 }}>MODULE SETTINGS</div>
          {["AI Legal Chat", "Lawyer Matching", "AI Drafting", "Roman Urdu", "Payments"].map((s) => (
            <div key={s} style={{ padding: "11px 14px", borderRadius: 10, background: D.cardSoft, border: `1px solid ${D.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontFamily: fonts.sans, fontSize: 14, color: D.text }}>{s}</span>
              <div style={{ width: 36, height: 20, borderRadius: 999, background: D.neon, padding: 2, display: "flex", justifyContent: "flex-end" }}>
                <span style={{ width: 16, height: 16, borderRadius: "50%", background: "#03130F" }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </ModuleFrame>
  );
};
