/* LAWYER-OWNED COPY (2026-10-08). Forked from components/admin/themes.js (the client/admin palette) so lawyer screens can
 * change freely without touching the finalized client screens, which keep the
 * original. Change THIS file for the lawyer side; a fix both sides need must be
 * made in both (tests/docs_isolation). */
export const DARK = {
  // 2026-12-13: the client's Dark colours (page #343237, cards #403E42, accent
  // #8FD9C3, soft amber #EDC982). Was a teal set (#1A2E35 / #223A42 / #40F0DC).
  mode: "dark", bg: "#343237", surface: "#403E42", card: "#403E42", cardHi: "#4A484B",
  border: "#374151", borderHi: "#4B5563", primary: "#8FD9C3", primaryDim: "#10867F",
  primaryGlow: "rgba(143,217,195,0.22)", primaryGlow2: "rgba(143,217,195,0.10)",
  secondary: "#8FD9C3", text: "#FFFFFF", textDim: "#D9D8D9", textMuted: "#D9D8D9", textFaint: "#ADB3BC",
  success: "#4DD4A3", danger: "#FF6B7A", warn: "#EDC982", info: "#5AB3FF",
  shadowCard: "0 1px 2px rgba(0,0,0,0.05)",
  shadowHover: "0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)",
  grad1: "linear-gradient(90deg, #286C37 0%, #10867F 100%)",
  inputBg: "#222124", inputFocus: "rgba(143,217,195,0.12)", navBg: "#403E42",
  r: { sm: 6, md: 10, lg: 14, xl: 18 },
  badgePrimary: { bg: "rgba(143,217,195,0.12)", color: "#8FD9C3", border: "rgba(143,217,195,0.28)" },
  badgeSuccess: { bg: "rgba(77,212,163,0.15)", color: "#4DD4A3", border: "rgba(77,212,163,0.3)" },
  badgeDanger: { bg: "rgba(255,107,122,0.15)", color: "#FF6B7A", border: "rgba(255,107,122,0.3)" },
  badgeWarn: { bg: "rgba(237,201,130,0.18)", color: "#EDC982", border: "rgba(237,201,130,0.32)" },
  badgeInfo: { bg: "rgba(90,179,255,0.15)", color: "#5AB3FF", border: "rgba(90,179,255,0.3)" },
  badgeGray: { bg: "rgba(217,216,217,0.12)", color: "#D9D8D9", border: "rgba(217,216,217,0.25)" },
  iconWarn: { bg: "rgba(237,201,130,0.18)", color: "#EDC982" },
  iconSuccess: { bg: "rgba(77,212,163,0.15)", color: "#4DD4A3" },
  iconDanger: { bg: "rgba(255,107,122,0.15)", color: "#FF6B7A" },
  iconInfo: { bg: "rgba(90,179,255,0.15)", color: "#5AB3FF" },
  iconPrimary: { bg: "rgba(15,118,110,0.25)", color: "#8FD9C3" },
  iconGray: { bg: "rgba(217,216,217,0.12)", color: "#D9D8D9" },
};

export const LIGHT = {
  mode: "light", bg: "#F2F5F4", surface: "#FFFFFF", card: "#FFFFFF", cardHi: "#F8FAF9",
  border: "#E3ECEA", borderHi: "#C8D4D0", primary: "#1A3A42", primaryDim: "#1F4A54",
  primaryGlow: "rgba(26,58,66,0.1)", primaryGlow2: "rgba(26,58,66,0.07)",
  secondary: "#ACDFD7", text: "#1A2E35", textDim: "#2C4A54", textMuted: "#6B7E84", textFaint: "#9AAAB0",
  success: "#2E8A68", danger: "#D93654", warn: "#B07800", info: "#0868C0",
  shadowCard: "0 1px 3px rgba(26,46,53,0.05), 0 0 0 1px rgba(26,46,53,0.05)",
  shadowHover: "0 4px 20px rgba(26,46,53,0.10)",
  grad1: "linear-gradient(135deg, #1A3A42 0%, #40F0DC 100%)",
  inputBg: "#EDF1F0", inputFocus: "rgba(26,58,66,0.06)", navBg: "rgba(255,255,255,0.99)",
  r: { sm: 6, md: 10, lg: 14, xl: 18 },
  badgePrimary: { bg: "rgba(26,58,66,0.08)", color: "#1A3A42", border: "rgba(26,58,66,0.18)" },
  badgeSuccess: { bg: "rgba(46,138,104,0.1)", color: "#2E8A68", border: "rgba(46,138,104,0.22)" },
  badgeDanger: { bg: "rgba(217,54,84,0.1)", color: "#D93654", border: "rgba(217,54,84,0.22)" },
  badgeWarn: { bg: "rgba(176,120,0,0.12)", color: "#B07800", border: "rgba(176,120,0,0.22)" },
  badgeInfo: { bg: "rgba(8,104,192,0.1)", color: "#0868C0", border: "rgba(8,104,192,0.22)" },
  badgeGray: { bg: "rgba(107,126,132,0.1)", color: "#6B7E84", border: "rgba(107,126,132,0.22)" },
  iconWarn: { bg: "rgba(255,200,87,0.2)", color: "#B07800" },
  iconSuccess: { bg: "rgba(46,138,104,0.12)", color: "#2E8A68" },
  iconDanger: { bg: "rgba(217,54,84,0.12)", color: "#D93654" },
  iconInfo: { bg: "rgba(8,104,192,0.12)", color: "#0868C0" },
  iconPrimary: { bg: "rgba(26,58,66,0.1)", color: "#1A3A42" },
  iconGray: { bg: "rgba(107,126,132,0.12)", color: "#6B7E84" },
};
