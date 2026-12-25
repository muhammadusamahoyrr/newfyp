import React from "react";
import { brand, fonts, light } from "../theme";

/**
 * Shown in place of a recording that does not exist yet. Deliberately looks
 * like a placeholder, so a fake dashboard can never end up in the film.
 */
export const PendingFootage: React.FC<{ clipKey: string; label?: string }> = ({ clipKey, label }) => (
  <div
    style={{
      position: "absolute",
      inset: 0,
      background: `repeating-linear-gradient(135deg, ${light.bg} 0 22px, #EEF1EE 22px 44px)`,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 14,
      fontFamily: fonts.sans,
      color: light.ink,
      border: `2px dashed ${brand.emerald}`,
    }}
  >
    <div style={{ fontFamily: fonts.mono, fontSize: 18, letterSpacing: 2, color: brand.emerald }}>
      FOOTAGE PENDING
    </div>
    <div style={{ fontFamily: fonts.serif, fontSize: 40, fontWeight: 600 }}>{label ?? clipKey}</div>
    <div style={{ fontSize: 20, color: light.inkSoft }}>
      Set <b>clips.{clipKey}.file</b> in src/config/assets.ts
    </div>
  </div>
);
