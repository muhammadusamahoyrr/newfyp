// Admin palettes (2026-12-05, admin redesign phase 1): aligned with the app's
// own tokens (the lawyer/client "drafting" palette) instead of the old neon
// cyan. Every key the existing admin screens read is kept; colours that screens
// suffix with a hex alpha (`${T.border}40`, `${T.danger}15`) stay plain hex.
// New keys (mint, teal, gold, …, fill) serve the new shared pieces in adminKit.
// Dark (2026-12-05): "Aurora glass", option G, built from the user's palette
// (#031716 #032F30 #0A7075 #0C969C #6BA3BE #274D60). Cards are see-through glass
// over a near-black teal page lit by a teal and a steel-blue glow; anything that
// floats (menus, drawers, modals) uses the solid `pop` colour instead.
// `border` stays plain hex: screens append a hex alpha to it.
export const AURORA = {
  mode: "dark", bg: "#041314", surface: "#0B1E1F", surface2: "#0A1B1C", card: "rgba(255,255,255,0.05)", cardHi: "rgba(255,255,255,0.08)",
  pop: "#0E2627",
  border: "#1F3A3C", borderHi: "#2C4F52", primary: "#22B3B9", primaryDim: "#0A7075",
  primaryGlow: "rgba(34,179,185,0.25)", primaryGlow2: "rgba(34,179,185,0.12)",
  secondary: "#6BA3BE", text: "#E8F4F4", textDim: "#D0E4E6", textMuted: "#A9C6D2", textFaint: "#7FB0C6",
  success: "#5FD3A6", danger: "#F09A8F", warn: "#E8C063", info: "#8BB8D6",
  mint: "linear-gradient(135deg,#0A7A80,#0A6A6F)", onMint: "#FFFFFF",
  teal: "linear-gradient(135deg,#7DB2CB,#5E97B4)", onTeal: "#041314", tealInk: "#7FE0E3",
  gold: "#E8C063", onGold: "#2A1D00", violet: "#B9A2F0", blue: "#8BB8D6", red: "#F09A8F",
  fill: "rgba(255,255,255,0.06)", fillHover: "rgba(12,150,156,0.18)",
  shadowCard: "inset 0 1px 0 rgba(255,255,255,.06), 0 20px 40px -24px rgba(0,0,0,.7)",
  shadowHover: "inset 0 1px 0 rgba(255,255,255,.08), 0 24px 44px -22px rgba(0,0,0,.8)",
  grad1: "linear-gradient(135deg,#0A7A80,#0A6A6F)",
  inputBg: "rgba(255,255,255,0.06)", inputFocus: "rgba(34,179,185,0.12)", navBg: "rgba(255,255,255,0.03)",
  r: { sm: 6, md: 10, lg: 14, xl: 18 },
  badgePrimary: { bg: "rgba(34,179,185,0.16)", color: "#7FE0E3", border: "rgba(34,179,185,0.32)" },
  badgeSuccess: { bg: "rgba(95,211,166,0.15)", color: "#5FD3A6", border: "rgba(95,211,166,0.3)" },
  badgeDanger: { bg: "rgba(240,154,143,0.16)", color: "#F09A8F", border: "rgba(240,154,143,0.3)" },
  badgeWarn: { bg: "rgba(232,192,99,0.18)", color: "#E8C063", border: "rgba(232,192,99,0.3)" },
  badgeInfo: { bg: "rgba(107,163,190,0.18)", color: "#8BB8D6", border: "rgba(107,163,190,0.32)" },
  badgeGray: { bg: "rgba(169,198,210,0.12)", color: "#A9C6D2", border: "rgba(169,198,210,0.25)" },
  iconWarn: { bg: "rgba(232,192,99,0.16)", color: "#E8C063" },
  iconSuccess: { bg: "rgba(95,211,166,0.15)", color: "#5FD3A6" },
  iconDanger: { bg: "rgba(240,154,143,0.16)", color: "#F09A8F" },
  iconInfo: { bg: "rgba(107,163,190,0.18)", color: "#8BB8D6" },
  iconPrimary: { bg: "rgba(12,150,156,0.24)", color: "#8FE6E9" },
  iconGray: { bg: "rgba(169,198,210,0.12)", color: "#A9C6D2" },
};

