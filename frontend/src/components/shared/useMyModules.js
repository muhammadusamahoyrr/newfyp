"use client";
/* Which sidebar modules the admin left on for this user (2026-12-06).
 * Returns { [moduleKey]: boolean } once read, or null while reading / when the
 * read fails (then nothing is disabled: the server still refuses what it owns).
 * Read once per page load and re-read when the tab regains focus, so a change
 * the admin makes shows up without a sign-out. */
import { useEffect, useState } from "react";
import { getMyModules } from "@/lib/api.js";

export default function useMyModules() {
    const [mods, setMods] = useState(null);
    useEffect(() => {
        let live = true;
        const read = () => Promise.resolve(getMyModules()).then(r => {
            if (live && r?.data?.modules && typeof r.data.modules === "object") setMods(r.data.modules);
        }).catch(() => {});
        read();
        const onFocus = () => read();
        window.addEventListener("focus", onFocus);
        return () => { live = false; window.removeEventListener("focus", onFocus); };
    }, []);
    return mods;
}

export const OFF_TIP = "Turned off by the admin. Contact the admin if you need it.";
