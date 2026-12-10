/* Regenerate on the lawyer AI Assistant (2026-12-10).
 *
 * A regenerated answer is a fresh run: new retrieval, new wording, a new
 * automated check. It can come back LESS verified than the answer it replaces
 * (seen live: 9/9 supported, then a caution and an unsupported CPC rule). When
 * that happens the earlier answer stays the one shown and the new one is
 * folded away, so pressing Regenerate never makes the visible answer worse.
 *
 * Only the answer's own check results are compared: the caution line the
 * server appends to a not-fully-supported answer, and the per-claim support. */

const CAUTION = /Some claims in this response may not be fully supported/i;

/** Lower is better: [caution, unsupported, partial, -share supported]. */
export function verificationRank(m) {
    const claims = Array.isArray(m?.claims) ? m.claims : [];
    const count = s => claims.filter(c => c?.support === s).length;
    const supported = count("supported");
    return [
        CAUTION.test(m?.content || "") ? 1 : 0,
        count("unsupported"),
        count("partial") + count("partially_supported"),
        claims.length ? -(supported / claims.length) : 0,
    ];
}

/** True when `fresh` is worse verified than `previous`. Ties keep the new one. */
export function isLessVerified(fresh, previous) {
    if (!previous || previous.role !== "assistant" || previous.clarification || previous.notice) return false;
    // Nothing to compare against: the earlier turn carried no claim checks.
    if (!(previous.claims || []).length) return false;
    const a = verificationRank(fresh), b = verificationRank(previous);
    for (let k = 0; k < a.length; k++) {
        if (a[k] !== b[k]) return a[k] > b[k];
    }
    return false;
}
