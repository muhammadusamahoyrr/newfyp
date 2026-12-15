'use client';
/* THE CLIENT DASHBOARD'S PALETTE (2026-10-10): the same look as the lawyer's
 * document screens (lawyer/draftingTheme.js), as the client's OWN copy, so a
 * lawyer restyle can never recolour a client screen and this file can never
 * reach a lawyer screen.
 *
 * How it applies without touching any layout: the tokens below are CSS custom
 * properties scoped by [data-client-theme]. ClientApp puts that attribute on
 * <body> while the client dashboard is mounted (and removes it on unmount), so
 * dialogs portalled to <body> get the tokens too. `clientThemeOnTokens` then
 * points the theme object's NEUTRAL colours at the tokens; every screen keeps
 * reading `t.bg`, `t.card`, … exactly as before.
 *
 * Accent colours stay HEX: callers append an alpha to them (`${t.primary}33`),
 * which a var() cannot take. */
export const CLIENT_TOKENS_CSS = `@import url('https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&family=Literata:opsz,wght@7..72,500;7..72,600&family=JetBrains+Mono:wght@500&display=swap');
[data-client-theme]{--bg:#403E42;--bg-a:#403E42F5;--surface:#183840;--hover:#1E4550;--surface-2:#0F2429;--input:#16323A;--chip-n:rgba(255,255,255,.08);--line:rgba(150,215,220,.11);--line-strong:rgba(150,215,220,.22);--ink:#F1F5F6;--muted:#BFCACC;--faint:#93A4A8;--brand-solid:linear-gradient(135deg,#3EE0A1,#2EC4D6);--brand-solid-hover:linear-gradient(135deg,#5BE8B1,#4BD0E0);--on-brand:#04212A;--brand-text:#5EE6B0;--hover-tint:rgba(62,224,161,.10);--hover-ink:#6FEBBB;--danger:#FF8A80;--danger-soft:rgba(255,138,128,.14);--glow:rgba(62,224,161,.05);--hover-line:rgba(62,224,161,.55);--focus:#5EE6B0;--brand-soft:rgba(62,224,161,.13);--teal:#3CCFE0;--teal-hover:#5CD9E8;--on-teal:#04212A;--teal-ink:#6ADDEB;--chip-on-bg:#F3F2F4;--chip-on-ink:#2A282C;--gold:#F2C35E;--c-contract:#8DB4F0;--c-petition:#7FD39F;--c-general:#A9B7BC;--shadow-rest:0 1px 0 rgba(255,255,255,.04) inset,0 2px 6px rgba(0,0,0,.22);--shadow:0 1px 0 rgba(255,255,255,.05) inset,0 20px 36px -18px rgba(0,0,0,.7)}
[data-client-theme][data-mode="light"]{--bg:#F1F0F3;--bg-a:#F1F0F3F5;--surface:#FFFFFF;--hover:#F7F6F9;--surface-2:#EBE9EE;--input:#FFFFFF;--chip-n:rgba(0,0,0,.07);--line:#DFDCE3;--line-strong:#C9C5CE;--ink:#1E1C21;--muted:#5A5660;--faint:#7F7B85;--brand-solid:linear-gradient(135deg,#0E8A5F,#0B7A8C);--brand-solid-hover:linear-gradient(135deg,#0B7550,#096878);--on-brand:#FFFFFF;--brand-text:#0E7A55;--hover-tint:rgba(14,138,95,.08);--hover-ink:#0E7A55;--danger:#B42318;--danger-soft:rgba(180,35,24,.08);--glow:rgba(62,224,161,.08);--hover-line:rgba(14,138,95,.5);--focus:#0E7A55;--brand-soft:rgba(14,138,95,.10);--teal:#0B7A8C;--teal-hover:#096878;--on-teal:#FFFFFF;--teal-ink:#0B7A8C;--chip-on-bg:#1A2E35;--chip-on-ink:#EAF2F4;--gold:#92650B;--c-contract:#2C5FA8;--c-petition:#0E7044;--c-general:#4F6269;--shadow-rest:0 1px 2px rgba(10,30,40,.06);--shadow:0 2px 4px rgba(10,30,40,.04),0 18px 34px -16px rgba(10,40,50,.28)}
[data-client-theme]{font-family:"Hanken Grotesk",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
[data-client-theme] .ch-tcard{transition:transform .28s cubic-bezier(.22,1,.36,1),box-shadow .28s ease,background .2s ease,border-color .2s ease;will-change:transform}
[data-client-theme] .ch-tcard:hover,[data-client-theme] .ch-tcard:focus-within{transform:translateY(-4px);background:var(--hover)!important;border-color:color-mix(in srgb,var(--brand-text) 40%,transparent)!important;box-shadow:0 18px 34px -18px color-mix(in srgb,var(--brand-text) 45%,#000)!important}
@media (prefers-reduced-motion:reduce){[data-client-theme] .ch-tcard{transition:background .2s,border-color .2s}[data-client-theme] .ch-tcard:hover,[data-client-theme] .ch-tcard:focus-within{transform:none}}
[data-client-theme] .ch-tcard .ch-ib{background:transparent!important;border:1px solid var(--line)!important;color:var(--muted)!important;transition:color .15s,border-color .15s}
[data-client-theme] .ch-tcard .ch-ib:hover{color:var(--brand-text)!important;border-color:color-mix(in srgb,var(--brand-text) 40%,transparent)!important}
[data-client-theme] .ch-card-use{background:var(--brand-solid)!important;color:var(--on-brand)!important;border:1px solid transparent!important;transition:background .18s,color .18s,border-color .18s}
[data-client-theme] .ch-tcard:hover .ch-card-use,[data-client-theme] .ch-tcard:focus-within .ch-card-use{background:var(--brand-solid)!important;color:var(--on-brand)!important;border-color:transparent!important}
[data-client-theme] .ch-tcard .ch-card-use:hover{background:var(--brand-solid-hover)!important}
[data-client-theme] .ch-chip{min-height:38px!important;padding:0 8px 0 16px!important;gap:10px!important;font-size:14px!important;border:1px solid transparent!important;background:var(--chip-n)!important;color:var(--ink)!important;transition:background .15s,color .15s}
[data-client-theme] .ch-chip:hover{background:var(--hover-tint)!important;color:var(--ink)!important}
[data-client-theme] .ch-chip[aria-pressed="true"]{background:var(--brand-solid)!important;color:var(--on-brand)!important;font-weight:700!important}
[data-client-theme] .ch-chip .n{min-width:22px;text-align:center;font-size:11.5px;font-weight:600;padding:2px 7px;border-radius:999px;background:var(--chip-n);color:var(--muted);box-sizing:border-box}
[data-client-theme] .ch-chip:hover .n{background:rgba(127,127,127,.2);color:var(--ink)}
[data-client-theme] .ch-chip[aria-pressed="true"] .n{background:rgba(4,33,42,.2);color:inherit}
[data-client-theme] .ch-pill-solid{background:linear-gradient(135deg,#12897f 0%,#1c9c66 100%)!important;color:#fff!important;border:1px solid transparent!important;border-radius:999px!important;font-weight:700!important;box-shadow:0 4px 14px rgba(28,156,102,.28);transition:filter .15s,box-shadow .15s}
[data-client-theme] .ch-pill-solid:hover{filter:brightness(1.08);box-shadow:0 6px 18px rgba(28,156,102,.36)}
[data-client-theme] .ch-pill-go{min-height:44px!important;height:44px;padding:0 14px 0 8px!important;gap:10px!important;font-size:14px!important}
[data-client-theme] .ch-pill-go .b{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.18);box-shadow:0 0 0 1px rgba(255,255,255,.12) inset}
[data-client-theme] .ch-pill-go .go{display:inline-flex;margin-left:2px;opacity:.85;transition:transform .2s ease,opacity .2s ease}
[data-client-theme] .ch-pill-go:hover .go{transform:translateX(3px);opacity:1}
[data-client-theme] .ch-search{border:1px solid var(--line)!important;box-shadow:var(--shadow-rest);transition:border-color .15s,box-shadow .15s}
[data-client-theme] .ch-search:hover{border-color:var(--hover-line)!important}
[data-client-theme] .ch-search:focus-within{border-color:var(--focus)!important;box-shadow:0 0 0 3px var(--brand-soft)}
[data-client-theme] .ch-search input::placeholder{color:var(--faint)}
[data-client-theme] .ch-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px}
[data-client-theme] .ch-stat{position:relative;display:grid;grid-template-columns:auto 1fr;grid-template-areas:"ic l" "v v" "s s";column-gap:12px;align-items:center;padding:18px 18px 16px;border-radius:20px;border:1px solid color-mix(in srgb,var(--c) 14%,var(--line));background:radial-gradient(120% 90% at 100% 0%,color-mix(in srgb,var(--c) 13%,transparent) 0%,transparent 55%),linear-gradient(180deg,color-mix(in srgb,var(--surface) 92%,#fff 8%),var(--surface));box-shadow:0 1px 0 rgba(255,255,255,.05) inset,0 10px 24px -18px rgba(0,0,0,.65);overflow:hidden;transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease}
[data-client-theme] .ch-stat:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--c) 45%,var(--line));box-shadow:0 1px 0 rgba(255,255,255,.06) inset,0 18px 32px -20px color-mix(in srgb,var(--c) 70%,#000)}
[data-client-theme] .ch-stat .ic{grid-area:ic;width:38px;height:38px;border-radius:12px;display:grid;place-items:center;color:var(--c);background:color-mix(in srgb,var(--c) 16%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,var(--c) 22%,transparent) inset}
[data-client-theme] .ch-stat .ic svg{transition:transform .35s cubic-bezier(.34,1.56,.64,1)}
[data-client-theme] .ch-stat:hover .ic svg{transform:scale(1.12) rotate(-6deg)}
[data-client-theme] .ch-stat .l{grid-area:l;font-size:13.5px;font-weight:600;color:var(--muted);line-height:1.25}
[data-client-theme] .ch-stat:hover .l{color:var(--ink)}
[data-client-theme] .ch-stat .v{grid-area:v;font:600 34px/1 "Literata",Georgia,serif;color:var(--ink);margin:16px 0 6px;letter-spacing:-.01em}
[data-client-theme] .ch-stat .s{grid-area:s;font-size:12.5px;color:var(--muted)}
[data-client-theme][data-mode="light"] .ch-stat,[data-client-theme] [data-mode="light"] .ch-stat{box-shadow:0 1px 2px rgba(10,30,40,.06)}
/* Date, time and drop-down boxes follow the app's theme (2026-12-09): nothing
   set it before, so the calendar icon stayed black on the dark theme. */
[data-client-theme] input[type="date"],[data-client-theme] input[type="time"],[data-client-theme] input[type="datetime-local"],[data-client-theme] select{color-scheme:dark}
[data-client-theme][data-mode="light"] input[type="date"],[data-client-theme][data-mode="light"] input[type="time"],[data-client-theme][data-mode="light"] input[type="datetime-local"],[data-client-theme][data-mode="light"] select{color-scheme:light}
[data-client-theme] input[type="date"],[data-client-theme] input[type="time"],[data-client-theme] input[type="datetime-local"]{cursor:pointer}
[data-client-theme] input::-webkit-calendar-picker-indicator{opacity:.9;cursor:pointer;padding:3px;border-radius:6px}
[data-client-theme] input::-webkit-calendar-picker-indicator:hover{opacity:1;background-color:var(--chip-n)}`;
/* `.ch-tcard`: a template card — on hover its border turns mint and it lifts to
 * the hover surface. `.ch-card-use`: its action, a mint outline until the card
 * is hovered or focused, then the brand gradient. `.ch-ib`: its round icon
 * buttons. (!important: the primitives set their colours inline.) */