// Dark (2026-12-13): the client app's Dark colours, as the user approved in a
// preview: grey page #343237, cards/sidebar/menus #403E42, inputs #222124,
// lines #374151, green gradient main buttons, accent #8FD9C3, soft amber
// #EDC982. The old "Aurora glass" set above stays as the base System builds on.
export const DARK = {
  ...AURORA,
  mode: "dark", bg: "#343237", surface: "#403E42", surface2: "#38363A", card: "#403E42", cardHi: "#4A484B",
  pop: "#403E42",
  border: "#374151", borderHi: "#4B5563", primary: "#8FD9C3", primaryDim: "#10867F",
  primaryGlow: "rgba(143,217,195,0.22)", primaryGlow2: "rgba(143,217,195,0.10)",
  secondary: "#8FD9C3", text: "#FFFFFF", textDim: "#D9D8D9", textMuted: "#D9D8D9", textFaint: "#ADB3BC",
  success: "#5FD3A6", danger: "#F09A8F", warn: "#EDC982", info: "#8BB8D6",
  mint: "linear-gradient(90deg,#286C37,#10867F)", onMint: "#FFFFFF",
  teal: "#0F766E", onTeal: "#FFFFFF", tealInk: "#8FD9C3",
  gold: "#EDC982", onGold: "#2A2006",
  fill: "rgba(255,255,255,0.06)", fillHover: "rgba(255,255,255,0.10)",
  shadowCard: "0 1px 2px rgba(0,0,0,0.05)",
  shadowHover: "0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)",
  grad1: "linear-gradient(90deg,#286C37,#10867F)",
  inputBg: "#222124", inputFocus: "rgba(143,217,195,0.12)", navBg: "#403E42",
  badgePrimary: { bg: "rgba(143,217,195,0.12)", color: "#8FD9C3", border: "rgba(143,217,195,0.28)" },
  badgeWarn: { bg: "rgba(237,201,130,0.18)", color: "#EDC982", border: "rgba(237,201,130,0.32)" },
  badgeGray: { bg: "rgba(217,216,217,0.12)", color: "#D9D8D9", border: "rgba(217,216,217,0.25)" },
  iconWarn: { bg: "rgba(237,201,130,0.18)", color: "#EDC982" },
  iconPrimary: { bg: "rgba(15,118,110,0.25)", color: "#8FD9C3" },
  iconGray: { bg: "rgba(217,216,217,0.12)", color: "#D9D8D9" },
};

// Light (2026-12-05): the soft aqua / deep teal look the user chose for the
// dashboard, now on every admin page. Dark is unchanged for now.
export const LIGHT = {
  mode: "light", bg: "#DCEBE9", surface: "#F5FAF9", surface2: "#E3EFED", card: "#F6FBFA", cardHi: "#EBF5F3",
  border: "rgba(15,76,74,0.12)", borderHi: "rgba(15,76,74,0.24)", primary: "#0E8A5F", primaryDim: "#0B7A8C",
  primaryGlow: "rgba(14,138,95,0.18)", primaryGlow2: "rgba(14,138,95,0.08)",
  secondary: "#0B7A8C", text: "#173B3A", textDim: "#2A4C4A", textMuted: "#4F6B69", textFaint: "#71898A",
  success: "#0E7A55", danger: "#B3362B", warn: "#92650B", info: "#2C5FA8",
  mint: "linear-gradient(135deg,#0E8A5F,#0B7A8C)", onMint: "#FFFFFF",
  teal: "linear-gradient(135deg,#6ADDEB,#2EC4D6)", onTeal: "#04212A", tealInk: "#0B7A8C",
  gold: "#C9962B", onGold: "#FFFFFF", violet: "#6A4BB0", blue: "#2C5FA8", red: "#B3362B",
  fill: "rgba(15,76,74,0.06)", fillHover: "rgba(19,153,139,0.10)",
  shadowCard: "0 10px 30px -20px rgba(15,76,74,.35)",
  shadowHover: "0 14px 30px -16px rgba(15,76,74,.45)",
  grad1: "linear-gradient(135deg,#0E8A5F,#0B7A8C)",
  inputBg: "#FFFFFF", inputFocus: "rgba(14,138,95,0.06)", navBg: "#FFFFFF",
  r: { sm: 6, md: 10, lg: 14, xl: 18 },
  badgePrimary: { bg: "rgba(14,138,95,0.1)", color: "#0E7A55", border: "rgba(14,138,95,0.22)" },
  badgeSuccess: { bg: "rgba(14,138,95,0.1)", color: "#0E7A55", border: "rgba(14,138,95,0.22)" },
  badgeDanger: { bg: "rgba(179,54,43,0.1)", color: "#B3362B", border: "rgba(179,54,43,0.22)" },
  badgeWarn: { bg: "rgba(146,101,11,0.12)", color: "#92650B", border: "rgba(146,101,11,0.24)" },
  badgeInfo: { bg: "rgba(44,95,168,0.1)", color: "#2C5FA8", border: "rgba(44,95,168,0.22)" },
  badgeGray: { bg: "rgba(90,86,96,0.08)", color: "#5A5660", border: "rgba(90,86,96,0.2)" },
  iconWarn: { bg: "rgba(201,150,43,0.16)", color: "#92650B" },
  iconSuccess: { bg: "rgba(14,138,95,0.12)", color: "#0E7A55" },
  iconDanger: { bg: "rgba(179,54,43,0.12)", color: "#B3362B" },
  iconInfo: { bg: "rgba(44,95,168,0.12)", color: "#2C5FA8" },
  iconPrimary: { bg: "rgba(11,122,140,0.12)", color: "#0B7A8C" },
  iconGray: { bg: "rgba(90,86,96,0.1)", color: "#5A5660" },
};

