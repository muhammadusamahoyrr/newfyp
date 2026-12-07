"use client";
/* Shown in place of a module the admin turned off (2026-12-06), e.g. when its
 * URL is opened directly. Theme-neutral: it inherits the page's colours. */
export default function ModuleOff({ label = "This feature" }) {
    return (
        <div data-module-off style={{ display: "grid", placeItems: "center", minHeight: "60vh", padding: 24 }}>
            <div style={{ maxWidth: 440, textAlign: "center" }}>
                <div aria-hidden="true" style={{ width: 64, height: 64, borderRadius: "50%", margin: "0 auto 16px", display: "grid", placeItems: "center",
                    background: "color-mix(in srgb, currentColor 10%, transparent)" }}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                </div>
                <h2 style={{ margin: 0, fontSize: 20 }}>{label} is turned off</h2>
                <p style={{ margin: "8px 0 0", fontSize: 14, opacity: .75, lineHeight: 1.5 }}>
                    The admin has turned this feature off for your account. Contact the admin if you need it.</p>
            </div>
        </div>
    );
}