/* THE REFINED CLIENT THEME (2026-10-16) — ONE SWITCH, FULLY REVERTABLE.
 *
 * Small, measured improvements on top of the palette above; nothing above is
 * changed. With the switch off (`CLIENT_THEME_REFINED = false`, or
 * NEXT_PUBLIC_CLIENT_THEME_REFINED=0 in .env.local) the client looks exactly as
 * it did, and the Theme menu goes back to the single Light/Dark item.
 *
 * What it fixes (WCAG contrast measured):
 *  - dark: the page (#403E42 grey) was LIGHTER than its cards (#183840) and a
 *    different hue, so cards sank into it (1.18:1). The page is now a deeper
 *    shade of the cards' own teal, and cards sit above it. Since 2026-11-23
 *    (user chose "preview jesa") the Dark choice uses the approved chat
 *    preview's colours: page #0E2024, sidebar/cards #16343A, inputs #17353B.
 *    Buttons and the System look are unchanged.
 *  - faint text: dark 4.1 -> 8.4:1, light 3.65 -> 5.6:1 (minimum 4.5).
 *  - light page: lavender-grey -> a light tint of the brand green.
 *  - light primary: white on #0E8A5F was 4.36:1 -> #0E7A55, 5.34:1.
 *  - the solid green pill: white on its light end was 3.5:1 -> 5.3:1.
 *  - buttons that put white text on mint (1.7:1) use the theme's own label
 *    colour instead: see `onPrimaryInk`.
 * Scoped by [data-refined], which the dashboard sets only while the switch is
 * on AND the client chose Light or Dark: "System" in the Theme menu is the
 * app's own original theme, drawn exactly as before (only `onPrimaryInk`, a
 * readability fix, applies there too). Each rule is more specific than the one
 * it overrides. */