// App (2026-12-06): "System" in the admin's Theme menu. The same look as the
// client and lawyer apps' own theme (client/clientTheme.js CLIENT_TOKENS_CSS,
// lawyer/draftingTheme.js): grey page #403E42, teal surfaces #183840, mint ->
// teal brand gradient, Literata page titles. A dark-family theme, so every
// `[data-mode="dark"]` rule applies too. `border` stays plain hex.
export const APP = {
  ...AURORA,
  mode: "dark", look: "app",
  bg: "#403E42", surface: "#183840", surface2: "#0F2429", card: "#183840", cardHi: "#1E4550", pop: "#16323A",
  border: "#2C4C53", borderHi: "#3D626A", primary: "#2EC4D6", primaryDim: "#1E8E9C",
  primaryGlow: "rgba(62,224,161,0.22)", primaryGlow2: "rgba(62,224,161,0.10)",
  secondary: "#3CCFE0", text: "#F1F5F6", textDim: "#DCE4E6", textMuted: "#BFCACC", textFaint: "#93A4A8",
  success: "#5EE6B0", danger: "#FF8A80", warn: "#F2C35E", info: "#8DB4F0",
  mint: "linear-gradient(135deg,#3EE0A1,#2EC4D6)", onMint: "#04212A",
  teal: "linear-gradient(135deg,#5CD9E8,#3CCFE0)", onTeal: "#04212A", tealInk: "#6ADDEB",
  gold: "#F2C35E", onGold: "#2A1D00", violet: "#B9A2F0", blue: "#8DB4F0", red: "#FF8A80",
  fill: "rgba(255,255,255,0.08)", fillHover: "rgba(62,224,161,0.10)",
  shadowCard: "0 1px 0 rgba(255,255,255,.04) inset, 0 2px 6px rgba(0,0,0,.22)",
  shadowHover: "0 1px 0 rgba(255,255,255,.05) inset, 0 20px 36px -18px rgba(0,0,0,.7)",
  grad1: "linear-gradient(135deg,#3EE0A1,#2EC4D6)",
  inputBg: "#16323A", inputFocus: "rgba(62,224,161,0.13)", navBg: "#183840",
  badgePrimary: { bg: "rgba(62,224,161,0.13)", color: "#5EE6B0", border: "rgba(62,224,161,0.30)" },
  badgeSuccess: { bg: "rgba(62,224,161,0.13)", color: "#5EE6B0", border: "rgba(62,224,161,0.30)" },
  badgeDanger: { bg: "rgba(255,138,128,0.14)", color: "#FF8A80", border: "rgba(255,138,128,0.30)" },
  badgeWarn: { bg: "rgba(242,195,94,0.16)", color: "#F2C35E", border: "rgba(242,195,94,0.30)" },
  badgeInfo: { bg: "rgba(141,180,240,0.16)", color: "#8DB4F0", border: "rgba(141,180,240,0.30)" },
  iconSuccess: { bg: "rgba(62,224,161,0.13)", color: "#5EE6B0" },
  iconPrimary: { bg: "rgba(60,207,224,0.16)", color: "#6ADDEB" },
};
