"use client";
// Admin approval notice (2026-12-10). A lawyer who has finished onboarding can
// use the workspace before an admin approves the account, but clients cannot
// find, book or hire them until then (the server enforces that). This says so
// on every page instead of only inside onboarding, Profile and Settings.
import { isLawyerOnboarded } from "./OnboardingPage.jsx";

// Pages that only matter once clients can reach the lawyer.
export const AWAITING_APPROVAL_PAGES = new Set(["appointments", "cases", "clients", "agreements"]);

/** null when there is nothing to say: not onboarded yet, or approved. */
export function kycState(me) {
    const lp = me?.lawyer_profile;
    if (!lp || !isLawyerOnboarded(me) || lp.kyc_verified) return null;
    const status = lp.kyc_status === "rejected" ? "rejected" : "pending";
    return { status, reason: status === "rejected" ? (lp.kyc_rejection_reason || null) : null };
}

export default function KycPendingBanner({ kyc, dark = true, onOpenSettings }) {
    if (!kyc) return null;
    const rejected = kyc.status === "rejected";
    const tone = rejected
        ? (dark ? { bg: "rgba(255,138,128,.12)", line: "rgba(255,138,128,.38)", head: "#FF8A80", ink: "#F1E3E1" }
                : { bg: "#FDEDEB", line: "#F0B4AD", head: "#B42318", ink: "#4A1C17" })
        : (dark ? { bg: "rgba(242,195,94,.12)", line: "rgba(242,195,94,.38)", head: "#F2C35E", ink: "#EFE7D6" }
                : { bg: "#FFF6E3", line: "#E8C77A", head: "#7A520A", ink: "#3D2B08" });
    return (
        <div role="status" data-kyc-banner={kyc.status} style={{
            display: "flex", alignItems: "center", gap: 12, flexShrink: 0,
            margin: "12px 24px 0", padding: "10px 14px", borderRadius: 10,
            background: tone.bg, border: `1px solid ${tone.line}`, color: tone.ink,
            fontSize: 14, lineHeight: 1.45,
        }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={tone.head} strokeWidth="2.2"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                {rejected
                    ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16.5v.01" /></>
                    : <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>}
            </svg>
            <div style={{ flex: 1, minWidth: 0 }}>
                <b style={{ color: tone.head, fontWeight: 600 }}>
                    {rejected ? "Your account was not approved" : "Your account is waiting for admin approval"}
                </b>
                <span style={{ marginLeft: 6 }}>
                    {rejected
                        ? (kyc.reason ? `Reason: ${kyc.reason}. ` : "") + "Update your details and send them again from Settings."
                        : "Until then, clients can't find, book or hire you. Your own tools work as normal."}
                </span>
            </div>
            {rejected && onOpenSettings && (
                <button type="button" onClick={onOpenSettings} style={{
                    flexShrink: 0, border: "none", borderRadius: 8, padding: "7px 12px", cursor: "pointer",
                    background: tone.head, color: dark ? "#241a05" : "#fff", fontWeight: 600, fontSize: 13,
                }}>Open Settings</button>
            )}
        </div>
    );
}