export const CLIENT_THEME_REFINED =
    (typeof process === "undefined" || process.env?.NEXT_PUBLIC_CLIENT_THEME_REFINED !== "0");

/* Dark = the reference app's dark theme (2026-12-13, user: "reference website
 * jaisa same exact"). Values measured on aiattorney.com.pk/dashboard while
 * logged in: shell and cards #403E42, page #343237, ask box #222124, gray-700
 * borders, white ink, solid teal #0F766E buttons, Tailwind's
 * cubic-bezier(.4,0,.2,1) at 150 ms, no hover lift, shadow-sm -> shadow-md on
 * cards, 1px press, focus ring for the keyboard only. Two deliberate changes
 * for contrast: faint text #ADB3BC (theirs #9CA3AF is 4.2:1 on cards, 5.0:1
 * here) and button hover #0D7D76 (theirs #0D9488 is 3.7:1 with white).
 * The previous Dark (#0E2024 / #16343A) is in git history. */
/* Dark only (2026-12-13, findings 1-9 of the client walk-through): the
 * screens' own CSS still drew the old theme's gradients, glows, glossy cards
 * and cyan. Here they become the reference look: solid fills, no glow, flat
 * cards (hairline + shadow-sm), every button filled. Light and System never
 * match these selectors. !important: the module styles and inline styles it
 * replaces are written later or inline. */
