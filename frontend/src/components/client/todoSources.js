/* What can be waiting on a client, read in full (2026-12-05).
 *
 * Shared by My Cases and the Overview so the two can never disagree: the
 * Overview once said "Nothing needs you right now" while My Cases showed a
 * document the lawyer had sent back. Each reader returns the data or throws;
 * a failed read is never an empty list. Moved here from ModTracking.jsx. */
import { listAgreements, listAppointments, myDocumentsV2, errorCode } from "@/lib/api.js";

export const listOf = r => { if (!r || r.error || !Array.isArray(r.data)) throw new Error("read failed"); return r.data; };
export const itemsOf = r => { if (!r || r.error || !Array.isArray(r.data?.items)) throw new Error("read failed"); return r.data.items; };

/** Read every pending agreement. A first-page-only read could incorrectly say
 *  nothing needs signing when the client's agreement is on a later page. */
export const readPendingAgreements = async (caseId = null) => {
    const out = [];
    let page = 1, pages = 1;
    do {
        const r = await listAgreements({ page, page_size: 50, status: "pending", case_id: caseId });
        // Agreements turned off for this user by the admin (2026-12-06): nothing
        // there can wait on them, which is an answer, not a failed read.
        if (r?.status === 403 && errorCode(r.error) === "module_off") return [];
        const rows = itemsOf(r);
        out.push(...rows);
        pages = Number.isInteger(r.data?.pages) ? r.data.pages : 1;
        page += 1;
    } while (page <= pages);
    return out;
};

/** Read every appointment needed to calculate client actions. Case pages ask
 * the server for one case; My Matters pages through the caller's whole list. */
export const readAllAppointments = async (caseId = null) => {
    const out = [];
    let page = 1, pages = 1;
    do {
        const r = await listAppointments({ page, page_size: 50, needs_action: true,
            ...(caseId ? { case_id: caseId } : {}) });
        const rows = itemsOf(r);
        out.push(...rows);
        pages = Number.isInteger(r.data?.pages) ? r.data.pages : 1;
        page += 1;
    } while (page <= pages);
    return out;
};

/** Read the cursor-paginated V2 vault completely for authoritative case and
 *  My Matters action counts. Feature-disabled is a valid empty source. */
export const readAllV2Documents = async (caseId = null, { needsAction = false } = {}) => {
    const out = [];
    let cursor = null;
    const seenCursors = new Set();
    let pages = 0;
    do {
        const r = await myDocumentsV2({ caseId, cursor, limit: 100, needsAction });
        if (r?.status === 404 && errorCode(r.error) === "feature_disabled") return [];
        if (!r || r.error || !Array.isArray(r.data?.items)) throw new Error(r?.error?.message || "Could not load drafted documents.");
        out.push(...r.data.items);
        if (!r.data.has_more) break;
        cursor = r.data.next_cursor;
        if (!cursor) throw new Error("The document list was incomplete.");
        if (seenCursors.has(cursor)) throw new Error("The document list repeated a page cursor.");
        seenCursors.add(cursor);
        pages += 1;
        if (pages >= 1000) throw new Error("The document list was too large to verify safely.");
    } while (cursor);
    return out;
};
