/* Lawyer Dark = the client's Dark colours (2026-12-13, user approved the
 * preview). The shared tokens (draftingTheme.js, palette.js, the sidebar) carry
 * most of it; this layer catches what screens draw with their own hard-coded
 * mint / teal: main buttons, selected days, avatars, page-local variables.
 * Scoped to the lawyer shell while Dark is on ([data-dark-look] is set by
 * App.jsx only in Dark), so Light and the client app are never touched. */
const S = "[data-app-shell][data-dark-look]";
const GRAD = "linear-gradient(90deg,#286C37,#10867F)";
const GRAD_HOVER = "linear-gradient(90deg,#2F7A40,#14958D)";

// Main buttons (and a few "selected" marks) that hard-code the old mint gradient.
const MAIN = [
    ".dh-btn.use", ".lx-btn.mint", ".st-btn", ".pf-btn", ".pf-prev-cta", ".lt-btn", ".lt-count button.plus.on", ".lb-arrest button.on",
    ".al-btn.solid", ".ad-btn.primary", ".de-save", ".lc .lc-btn.primary",
    '[style*="linear-gradient(135deg, rgb(62, 224, 161)"]', '[style*="linear-gradient(135deg,#3EE0A1"]',
];
// Second buttons that hard-code the old light-cyan gradient ("Paste a list",
// Export, Open): the client's solid teal with a white label.
const TEAL = [".lx-btn.teal", ".ch-teal", ".ch-go", ".lc .lc-btn.go", ".lt-btn.teal", '[style*="rgb(138, 231, 242)"]', '[style*="#8AE7F2"]'];
const MARKS = [".mm-day.sel", ".rb-col.today .rb-colhead b", ".tg-head.today b", ".st-plan .tag", ".st-av", ".pf-av", ".pf-prev-av", ".st-bar i"];
// Search + filter boxes (2026-12-13, user approved preview P7nQgqtNDVkrApgbfZTRuK):
// the client's My Appointments look — a dark well #222124, no visible border,
// 40px, 10px corners, mint focus line; free-floating tool rows sit in a card.
const WELLS = [".ch-search", ".ch-fieldbtn", ".cl-search", ".cl-fieldbtn", ".ri-search", ".lv-search", ".al-search", ".dh-search", ".dh-select", ".cz-search", ".st-find", ".lt-in", ".lb-search"];
const TOOL_CARDS = ["[data-review-inbox] .ri-tools", "[data-lawyer-vault] .lv-tools"];
const list = (sels, suffix = "") => sels.map(x => `${S} ${x}${suffix}`).join(",");