const D = '[data-client-theme][data-refined]:not([data-mode="light"])';
const MAIN = "background:var(--brand-solid)!important;color:#fff!important;box-shadow:none!important;filter:none!important;border-color:transparent!important";
const MAIN_HOVER = "background:var(--brand-solid-hover)!important";
const GOLD = "background:#EDC982!important;color:#2A2006!important;box-shadow:none!important;filter:none!important;border-color:transparent!important";
const GRAD = "linear-gradient(90deg,#286C37,#10867F)";
const GRAD_HOVER = "linear-gradient(90deg,#2F7A40,#14958D)";
// The client's main action buttons, by class or by the inline fill they draw.
const MAIN_BTN_SEL = [
    ".ov-btn.go", ".ov-btn.cy", ".ov-need.calm .ov-btn", ".in-next", ".lh-ai-btn", ".lc-book", ".ds-new", ".cv-cta",
    ".ad-new", ".ad-go", ".al-new", ".lp-show", ".mlp-primary", ".ch-card-use", ".ch-pill-solid",
    "[style*=\"background: var(--brand-solid\"]", "[style*=\"background: var(--teal-solid\"]",
    "[style*=\"linear-gradient(135deg, rgb(18, 137, 127)\"]", "[style*=\"linear-gradient(135deg, rgb(62, 224, 161)\"]",
].join(",");
const FLAT = "background:var(--surface)!important;border-color:var(--line)!important;box-shadow:var(--shadow-rest)!important";
const FILLED = "background:color-mix(in srgb,var(--ink) 7%,var(--surface))!important;border:1px solid var(--line-strong)!important;color:var(--ink)!important";
// split on top-level commas only: [attribute] values ("rgb(18, 137, 127)")
// and :is(...) lists have their own
const splitTop = list => {
    const out = []; let depth = 0, cur = "";
    for (const ch of list) {
        if (ch === "(" || ch === "[") depth++;
        else if (ch === ")" || ch === "]") depth--;
        if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
    }
    return [...out, cur];
};
const SEARCH_WELL = "background:#222124!important;border-color:transparent!important;box-shadow:none!important;border-radius:10px!important;color:#fff";
const sel = list =>splitTop(list).map(x => `${D} ${x.trim()}`).join(",");
const CLIENT_DARK_FLAT_CSS = [
    // page behind everything, and the scrollbar (reference: teal at 45%)
    `body${D}{background:#343237}`,
    `${D} ::-webkit-scrollbar-thumb{background:rgba(15,118,110,.45)}`,
    `${D} ::-webkit-scrollbar-thumb:hover{background:rgba(15,118,110,.7)}`,
    `${D} .thin-scrollbar{scrollbar-color:rgba(15,118,110,.45) transparent}`,
    // 1. main actions: one solid teal, white label, no glow
    `${sel("[data-client-side] .cs-new,.ov-btn.go,.ov-need.calm .ov-btn,.in-next,.ad-new,.ad-go,.al-new,.lp-show,.mlp-primary,.lh-ai-btn,.lc-book,.ad-arrow,[style*=\"linear-gradient(135deg, rgb(18, 137, 127)\"],[style*=\"linear-gradient(135deg, rgb(62, 224, 161), rgb(46, 196, 214)\"]")}{${MAIN}}`,
    `${sel("[data-client-side] .cs-new:hover,.ov-btn.go:hover,.ov-need.calm .ov-btn:hover,.in-next:hover,.ad-new:hover,.ad-go:hover,.al-new:hover,.lp-show:hover,.mlp-primary:hover,.lh-ai-btn:hover,.lc-book:hover")}{${MAIN_HOVER}}`,
    // "New case" (option A, 2026-12-13): the active row's own gradient, so the
    // sidebar shows one green instead of flat #0F766E above a gradient row.
    `${sel("[data-client-side] .cs-new")}{background:linear-gradient(90deg,#286C37,#10867F)!important}`,
    `${sel("[data-client-side] .cs-new:hover")}{background:linear-gradient(90deg,#2F7A40,#14958D)!important}`,
    // Main buttons on every page (option B, 2026-12-13): the same gradient as
    // "New case", white label. Was flat #0F766E, with "Book a meeting" in mint
    // beside it. Selected chips and tabs keep their own look.
    `${sel(`:is(button,a):is(${MAIN_BTN_SEL}):not([aria-pressed],[aria-selected],[role="tab"],.ch-chip,.cv-tab,.ov-need:not(.calm) .ov-btn)`)}{background:${GRAD}!important;color:#fff!important;border-color:transparent!important;box-shadow:none!important;filter:none!important}`,
    `${sel(`:is(button,a):is(${MAIN_BTN_SEL}):not([aria-pressed],[aria-selected],[role="tab"],.ch-chip,.cv-tab,.ov-need:not(.calm) .ov-btn):not(:disabled):hover`)}{background:${GRAD_HOVER}!important}`,
    `${sel("[data-map-open]::before")}{background:var(--brand-solid-hover)!important}`,
    // waiting on you: flat gold
    `${sel(".ov-need:not(.calm) .ov-btn,.ad-need .ad-go")}{${GOLD}}`,
    // the round icon and the sidebar count: a soft amber tint, amber ink
    `${sel(".ov-need:not(.calm) .ov-badge")}{background:color-mix(in srgb,#EDC982 18%,var(--surface))!important;color:#EDC982!important;box-shadow:none!important}`,
    `${sel("[data-client-side] .cs-item:not(.on) .cs-badge.gold")}{background:color-mix(in srgb,#EDC982 20%,var(--surface))!important;color:#EDC982!important}`,
    `${sel(".ov-need:not(.calm) .ov-btn:hover")}{background:#F3D59E!important}`,
    // Intake case-type choices (2026-12-13 live check): same colour as their card
    // with a near-invisible line, they read as plain text, not buttons.
    `${sel(`.it-cat:not([aria-checked="true"])`)}{background:color-mix(in srgb,#FFFFFF 6%,var(--surface))!important;border-color:color-mix(in srgb,#FFFFFF 12%,transparent)!important}`,
    // "All my payments" on My Cases was an outline on the page: filled, teal "open" look.
    `${sel("[data-open-all-payments]")}{background:#0F766E!important;color:#fff!important;border-color:transparent!important}`,
    `${sel("[data-open-all-payments]:hover")}{background:#0D7D76!important}`,
    // Vault stat and folder cards (2026-12-13 live check): the same glossy 3D
    // gradient as the profile cards. Flat; the tilt motion stays.
    `${sel(".cv-stat,.cv-folder,[data-ag-dash] .ad-card,[data-ag-all] .al-table")}{background:var(--surface)!important;box-shadow:none!important}`,
    // Agreement templates (2026-12-13, user asked): flat cards like the rest of
    // Dark, and one green "Start from this" instead of a colour per category.
    `${sel("[data-ag-tpl] .tp-card:not(.blank)")}{background:var(--surface)!important;border-color:var(--line)!important;box-shadow:none!important}`,
    `${sel("[data-ag-tpl] .tp-card:not(.blank):hover")}{transform:none!important;border-color:color-mix(in srgb,var(--c) 45%,var(--line))!important;box-shadow:none!important}`,
    `${sel("[data-ag-tpl] .tp-use")}{background:${GRAD}!important;color:#fff!important;border-color:transparent!important;box-shadow:none!important}`,
    `${sel("[data-ag-tpl] .tp-card:hover .tp-use")}{background:${GRAD_HOVER}!important;color:#fff!important}`,
    // Profile / Account settings (2026-12-13 live check, "blur" report): glossy
    // glass cards (white top gradient, inset light + dark edges, big shadow) read
    // as blurred edges next to the flat reference Dark. Flat like every other page.
    `${sel("[data-profile-c] .pc-card")}{background:var(--surface)!important;border-color:var(--line)!important;box-shadow:none!important}`,
    `${sel("[data-profile-c] .pc-well")}{background:var(--surface-2)!important;border-color:var(--line)!important;box-shadow:none!important}`,
    `${sel("[data-profile-c] .pc-av")}{background:${GRAD}!important;color:#fff!important;box-shadow:none!important}`,
    // A button with its own tone (--a, e.g. red "Delete account…") keeps it, filled.
    `${sel(`[data-profile-c] .pc-btn[style*="--a"]:not(.go):not(.gd)`)}{background:color-mix(in srgb,var(--a) 18%,var(--surface))!important;border-color:color-mix(in srgb,var(--a) 45%,transparent)!important;color:var(--a)!important;box-shadow:none!important}`,
    `${sel(`[data-profile-c] button[style*="background: none"][style*="border: 1px solid"]`)}{background:color-mix(in srgb,#FFFFFF 11%,var(--surface))!important;border-color:color-mix(in srgb,#FFFFFF 16%,transparent)!important}`,
    `${sel(`[data-profile-c] button[style*="background: none"][style*="border: 1px solid rgb(240, 154, 143)"]`)}{background:color-mix(in srgb,#F09A8F 16%,var(--surface))!important;border-color:color-mix(in srgb,#F09A8F 45%,transparent)!important}`,
    `${sel("[data-profile-c] .pc-btn:not(.go):not(.gd):not([style*='--a'])")}{background:color-mix(in srgb,#FFFFFF 11%,var(--surface))!important;border-color:color-mix(in srgb,#FFFFFF 16%,transparent)!important;color:#FFFFFF!important;box-shadow:none!important}`,
    `${sel("[data-profile-c] .pc-btn:not(.go):not(.gd):not([style*='--a']):not(:disabled):hover")}{background:color-mix(in srgb,#FFFFFF 16%,var(--surface))!important}`,
    `${sel("[data-profile-c] .pc-btn.go,[data-profile-c] .pc-cta")}{background:${GRAD}!important;color:#fff!important;box-shadow:none!important;filter:none!important}`,
    `${sel("[data-profile-c] .pc-btn.go:not(:disabled):hover,[data-profile-c] .pc-cta:hover")}{background:${GRAD_HOVER}!important}`,
    `${sel("[data-profile-c] .pc-btn.gd")}{${GOLD};box-shadow:none!important;filter:none!important}`,
    // Search + filter bars (2026-12-13, user approved preview P7nQgqtNDVkrApgbfZTRuK):
    // the My Appointments look everywhere — one card (#403E42), every box a dark
    // well #222124 with no visible border, 40px, 10px corners, mint focus line.
    `${sel("[data-lawyers-tools]:not(.lt-areas)")}{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:14px 16px;box-sizing:border-box}`,
    `${sel(`[data-lawyers-tools] .lt-search,[data-lawyers-tools] :is(.lt-pill,.lt-icon):not([aria-pressed="true"]):not([data-open]),[data-case-filters] :is(input,select),[data-template-search],.cv-search,.al-search,.tp-search,input[aria-label="Search conversations"],[data-hub-filters] :is(input,select)`)}{${SEARCH_WELL}}`,
    `${sel("[data-lawyers-tools] .lt-search")}{height:40px!important}`,
    `${sel(`[data-lawyers-tools] :is(.lt-pill,.lt-icon):not([aria-pressed="true"]):not([data-open]):hover`)}{background:#2B2A2E!important;transform:none!important}`,
    `${sel(`[data-lawyers-tools] .lt-search:focus-within,[data-template-search]:focus-within,.cv-search:focus-within,.al-search:focus-within,.tp-search:focus-within,[data-case-filters] :is(input,select):focus,[data-hub-filters] :is(input,select):focus,input[aria-label="Search conversations"]:focus`)}{box-shadow:0 0 0 1px #8FD9C3!important;outline:none!important}`,
    // open / go somewhere: flat teal fill
    `${sel(".ov-btn.cy")}{background:var(--teal-solid)!important;color:var(--on-teal-solid)!important;box-shadow:none!important}`,
    // brand marks that were gradients: solid
    `${sel("[data-client-side] .cs-av,.ov-date b,.ov-bar i,.in-rstep[aria-current] .num,.in-done-ic,.in-done2 .ok,.in-mic")}{background:var(--brand-solid)!important;color:#fff!important;box-shadow:none!important}`,
    `${sel(".in-rstep[data-done]::before,.in-rstep[aria-current]::before")}{background:var(--brand-solid)!important}`,
    `${sel(".lc-av,.lm-av")}{background:color-mix(in srgb,var(--brand-text) 16%,var(--surface))!important;color:var(--brand-text)!important}`,
    // 2-3. glossy cards become flat cards
    `${sel(".ad-card,.in-card,.in-open,.in-done,[data-lawyers-panel],.ov-appt")}{${FLAT}}`,
    `${sel(".ad-card:hover,.ov-stat:hover")}{transform:none!important;box-shadow:var(--shadow)!important;border-color:var(--line-strong)!important}`,
    // option A: the card stays grey (a gold tint turned it brown), faint amber outline
    `${sel(".ov-need:not(.calm),.ad-need")}{background:var(--surface)!important;border-color:color-mix(in srgb,#EDC982 32%,transparent)!important;box-shadow:none!important}`,
    `${sel(".in-role,.in-prov")}{background:color-mix(in srgb,var(--c) 6%,var(--surface))!important;box-shadow:none!important}`,
    `${sel(".in-role:hover,.in-prov:hover")}{background:color-mix(in srgb,var(--c) 10%,var(--hover))!important}`,
    `${sel(".in-role[aria-checked=\"true\"],.in-prov[aria-checked=\"true\"]")}{background:color-mix(in srgb,var(--c) 16%,var(--surface))!important}`,
    `${sel(".in-role::after,.in-prov::after")}{display:none!important}`,
    // 5. the ask box is the darkest, roundest thing on the page
    `${sel("[data-chat-box]")}{background:var(--input)!important;border-radius:24px!important;box-shadow:var(--shadow-rest)!important}`,
    `${sel("[data-chat-box]:focus-within")}{box-shadow:0 0 0 3px var(--brand-soft)!important}`,
    // empty progress steps: neutral, not the blue-grey border colour
    `${sel(".ov-stages i:not([data-on]):not([data-now]),.in-qbars i:not([data-on]):not([data-now])")}{background:color-mix(in srgb,var(--ink) 12%,transparent)!important}`,
    `${sel(".ov-stages i[data-now],.in-qbars i[data-now]")}{background:linear-gradient(90deg,var(--brand-text) 50%,color-mix(in srgb,var(--ink) 12%,transparent) 50%)!important}`,
    // glows left on brand buttons (drafts side, chat's New Chat), the map button
    `${sel(".ds-new,button[style*=\"0px 4px 16px\"]")}{box-shadow:none!important}`,
    `${sel(".ds-edge")}{box-shadow:0 0 0 3px var(--bg)!important}`,
    `${sel("[data-map-open]")}{background:color-mix(in srgb,var(--ink) 7%,var(--surface))!important;border-color:var(--line-strong)!important;box-shadow:none!important}`,
    // 9. border-only buttons get a fill
    `${sel(".ov-btn:not(.go):not(.cy):not(.tl):not(.chat)")}{${FILLED}}`,
    `${sel(".lt-pill,.ch-tcard .ch-ib,[data-chat-welcome] .cw-q button,:is(button,a)[style*=\"background: transparent\"]:is([style*=\"px solid\"],[style*=\"px dashed\"]),:is(button,a)[style*=\"background: none\"]:is([style*=\"px solid\"],[style*=\"px dashed\"])")}{background:color-mix(in srgb,var(--ink) 7%,var(--surface))!important}`,
    `${sel(".lt-pill:hover,.ch-tcard .ch-ib:hover,[data-chat-welcome] .cw-q button:hover,:is(button,a)[style*=\"background: transparent\"]:is([style*=\"px solid\"],[style*=\"px dashed\"]):hover,:is(button,a)[style*=\"background: none\"]:is([style*=\"px solid\"],[style*=\"px dashed\"]):hover")}{background:color-mix(in srgb,var(--ink) 12%,var(--surface))!important}`,
].join("\n");

