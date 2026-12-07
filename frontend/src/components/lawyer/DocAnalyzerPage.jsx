'use client';
/* The lawyer dashboard's Document Analyzer: the same workspace, flow and
 * design the analyzer always had, mounted here because the analyzer is a
 * lawyer's tool (2026-10-03). The client dashboard has none, and the server
 * refuses every analyzer endpoint to a client account.
 *
 * The workspace reads the app theme through the role-neutral ThemeCtx (`useT`,
 * components/shared/ui/theme.js) -- never the client's. Both dashboards build
 * their themes from the same DARK/LIGHT objects, so this
 * page hands it the lawyer dashboard's current theme and the analyzer follows
 * the lawyer's light/dark toggle.
 *
 * 2026-12-03: drawn on the lawyer document palette (draftingTheme.js), like
 * Document review and Legal Drafting -- the theme's neutral colours point at
 * the [data-drafting-theme] tokens (themeOnTokens), and data-mode follows the
 * lawyer's light/dark toggle. */
import React from "react";
import { ThemeCtx as WorkspaceThemeCtx } from "@/components/shared/ui/theme.js";
import AnalyzerWorkspace from "@/components/analyzer/AnalyzerWorkspace.jsx";
import { DRAFTING_TOKENS_CSS, draftingMode, themeOnTokens } from "./draftingTheme.js";
import { useCase, useTheme } from "./theme.js";

export function DocAnalyzerPage() {
    const { t } = useTheme();
    const { setPage } = useCase();
    return (
        <WorkspaceThemeCtx.Provider value={themeOnTokens(t)}>
            <div data-lawyer-analyzer data-drafting-theme data-mode={draftingMode(t)}
                style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", background: "var(--bg)", color: "var(--ink)" }}>
                <style>{DRAFTING_TOKENS_CSS}</style>
                <AnalyzerWorkspace onBack={() => setPage?.("documents")} />
            </div>
        </WorkspaceThemeCtx.Provider>
    );
}

export default DocAnalyzerPage;
