import { Easing, continueRender, delayRender } from "remotion";

// Same type families and the same stylesheet as the product
// (frontend/src/components/admin/AdminApp.jsx imports this Google Fonts CSS).
const FONTS_CSS =
  "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600&family=JetBrains+Mono:wght@500&family=Literata:opsz,wght@7..72,400;7..72,600&display=block";

if (typeof document !== "undefined" && !document.getElementById("promo-fonts")) {
  const handle = delayRender("Loading brand fonts");
  const link = document.createElement("link");
  link.id = "promo-fonts";
  link.rel = "stylesheet";
  link.href = FONTS_CSS;
  const done = () => continueRender(handle);
  link.onload = () => {
    Promise.all(
      ["600 40px Literata", "400 40px Literata", "500 20px 'Hanken Grotesk'", "600 20px 'Hanken Grotesk'", "500 20px 'JetBrains Mono'"].map(
        (f) => document.fonts.load(f),
      ),
    ).then(done, done);
  };
  link.onerror = done; // offline: fall back to Georgia / system-ui rather than hang
  document.head.appendChild(link);
}

export const fonts = {
  serif: "Literata, Georgia, serif",
  sans: "'Hanken Grotesk', system-ui, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, monospace",
};

// Brand palette. The film is built in the LIGHT theme, like the current app.
export const brand = {
  deepTeal: "#1A2E35",
  emerald: "#078F80",
  turquoise: "#40F0DC",
  offWhite: "#F7F8F6",
  navy: "#0F1C22",
};

export const light = {
  bg: brand.offWhite,
  bgDeep: "#ECEFEC", // floor / vignette tone under the screens
  surface: "#FFFFFF",
  ink: brand.deepTeal,
  inkSoft: "rgba(26,46,53,0.62)",
  line: "rgba(26,46,53,0.12)",
  accent: brand.emerald,
  // Turquoise is too pale on off-white for thin strokes; it is used as a fill
  // tint, and emerald carries the strokes.
  highlight: brand.turquoise,
  shadow: "0 40px 80px -30px rgba(15,28,34,0.35), 0 12px 24px -12px rgba(15,28,34,0.18)",
};

export const VIDEO = { width: 1920, height: 1080, fps: 30 };

// One easing and one spring for the whole film, so everything moves the same way.
export const ease = Easing.bezier(0.22, 1, 0.36, 1);
export const springConfig = { damping: 200, stiffness: 120, mass: 1 };

export const sec = (s: number) => Math.round(s * VIDEO.fps);