export const CLIENT_REFINED_CSS = `
[data-client-theme][data-refined]:not([data-mode="light"]){--bg:#343237;--bg-a:#343237F5;--surface:#403E42;--hover:#4A484B;--surface-2:#38363A;--input:#222124;--chip-n:rgba(255,255,255,.05);--line:#374151;--line-strong:rgba(255,255,255,.2);--ink:#FFFFFF;--muted:#D9D8D9;--faint:#ADB3BC;--brand-solid:#0F766E;--brand-solid-hover:#0D7D76;--on-brand:#FFFFFF;--brand-text:#8FD9C3;--hover-tint:rgba(255,255,255,.10);--hover-ink:#8FD9C3;--glow:transparent;--hover-line:rgba(255,255,255,.2);--focus:#5EEAD4;--brand-soft:rgba(15,118,110,.25);--shadow-rest:0 1px 2px rgba(0,0,0,.05);--shadow:0 4px 6px -1px rgba(0,0,0,.1),0 2px 4px -2px rgba(0,0,0,.1);--ez:cubic-bezier(.4,0,.2,1);--teal:#7DD3C8;--teal-hover:#95DDD3;--on-teal:#042F2E;--teal-ink:#7DD3C8;--teal-solid:#7DD3C8;--on-teal-solid:#042F2E;--teal-solid-shadow:none;--icon-btn:rgba(255,255,255,.06);--icon-btn-line:1px solid rgba(255,255,255,.08);--prompt-well:#222124;--doc-card:#403E42;--gold:#EDC982}
[data-client-theme][data-refined][data-mode="light"]{--bg:#EEF3F1;--bg-a:#EEF3F1F5;--faint:#625E68;--brand-text:#0E7A55}
[data-client-theme][data-refined] .ch-pill-solid{background:linear-gradient(135deg,#0E7468 0%,#137A52 100%)!important}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-pill-solid{background:var(--brand-solid)!important;box-shadow:none;transition:background-color .15s var(--ez)}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-pill-solid:hover{background:var(--brand-solid-hover)!important;filter:none;box-shadow:none}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-card-use:hover{background:var(--brand-solid-hover)!important}
[data-client-theme][data-refined]:not([data-mode="light"]) :is(.ch-pill-solid,.ch-card-use,.ch-chip):active{transform:translateY(1px)}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-tcard{transition:background-color .15s var(--ez),border-color .15s var(--ez),box-shadow .15s var(--ez);will-change:auto}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-tcard:hover,[data-client-theme][data-refined]:not([data-mode="light"]) .ch-tcard:focus-within{transform:none;background:var(--hover)!important;border-color:var(--line-strong)!important;box-shadow:var(--shadow)!important}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-stat{border-radius:16px;border:1px solid var(--line);background:var(--surface);box-shadow:var(--shadow-rest);transition:box-shadow .15s var(--ez),border-color .15s var(--ez)}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-stat:hover{transform:none;border-color:var(--line-strong);box-shadow:var(--shadow)}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-stat:hover .ic svg{transform:none}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-stat .v{font-family:inherit;font-weight:700;letter-spacing:-.02em}
[data-client-theme][data-refined]:not([data-mode="light"]) .ch-search:focus-within{border-color:var(--line-strong)!important;box-shadow:0 0 0 3px var(--brand-soft)}
[data-client-theme][data-refined]:not([data-mode="light"]) :is(button,a,[role="button"]):focus-visible{outline:2px solid var(--focus);outline-offset:2px}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-client-side] .cs-item.on{background:linear-gradient(90deg,#286C37,#10867F);border-radius:8px;box-shadow:0 1px 2px rgba(0,0,0,.05)}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-client-side] .cs-item:not(.on):not(.off):hover{background:linear-gradient(90deg,#286C37,#10867F);color:#fff;border-radius:8px}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-client-side] .cs-item:not(.on):not(.off):hover .cs-ic{color:#fff}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-client-side] :is(.cs-item,.cs-ic){transition:color .2s var(--ez),background-color .2s var(--ez)}
@media (prefers-reduced-motion:reduce){[data-client-theme][data-refined] :is(.ch-pill-solid,.ch-card-use,.ch-chip):active{transform:none}}
${CLIENT_DARK_FLAT_CSS}
.aPageIn{animation:aaiPageIn .3s ease-out both}
/* The page already rises in; a module's own older 24px rise (Documents) moved
   the header a second time, ~30px in all (2026-12-13). */
.aPageIn .aFadeUp{animation:none}
@keyframes aaiPageIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.aai-skel i{display:block;max-width:100%;border-radius:12px;background:color-mix(in srgb,var(--ink,#fff) 8%,transparent);animation:aaiPulse 2s cubic-bezier(.4,0,.6,1) infinite}
@keyframes aaiPulse{50%{opacity:.5}}
@media (prefers-reduced-motion:reduce){.aPageIn,.aai-skel i{animation:none}}
/* Refined Dark motion, like the reference app: list rows arrive one after
   another (300ms ease-out, small step, capped at 8), and the AI Chat welcome
   rises in. "backwards" fill so nothing is held after the animation ends. */
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder){animation:aaiRowIn .3s ease-out backwards}
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder):nth-child(2){animation-delay:60ms}
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder):nth-child(3){animation-delay:120ms}
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder):nth-child(4){animation-delay:180ms}
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder):nth-child(5){animation-delay:240ms}
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder):nth-child(6){animation-delay:300ms}
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder):nth-child(7){animation-delay:360ms}
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder):nth-child(8){animation-delay:420ms}
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder):nth-child(n+9){animation-delay:420ms}
/* Refined Dark page entry: a clear rise that eases to a stop (QA 2026-12-13:
   the 6px fade read as "no animation"; an overshoot + scale then read as a
   jolt at the end, so no overshoot and no scale). Uses translate/scale properties, not
   transform, so fixed popups inside the page are never offset afterwards. */
[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn{animation:aaiPageInD .55s cubic-bezier(.22,1,.36,1) both}
@keyframes aaiPageInD{from{opacity:0;translate:0 14px}to{opacity:1;translate:none}}
@property --aai-k{syntax:"<number>";inherits:false;initial-value:1}
/* The typed answer's soft bottom fade lets go gently when typing ends. */
[data-reveal-settle]{animation:aaiUnmask .7s cubic-bezier(.22,1,.36,1) forwards}
@keyframes aaiUnmask{from{--aai-k:1}to{--aai-k:0}}
/* AI Chat: each message glides in (user from the right, answer from below);
   the "thinking" bubble fades in. Slower and softer than page motion. */
[data-client-theme][data-refined]:not([data-mode="light"]) [data-msg-role]{animation:aaiMsgIn .6s cubic-bezier(.22,1,.36,1) backwards}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-msg-role="user"]{animation-name:aaiMsgInUser}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-typing]{animation:aaiMsgIn .5s cubic-bezier(.22,1,.36,1) backwards}
/* What follows an answer (checks, sources, actions, the lawyer card) is hidden
   while the answer types out; when it appears it glides in, one after another. */
[data-client-theme][data-refined]:not([data-mode="light"]) [data-msg-role="ai"] [data-bubble] ~ *{animation:aaiMsgIn .55s cubic-bezier(.22,1,.36,1) backwards}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-msg-role="ai"] [data-bubble] ~ :nth-child(3){animation-delay:90ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-msg-role="ai"] [data-bubble] ~ :nth-child(4){animation-delay:180ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-msg-role="ai"] [data-bubble] ~ :nth-child(n+5){animation-delay:270ms}
@keyframes aaiMsgIn{from{opacity:0;translate:0 14px}to{opacity:1;translate:none}}
@keyframes aaiMsgInUser{from{opacity:0;translate:14px 6px}to{opacity:1;translate:none}}
@media (prefers-reduced-motion:reduce){[data-client-theme][data-refined]:not([data-mode="light"]) :is([data-msg-role],[data-typing],[data-msg-role] [data-bubble] ~ *){animation:none!important}}
/* Notifications drawer: the backdrop fades, the panel glides in without
   overshooting past the screen edge, and the list arrives one row at a time. */
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-backdrop]{animation:aaiFade .25s ease-out both}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer]{animation:aaiDrawerIn .45s cubic-bezier(.22,1,.36,1) both!important}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]{animation:aaiNotifIn .4s cubic-bezier(.22,1,.36,1) backwards}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]:nth-child(1){animation-delay:120ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]:nth-child(2){animation-delay:165ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]:nth-child(3){animation-delay:210ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]:nth-child(4){animation-delay:255ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]:nth-child(5){animation-delay:300ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]:nth-child(6){animation-delay:345ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]:nth-child(7){animation-delay:390ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]:nth-child(8){animation-delay:435ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-notif-drawer] [data-notification]:nth-child(n+9){animation-delay:480ms}
@keyframes aaiFade{from{opacity:0}to{opacity:1}}
@keyframes aaiDrawerIn{from{transform:translateX(100%)}to{transform:none}}
@keyframes aaiNotifIn{from{opacity:0;translate:16px 0}to{opacity:1;translate:none}}
@media (prefers-reduced-motion:reduce){[data-client-theme][data-refined]:not([data-mode="light"]) :is([data-notif-backdrop],[data-notif-drawer],[data-notif-drawer] [data-notification]){animation:none!important}}
/* Text that replaces a placeholder fades in instead of snapping. */
[data-client-theme][data-refined]:not([data-mode="light"]) .aai-swap{animation:aaiFade .4s ease-out both}
/* Sidebar: one highlight slides between items (the items keep their text
   colour; their own gradient is turned off while the slider is shown). */
[data-client-theme][data-refined]:not([data-mode="light"]) [data-client-side] .cs-slider{position:absolute;top:0;left:0;border-radius:8px;background:linear-gradient(90deg,#286C37,#10867F);box-shadow:0 1px 2px rgba(0,0,0,.05);pointer-events:none;z-index:0;transition:transform .42s cubic-bezier(.22,1,.36,1),width .3s cubic-bezier(.22,1,.36,1),height .3s cubic-bezier(.22,1,.36,1)}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-client-side] [data-has-slider] .cs-item{z-index:1}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-client-side] [data-has-slider] .cs-item.on{background:transparent!important;box-shadow:none!important}
@media (prefers-reduced-motion:reduce){[data-client-theme][data-refined]:not([data-mode="light"]) [data-client-side] .cs-slider{transition:none}}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-slide-line] [data-hub-tab]{border-bottom-color:transparent!important}
/* AI Chat history: the list just fades in, quickly and all together (the
   row-by-row rise read as slow motion). */
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-history] > *{animation:aaiFade .22s ease-out both}
/* Menus, dialogs and popovers pop in instead of appearing. */
[data-client-theme][data-refined]:not([data-mode="light"]) :is([role="dialog"],[role="menu"],[role="listbox"],.cs-menu){animation:aaiPop .3s cubic-bezier(.22,1,.36,1) backwards}
@keyframes aaiPop{from{opacity:0;translate:0 6px}to{opacity:1;translate:none}}
@media (prefers-reduced-motion:reduce){[data-client-theme][data-refined]:not([data-mode="light"]) :is(.aPageIn,[role="dialog"],[role="menu"],[role="listbox"],.cs-menu){animation:none!important}}
@keyframes aaiRowIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] > :not(style),[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] .cw-q button{animation:aaiWelcomeIn .45s cubic-bezier(.22,1,.36,1) backwards}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] > :nth-child(3){animation-delay:70ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] > :nth-child(4){animation-delay:140ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] .cw-q button:nth-child(1){animation-delay:180ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] .cw-q button:nth-child(2){animation-delay:230ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] .cw-q button:nth-child(3){animation-delay:280ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] .cw-q button:nth-child(4){animation-delay:330ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] .cw-q button:nth-child(5){animation-delay:380ms}
[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] .cw-q button:nth-child(6){animation-delay:430ms}
@keyframes aaiWelcomeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){[data-client-theme][data-refined]:not([data-mode="light"]) .aPageIn :is(tbody tr,.lc-card,.ov-stat,.hub-stat,.mb-pp,.ad-card,.tp-card,.cv-folder),[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] > *,[data-client-theme][data-refined]:not([data-mode="light"]) [data-chat-welcome] .cw-q button{animation:none!important}}
::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal}
::view-transition-new(root){animation:aai-theme-reveal .6s cubic-bezier(.4,0,.2,1)}
@keyframes aai-theme-reveal{from{clip-path:circle(0 at var(--aai-vt-x,50%) var(--aai-vt-y,50%))}to{clip-path:circle(var(--aai-vt-r,150vmax) at var(--aai-vt-x,50%) var(--aai-vt-y,50%))}}
body.aai-theme-anim [data-client-theme],body.aai-theme-anim [data-client-theme] *{transition:background-color .45s ease,color .45s ease,border-color .45s ease,fill .45s ease,stroke .45s ease!important}
@media (prefers-reduced-motion:reduce){::view-transition-new(root){animation:none}}
`;