export const LAWYER_DARK_LOOK_CSS = `
${list(MAIN)}{background:${GRAD}!important;color:#FFFFFF!important;border-color:transparent!important;box-shadow:none!important}
${list(MAIN, ":not(:disabled):hover")}{background:${GRAD_HOVER}!important}
${list(TEAL)}{background:#0F766E!important;color:#FFFFFF!important;border-color:transparent!important;box-shadow:none!important;filter:none!important}
${list(TEAL, ":not(:disabled):hover")}{background:#0D7D76!important}
${list(MARKS)}{background:${GRAD}!important;color:#FFFFFF!important}
${S} [data-ai-ws]:not([data-mode="light"]){--well:#222124;--input:#222124;--teal-line:#374151;--line-strong:rgba(255,255,255,.2);--faint:#ADB3BC;--mint:#8FD9C3;--grad:${GRAD};--on-grad:#FFFFFF}
${S} [data-ai-ws]:not([data-mode="light"]) .ai-new{box-shadow:none}
${S} .aai-ob:not([data-mode="light"]){--bg:#343237;--card:#403E42;--input:#222124;--line:#374151;--line-strong:rgba(255,255,255,.2);--ink:#FFFFFF;--muted:#D9D8D9;--faint:#ADB3BC;--brand:${GRAD};--on-brand:#FFFFFF;--brand-text:#8FD9C3;--brand-soft:rgba(143,217,195,.13);--focus:rgba(143,217,195,.28);--warn:#EDC982;--warn-soft:rgba(237,201,130,.13)}
${S} [data-dash-ws]{--dash-raise:#4A484B}
${S} [data-cases-ws] .cw-left-row,${S} [data-tools-ws] .lt-count,${S} [data-tools-ws] .lt-count.on,${S} [data-lx-page] .lx-watch{background:#4A484B!important}
${S} [data-tools-ws] .lt-count.on{box-shadow:inset 0 0 0 1.5px #8FD9C3!important}
${S} [data-sidebar] .ln-badge.pending,${S} [style*="background: rgb(242, 195, 94)"]{background:#EDC982!important}
${S} input[type="checkbox"],${S} input[type="radio"],${S} input[type="range"]{accent-color:#10867F!important}
${list(WELLS)}{background:#222124!important;border-color:transparent!important;box-shadow:none!important;border-radius:10px!important}
${list([".ch-search", ".ri-search", ".lv-search", ".al-search", ".dh-search", ".cz-search"])}{height:40px!important}
${list(WELLS.map(x => x + ":focus-within"))},${list([".dh-select", ".lt-in"].map(x => x + ":focus"))}{box-shadow:0 0 0 1px #8FD9C3!important}
${list([".ch-fieldbtn", ".cl-fieldbtn"].map(x => x + ":hover"))}{background:#2B2A2E!important}
${list(TOOL_CARDS)}{background:#403E42;border:1px solid #374151;border-radius:16px;padding:14px 16px}
${list([".la-btn.go", ".ai-send.on", ".lv-cta", ".lv-cta.k3d", ".ri-cta", ".rw-btn.rw-dl", ".rw-cta", ".dh-btn.primary", ".blank .dh-ic", ".ch-cta", ".cw-cta", ".al-btn.big", ".ai-edge"])}{box-shadow:none!important}
${list([".lv-cta", ".ri-cta", ".rw-cta", ".ch-cta", ".cw-cta"].map(x => x + ":hover"))}{transform:none!important;box-shadow:none!important}
${S} [data-ai-ws] .ai-send.on{color:#FFFFFF!important}
${S} [data-cases-ws] .cw-msg.mine .cw-bubble{--bub:#0F766E!important;color:#FFFFFF!important}
${list(['[style*="color: rgb(94, 230, 176)"]', '[style*="color: rgb(60, 207, 224)"]'])}{color:#8FD9C3!important}
${S} [data-appts-ws][data-mode="dark"],${S} [data-cases-home][data-mode="dark"]{--bg:#343237}
${S} [data-cases-home][data-mode="dark"] .ch-day{background:#222124}
${S} [data-cases-home][data-mode="dark"] .ch-day.today{background:color-mix(in srgb,#8FD9C3 10%,#222124)}
${S} [data-appts-ws] [style*="radial-gradient(120% 95% at 0% 0%"]{background:var(--surface)!important}
${S} [data-ai-ws] .ai-box{background:#222124!important;border-color:#374151!important;border-radius:24px!important}
${S} [data-ai-ws] .pop button{background:color-mix(in srgb,#FFFFFF 9%,var(--surface))!important;border-color:color-mix(in srgb,#FFFFFF 14%,transparent)!important;color:#FFFFFF!important}
${S} [data-ai-ws] .pop button:hover{background:color-mix(in srgb,#FFFFFF 14%,var(--surface))!important;color:#8FD9C3!important}
${S} [data-review-inbox] .ri-f{background:var(--surface)!important;box-shadow:none!important;border-color:color-mix(in srgb,var(--c) 35%,var(--line))!important}
${S} [data-review-inbox] .ri-f[aria-selected="true"]{background:color-mix(in srgb,var(--c) 9%,var(--surface))!important;border-color:color-mix(in srgb,var(--c) 70%,transparent)!important}
${S} [data-review-inbox] .ri-filter{background:#222124!important;border-color:transparent!important;border-radius:10px!important;box-shadow:none!important}
${S} [data-review-inbox] .ri-filter select{background:transparent!important}
${S} [data-review-inbox] .ri-btn:not(.primary):not(:disabled){background:color-mix(in srgb,#FFFFFF 11%,var(--surface))!important;border-color:color-mix(in srgb,#FFFFFF 16%,transparent)!important;color:#FFFFFF!important}
${S} [data-drafting-home] .dh-btn.ghost{background:color-mix(in srgb,#FFFFFF 11%,var(--surface))!important;border-color:color-mix(in srgb,#FFFFFF 16%,transparent)!important;color:#FFFFFF!important}
${S} [data-drafting-home] .dh-sc{background:var(--surface)!important;box-shadow:none!important}
${S} [data-drafting-home] .dh-sc:hover{background:#4A484B!important}
${S} [data-lawyer-vault] :is(.lv-stat,.lv-folder){background:var(--surface)!important;box-shadow:none!important}
${S} [data-lawyer-vault] .lv-sort{background:#222124!important;border-color:transparent!important;border-radius:10px!important;box-shadow:none!important}
${S} [data-lawyer-vault] .lv-sort select{background:transparent!important}
${S} [data-lawyer-agreements] .al-btn:not(.solid){background:#0F766E!important;border-color:transparent!important;color:#FFFFFF!important}
${S} [data-lawyer-agreements] .al-btn:not(.solid):hover{background:#0D7D76!important}
${S} button[style*="background: rgb(34, 33, 36)"]:not([aria-pressed="true"]):not([aria-selected="true"]){background:color-mix(in srgb,#FFFFFF 11%,var(--surface))!important;border-color:color-mix(in srgb,#FFFFFF 16%,transparent)!important}
${S} [data-profile-ws] .pf-hero{background-image:none!important}
${S} [data-appts-ws] .rb-trigger{background:color-mix(in srgb,#FFFFFF 11%,var(--surface))!important;border-color:color-mix(in srgb,#FFFFFF 16%,transparent)!important}
${S} [data-profile-ws] .pf-switch input:checked,${S} [data-settings-ws] .st-tick.on{background:#10867F!important;color:#FFFFFF!important}
${S} [data-profile-ws] .pf-area:not([aria-pressed="true"]){background:color-mix(in srgb,#FFFFFF 9%,var(--surface))!important;border-color:color-mix(in srgb,#FFFFFF 14%,transparent)!important;color:#FFFFFF!important}
${S} [data-profile-ws] .pf-miss button{background:color-mix(in srgb,#8FD9C3 14%,var(--surface))!important;border-color:color-mix(in srgb,#8FD9C3 35%,transparent)!important;color:#8FD9C3!important}
`;