/* The label colour for text on a `t.primary` fill. White on dark-theme mint is
 * unreadable (1.7:1); the theme's own on-brand colour is 9.9:1. Off-switch:
 * white, as before. */
export const onPrimaryInk = t => {
    if (!CLIENT_THEME_REFINED) return "#fff";
    // Dark: `t.primary` is a light accent (mint, or #8FD9C3 in the reference
    // Dark) while --on-brand is white for the solid teal fill, so text on a
    // `t.primary` fill takes dark ink (9.3:1 on #8FD9C3).
    if (t?.mode === "dark") return "#0B2A2D";
    return t?.onPrimaryFill || "#fff";
};

// The lawyer documents' brand: mint in dark, deep green in light.
const ACCENT = {
    dark: {
        primary: "#3EE0A1", primaryDim: "#2EC4D6",
        primaryGlow: "rgba(62,224,161,0.25)", primaryGlow2: "rgba(62,224,161,0.12)",
        badgePrimary: { bg: "rgba(62,224,161,0.13)", color: "#5EE6B0", border: "rgba(62,224,161,0.3)" },
        iconPrimary: { bg: "rgba(62,224,161,0.13)", color: "#5EE6B0" },
    },
    light: {
        primary: "#0E8A5F", primaryDim: "#0B7A8C",
        primaryGlow: "rgba(14,138,95,0.12)", primaryGlow2: "rgba(14,138,95,0.07)",
        badgePrimary: { bg: "rgba(14,138,95,0.10)", color: "#0E7A55", border: "rgba(14,138,95,0.22)" },
        iconPrimary: { bg: "rgba(14,138,95,0.10)", color: "#0E7A55" },
    },
};

// The reference app's dark accents (2026-12-13), only for the refined Dark
// choice: #8FD9C3 for accent text and icons, #10867F as the second tone. Solid
// fills come from --brand-solid (#0F766E) through `primaryFill`.
const REFERENCE_DARK_ACCENT = {
    primary: "#8FD9C3", primaryDim: "#10867F",
    // Soft amber (2026-12-13, option A): the old gold #F2C35E/#E6B566 was warm
    // and saturated against the cool grey + mint, and read as orange-brown.
    // Same pastel strength as the mint.
    warn: "#EDC982",
    primaryGlow: "rgba(143,217,195,0.22)", primaryGlow2: "rgba(143,217,195,0.10)",
    badgePrimary: { bg: "rgba(143,217,195,0.12)", color: "#8FD9C3", border: "rgba(143,217,195,0.28)" },
    iconPrimary: { bg: "rgba(15,118,110,0.25)", color: "#8FD9C3" },
};

export const clientMode = t => (t?.mode === "light" ? "light" : "dark");
/* True for the refined (reference) Dark choice, read off a resolved theme. */
export const isRefinedDark = t => clientMode(t) === "dark" && t?.primary === REFERENCE_DARK_ACCENT.primary;

export function clientThemeOnTokens(t, { refined = CLIENT_THEME_REFINED } = {}) {
    return {
        ...t,
        ...ACCENT[clientMode(t)],
        // Refined: the light primary darkened for readable white labels.
        ...(refined && clientMode(t) === "light" ? { primary: "#0E7A55" } : {}),
        ...(refined && clientMode(t) === "dark" ? REFERENCE_DARK_ACCENT : {}),
        onTokens: true,
        bg: "var(--bg)", surface: "var(--surface)", card: "var(--surface)", cardHi: "var(--surface-2)",
        border: "var(--line)", borderHi: "var(--line-strong)", text: "var(--ink)", textDim: "var(--ink)",
        textMuted: "var(--muted)", textFaint: "var(--faint)", inputBg: "var(--input)",
        navBg: "var(--bg-a)", grad1: "var(--brand-solid)",
        shadowCard: "var(--shadow-rest)", shadowHover: "var(--shadow)",
        // Read by the client primitives (shared/ui/primitives.jsx), each with a
        // fallback, so a theme without them draws exactly as before.
        primaryFill: "var(--brand-solid)", onPrimaryFill: "var(--on-brand)",
        chipBg: "var(--chip-n)", chipBorder: "transparent", ghostBorder: "var(--line-strong)",
    };
}

/* The palette's soft accents, for icon tiles: a tinted square with the ink on top. */
export const tint = (ink, pct = 14) => ({ background: `color-mix(in srgb, ${ink} ${pct}%, transparent)`, color: ink });
