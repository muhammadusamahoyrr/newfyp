// Keep the browser on one origin. Next proxies this relative path to the fixed
// backend target, so changing the local frontend port cannot silently point the
// browser at a different API process.
const BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

export const AUTH_BOOTSTRAP_UNAVAILABLE = 'backend_unavailable';
const REFRESHED = 'refreshed';
const REFRESH_INVALID = 'invalid';
const REFRESH_UNAVAILABLE = 'unavailable';

// ─── Token store (in-memory, audit #5) ────────────────────────────────────────
// The access token lives ONLY in memory — never localStorage — so an XSS payload
// can't read it out of persistent storage. The durable credential is the HttpOnly
// refresh cookie; on a hard refresh we silently re-mint the access token via
// /auth/refresh (see bootstrapAuth). Sibling tabs share the token over a
// BroadcastChannel so each cold load doesn't independently rotate the cookie.
let accessToken = null;

export function getToken() { return accessToken; }
export function setToken(t) { accessToken = t || null; if (t) _broadcastToken(t); }
export function clearToken() { accessToken = null; }

// The account a JWT belongs to (`sub`). Read without verifying — it only decides
// whether a sibling's token is for the same user; the server still verifies it.
function _tokenSubject(t) {
  try {
    const part = String(t).split('.')[1] || '';
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    return JSON.parse(json).sub ?? null;
  } catch { return null; }
}

// ─── Cross-tab auth channel (BroadcastChannel) ────────────────────────────────
let _bc = null;                // BroadcastChannel | false (unsupported) | null (uninit)
const _tokenWaiters = [];       // resolvers awaiting a sibling's token during boot

function _getBC() {
  if (_bc === null) {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        _bc = new BroadcastChannel('aai-auth');
        _bc.onmessage = (e) => {
          const msg = e?.data || {};
          if (msg.type === 'token' && msg.token) {
            const prev = accessToken;
            accessToken = msg.token;                 // adopt without re-broadcasting
            while (_tokenWaiters.length) _tokenWaiters.shift()(msg.token);
            // A sibling signed in as a DIFFERENT account. This tab's React
            // state still shows the old user while its requests would now run
            // as the new one, so reload and let AuthContext hydrate the new
            // account. A refreshed token for the same user is adopted quietly.
            if (prev && _tokenSubject(prev) !== _tokenSubject(msg.token)) {
              if (typeof window !== 'undefined') { try { window.location.reload(); } catch { } }
            }
          } else if (msg.type === 'token-request') {
            if (accessToken) { try { _bc.postMessage({ type: 'token', token: accessToken }); } catch { } }
          } else if (msg.type === 'logout') {
            accessToken = null;
            if (typeof window !== 'undefined') { try { window.location.href = '/login'; } catch { } }
          }
        };
      } catch { _bc = false; }
    } else { _bc = false; }
  }
  return _bc || null;
}

function _broadcastToken(t) { const bc = _getBC(); if (bc) { try { bc.postMessage({ type: 'token', token: t }); } catch { } } }
export function broadcastLogout() { const bc = _getBC(); if (bc) { try { bc.postMessage({ type: 'logout' }); } catch { } } }

// Ask sibling tabs for a token; resolve with one if it arrives within `ms`.
function _requestSiblingToken(ms = 150) {
  const bc = _getBC();
  if (!bc) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = (v) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      const index = _tokenWaiters.indexOf(finish);
      if (index >= 0) _tokenWaiters.splice(index, 1);
      resolve(v);
    };
    _tokenWaiters.push(finish);
    try { bc.postMessage({ type: 'token-request' }); } catch { finish(null); }
    timer = setTimeout(() => finish(null), ms);
  });
}

// Cross-tab-safe boot: adopt an in-memory/sibling token, else silently refresh.
// Returns true if an access token is available afterward. Used by AuthContext.
export async function bootstrapAuth() {
  if (accessToken) return true;                       // already have one this tab
  const sibling = await _requestSiblingToken();       // election: another tab holds one?
  if (sibling) { accessToken = sibling; return true; }
  const refreshStatus = await _tryRefresh();          // single-flight /auth/refresh
  if (refreshStatus === REFRESHED) return true;
  // Simultaneous cold-load rotation race: give a sibling's broadcast a beat, retry once.
  const late = await _requestSiblingToken(250);
  if (late) { accessToken = late; return true; }
  if (refreshStatus === REFRESH_UNAVAILABLE) return AUTH_BOOTSTRAP_UNAVAILABLE;
  return !!accessToken;
}

// Helper to format error details (including Pydantic arrays) into a safe, user-friendly error message string.
function formatResponseError(body) {
  let errorObj = typeof body === 'object' && body !== null ? body : { detail: body };
  let message = 'An unexpected error occurred.';
  if (errorObj.detail) {
    if (Array.isArray(errorObj.detail)) {
      message = errorObj.detail
        .map(e => {
          const field = e.loc ? e.loc[e.loc.length - 1] : '';
          const msg = e.msg || 'invalid value';
          const capitalizedField = field ? field.charAt(0).toUpperCase() + field.slice(1) : '';
          return capitalizedField ? `${capitalizedField}: ${msg}` : msg;
        })
        .join('; ');
    } else if (typeof errorObj.detail === 'string') {
      message = errorObj.detail;
    } else if (errorObj.detail && typeof errorObj.detail === 'object'
               && errorObj.detail.message) {
      // A machine-readable detail: { code, message }. Reached when a route
      // raises HTTPException with a dict and no global handler reshapes it.
      message = String(errorObj.detail.message);
      errorObj.code = errorObj.detail.code || null;
    } else {
      message = JSON.stringify(errorObj.detail);
    }
  } else if (errorObj.message) {
    message = String(errorObj.message);
  } else if (errorObj.error && typeof errorObj.error === 'object') {
    // THE ENVELOPE: { error: {code, message}, status_code }.
    //
    // This branch used to be `String(errorObj.error)` on an object, which
    // renders as "[object Object]" — so every machine-readable error the V2
    // routes were carefully designed to return arrived at the user as that
    // string, and the `code` a caller needs to branch on was thrown away.
    message = String(errorObj.error.message || message);
    errorObj.code = errorObj.error.code || null;
  } else if (errorObj.error) {
    message = String(errorObj.error);
  }
  errorObj.message = message;
  return errorObj;
}

// ─── Core fetch wrapper ───────────────────────────────────────────────────────
// Returns { data, error, status }
// Automatically attaches Bearer token and retries once on 401 via refresh cookie.
//
// opts.returnResponse — resolve `data` with the raw Response instead of parsed
// JSON, so callers can use .blob() (downloads) or .body.getReader() (SSE
// streams) while still getting the 401 auto-refresh. Errors are still parsed
// into `error`, so the response body is only consumed on the failure path.
async function apiFetch(path, options = {}) {
  const { returnResponse = false, ...fetchOptions } = options;
  const token = getToken();
  const headers = { 'Content-Type': 'application/json', ...fetchOptions.headers };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...fetchOptions,
      headers,
      credentials: 'include', // sends httpOnly refresh_token cookie
    });
  } catch {
    return { data: null, error: formatResponseError({ detail: 'Network error. Please check your connection.' }), status: 0 };
  }

  // A 401 WITH NO TOKEN AT ALL is a signed-out session, not a failed request.
  //
  // The refresh path below only runs when a token exists, so this case fell
  // through and surfaced the server's own wording -- "Missing authentication
  // token" -- in whatever error panel the caller renders. That reads like a bug
  // in the request rather than "you have been signed out", which is the one
  // thing the user can act on. Note tokens and cookies are per-ORIGIN: a session
  // established on localhost does not exist on a tunnel URL, and vice versa.
  // Public authentication routes use 401 to explain why an anonymous action
  // failed (most importantly: bad login credentials). Replacing that response
  // with "you are signed out" hides the only useful diagnosis from someone
  // who is already on the sign-in screen.
  const anonymousAuthRoute = [
    '/auth/login',
    '/auth/register',
    '/auth/forgot-password',
    '/auth/reset-password',
  ].includes(path);
  if (res.status === 401 && !token && !anonymousAuthRoute) {
    return {
      data: null,
      error: formatResponseError({
        detail: 'You are signed out. Please sign in again on this address — '
              + 'a session started on a different URL does not carry over.',
      }),
      status: 401,
    };
  }

  // Auto-refresh on 401
  if (res.status === 401 && token) {
    const refreshStatus = await _tryRefresh();
    if (refreshStatus === REFRESHED) {
      headers['Authorization'] = `Bearer ${getToken()}`;
      try {
        res = await fetch(`${BASE}${path}`, { ...fetchOptions, headers, credentials: 'include' });
      } catch {
        return { data: null, error: formatResponseError({ detail: 'Network error. Please check your connection.' }), status: 0 };
      }
    } else if (refreshStatus === REFRESH_UNAVAILABLE) {
      return {
        data: null,
        error: formatResponseError({ detail: 'The server is restarting or unavailable. Please retry in a moment.' }),
        status: 0,
      };
    } else {
      clearToken();
      return { data: null, error: formatResponseError({ detail: 'Session expired. Please sign in again.' }), status: 401 };
    }
  }

  if (returnResponse) {
    if (res.ok) return { data: res, error: null, status: res.status };
    const errBody = await res.json().catch(() => ({}));
    return { data: null, error: formatResponseError(errBody), status: res.status };
  }

  const body = await res.json().catch(() => ({}));
  return { data: res.ok ? body : null, error: res.ok ? null : formatResponseError(body), status: res.status };
}

// Streams a text/event-stream Response, invoking onToken(chunk) per content
// token. onEvent(obj) receives any NON-content SSE object — e.g. the final
// `verification` record the draft stream emits after the last token. Without it
// that record (the citation check the backend runs on every lawyer draft) was
// computed, sent, and silently dropped here.
// Resolves true when the server's terminal `data: [DONE]` frame arrived, false
// when the stream simply stopped. Callers that only display text may ignore
// it; the drafter must not (aiDraftStream).
async function _consumeSSE(res, onToken, onEvent) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const raw = line.slice(6).trim();
      if (raw === '[DONE]') return true;
      try {
        const parsed = JSON.parse(raw);
        if (parsed.error) { const err = new Error(parsed.error); err.sse = true; throw err; }
        if (parsed.content) onToken(parsed.content);
        else if (onEvent) onEvent(parsed);   // verification + any future events
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
      }
    }
  }
  return buffer.trim() === 'data: [DONE]';
}

// Single-flight: concurrent callers (parallel 401s + boot) collapse into ONE
// /auth/refresh. Critical because the refresh token is single-use + rotating —
// parallel refreshes would race, and all but the first would get "revoked".
let _refreshPromise = null;
async function _tryRefresh() {
  if (_refreshPromise) return _refreshPromise;
  _refreshPromise = (async () => {
    const tokenBeingReplaced = accessToken;
    try {
      const res = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
      });
      if (res.ok) {
        const body = await res.json();
        setToken(body.access_token);   // sets in-memory + broadcasts to siblings
        return REFRESHED;
      }
      // Another tab may have won the server's atomic refresh claim. Accept only
      // a different token; the stale token would only trigger another 401.
      if (tokenBeingReplaced) {
        const sibling = await _requestSiblingToken(250);
        if (sibling && sibling !== tokenBeingReplaced) {
          accessToken = sibling;
          return REFRESHED;
        }
      }
      // Only an authentication response proves that the refresh credential is
      // invalid. A proxy/backend 5xx is an outage and must not log the user out.
      return (res.status === 401 || res.status === 403)
        ? REFRESH_INVALID
        : REFRESH_UNAVAILABLE;
    } catch {
      return REFRESH_UNAVAILABLE;
    } finally {
      _refreshPromise = null;
    }
  })();
  return _refreshPromise;
}

// ─── Auth ─────────────────────────────────────────────────────────────────────
export async function authLogin(email, password) {
  const { data, error, status } = await apiFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (data?.access_token) setToken(data.access_token);
  return { data, error, status };
}

// `accepted_terms` is the sign-up checkbox; the server refuses false and stores
// the Terms/Privacy versions accepted. A success `message` of "verify_email"
// means the account must confirm its email before it can sign in.
export async function authRegister({ full_name, email, password, role, phone, accepted_terms }) {
  return apiFetch('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ full_name, email, password, role, phone: phone || null,
                           accepted_terms: accepted_terms === true }),
  });
}

export async function authVerifyEmail(token) {
  return apiFetch('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) });
}

// The 6-digit code from the same email, for when the link cannot be opened.
export async function authVerifyEmailCode(email, code) {
  return apiFetch('/auth/verify-email-code', { method: 'POST', body: JSON.stringify({ email, code }) });
}

// Same answer whether or not the address needs a link (no account disclosure).
export async function authResendVerification(email) {
  return apiFetch('/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email }) });
}

export async function authLogout() {
  const result = await apiFetch('/auth/logout', { method: 'POST' });
  clearToken();
  return result;
}

export async function authForgotPassword(email) {
  return apiFetch('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function authResetPassword(token, new_password) {
  return apiFetch('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, new_password }),
  });
}

// ─── Intake ───────────────────────────────────────────────────────────────────
export async function intakeStart() {
  return apiFetch('/intake/start', { method: 'POST' });
}

// step = 1..5,  data = plain object matching IntakeStep{n} fields
export async function intakeSaveStep(sessionToken, step, data) {
  return apiFetch(`/intake/${sessionToken}/step/${step}`, {
    method: 'PATCH',
    body: JSON.stringify({ data }),
  });
}

export async function intakeConvert(sessionToken, { language = "en", urgency = null } = {}) {
  return apiFetch(`/intake/${sessionToken}/convert`, {
    method: 'POST',
    body: JSON.stringify({ language, urgency }),
  });
}

// The intake this client should be put back into, or null.
//
// Asked when the browser holds no token: sign-out clears it, clearing site data
// clears it, and a second device never had it. After conversion that token was
// the only route to a draft case awaiting confirmation, so losing it left a
// case its owner could never confirm.
export async function getResumableIntake() {
  return apiFetch('/intake/resumable');
}

// Re-run a FAILED intake analysis for the client's own draft case.
// -> { analysis_status: "done" | "failed" }
export async function intakeRetryAnalysis(sessionToken, { language = "en" } = {}) {
  return apiFetch(`/intake/${sessionToken}/retry-analysis`, {
    method: 'POST',
    body: JSON.stringify({ language }),
  });
}

export async function intakeGet(sessionToken) {
  return apiFetch(`/intake/${sessionToken}`);
}

/* The intake behind one of the client's own cases (2026-12-09). */
export async function intakeForCase(caseId) {
  return apiFetch(`/intake/for-case/${encodeURIComponent(caseId)}`);
}

// `docId`: the suggested document this file is for (2026-12-08). Stored on the
// server so the checklist still shows the file beside it after a refresh.
export async function uploadIntakeEvidence(sessionToken, file, docId = null) {
  const formData = new FormData();
  formData.append('file', file);
  if (docId) formData.append('doc_id', docId);
  return apiFetchMultipart(`/intake/${sessionToken}/evidence`, formData);
}

// Keep a file as general evidence: it is no longer tied to a checklist item.
export async function unlinkIntakeEvidence(sessionToken, fileId) {
  return apiFetch(`/intake/${sessionToken}/evidence/${fileId}/unlink`, { method: 'POST' });
}

export async function getIntakeOcrReview(sessionToken, fileId) {
  return apiFetch(`/intake/${sessionToken}/evidence/${fileId}/ocr`);
}

export async function confirmIntakeOcrPage(
  sessionToken, fileId, revisionId,
  { source_sha256, text_sha256, confirmed_text },
) {
  return apiFetch(
    `/intake/${sessionToken}/evidence/${fileId}/ocr/${revisionId}/confirm`,
    {
      method: 'POST',
      body: JSON.stringify({ source_sha256, text_sha256, confirmed_text }),
    },
  );
}

// answer = null on first call (get Q1); answer = string on second call (get Q2 or done)
// `language` is the app's display language ('en' | 'ur'). The server pins the
// questions to one language; without it the model chose per round and mixed.
export async function intakeClarify(sessionToken, answer = null, language = null) {
  return apiFetch(`/intake/${sessionToken}/clarify`, {
    method: 'POST',
    body: JSON.stringify(language ? { answer, language } : { answer }),
  });
}

// Sub-type short forms, suggested documents and next steps (2026-12-08).
// Static per server version: fetched once per page load and cached.
let _intakeFormsCache = null;
export async function intakeForms() {
  if (_intakeFormsCache) return { data: _intakeFormsCache, error: null };
  const res = await apiFetch('/intake/forms');
  if (res?.data && !res.error) _intakeFormsCache = res.data;
  return res;
}

// "Your story may be a different kind of case" -- a soft suggestion only.
// The client's choice is never changed by the server.
export async function intakeCategoryCheck(sessionToken, story, language = null) {
  return apiFetch(`/intake/${sessionToken}/category-check`, {
    method: 'POST',
    body: JSON.stringify(language ? { story, language } : { story }),
  });
}

// ─── Multipart fetch wrapper ──────────────────────────────────────────────────
// Mirrors apiFetch for FormData uploads: attaches Bearer token + retries on 401.
// Never sets Content-Type — browser must set it to inject the multipart boundary.
async function apiFetchMultipart(path, formData, extraHeaders = {}) {
  const token = getToken();
  const headers = { ...extraHeaders, ...(token ? { Authorization: `Bearer ${token}` } : {}) };

  let res;
  try {
    res = await fetch(`${BASE}${path}`, { method: 'POST', headers, credentials: 'include', body: formData });
  } catch {
    return { data: null, error: formatResponseError({ detail: 'Network error. Please check your connection.' }), status: 0 };
  }

  if (res.status === 401 && token) {
    const refreshStatus = await _tryRefresh();
    if (refreshStatus === REFRESHED) {
      headers['Authorization'] = `Bearer ${getToken()}`;
      try {
        res = await fetch(`${BASE}${path}`, { method: 'POST', headers, credentials: 'include', body: formData });
      } catch {
        return { data: null, error: formatResponseError({ detail: 'Network error. Please check your connection.' }), status: 0 };
      }
    } else if (refreshStatus === REFRESH_UNAVAILABLE) {
      return {
        data: null,
        error: formatResponseError({ detail: 'The server is restarting or unavailable. Please retry in a moment.' }),
        status: 0,
      };
    } else {
      clearToken();
      return { data: null, error: formatResponseError({ detail: 'Session expired. Please sign in again.' }), status: 401 };
    }
  }

  const body = await res.json().catch(() => ({}));
  return { data: res.ok ? body : null, error: res.ok ? null : formatResponseError(body), status: res.status };
}

// ─── Voice / STT ─────────────────────────────────────────────────────────────
// language: "ur" | "en" | "auto" (the server's default). The text comes back
// in that language: Urdu script or English, never Hindi/Devanagari.
/** Urdu-script transcript -> Roman Urdu (letters only). {text, changed}; an error keeps the Urdu. */
export async function romanizeText(text) {
  return apiFetch('/voice/romanize', { method: 'POST', body: JSON.stringify({ text }) });
}

export async function transcribeAudio(audioBlob, { language } = {}) {
  const formData = new FormData();
  const filename = audioBlob.type === 'audio/wav' ? 'recording.wav' : 'recording.webm';
  formData.append('audio', audioBlob, filename);
  if (language) formData.append('language', language);
  return apiFetchMultipart('/voice/transcribe', formData);
}

// ─── Cases ───────────────────────────────────────────────────────────────────
// `status` (optional) narrows to one CaseStatus; with page_size 1 the
// response's `total` is an exact count without downloading the list.
export async function listCases({ page = 1, page_size = 10, status = null } = {}) {
  const p = new URLSearchParams({ page, page_size });
  if (status) p.set('status', status);
  return apiFetch(`/cases?${p}`);
}

export async function getCase(caseId) {
  return apiFetch(`/cases/${caseId}`);
}

// ─── A lawyer's private files on a case (2026-10-11) ─────────────────────────
// Only the lawyer who uploaded a file sees it; the client is not shown it.
export async function listCaseFiles(caseId) {
  return apiFetch(`/case-files/${encodeURIComponent(caseId)}`);
}

export async function uploadCaseFile(caseId, file) {
  const fd = new FormData();
  fd.append('file', file, file.name);
  return apiFetchMultipart(`/case-files/${encodeURIComponent(caseId)}`, fd);
}

/** The file as a blob URL the caller opens and later revokes. */
export async function openCaseFile(caseId, fileId) {
  const { data: res, error } = await apiFetch(
    `/case-files/${encodeURIComponent(caseId)}/${encodeURIComponent(fileId)}/download`,
    { returnResponse: true },
  );
  if (!res) return { data: null, error: error?.message || 'Could not open this file.' };
  const blob = await res.blob();
  return { data: URL.createObjectURL(blob), error: null };
}

export async function deleteCaseFile(caseId, fileId) {
  return apiFetch(`/case-files/${encodeURIComponent(caseId)}/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
}

// ── Documents a client attaches to an appointment (2026-10-19) ──
// The lawyer sees names and notes while pending, and opens files only once
// they accept (or one the client chose to show early). Never after a decline.
/** A lawyer offers up to three other times for a pending request (2026-10-19). */
export async function suggestAppointmentTimes(appointmentId, { options, note = "" }) {
  return apiFetch(`/appointments/${encodeURIComponent(appointmentId)}/suggest-times`, {
    method: 'POST', body: JSON.stringify({ options, note: note || null }),
  });
}

/** The client picks one: it moves there and is confirmed. */
export async function acceptAppointmentSuggestion(appointmentId, { scheduledAt, scheduleVersion }) {
  return apiFetch(`/appointments/${encodeURIComponent(appointmentId)}/accept-suggestion`, {
    method: 'POST', body: JSON.stringify({ scheduled_at: scheduledAt, schedule_version: scheduleVersion }),
  });
}

/* Appointment thread read receipts (2026-10-19): unread counts and the last
 * message per appointment, kept on the server. */
export async function getThreadSummary(ids = []) {
  return apiFetch(`/appointment-threads/summary?ids=${encodeURIComponent(ids.join(','))}`);
}
/* `upTo`: the newest message the reader had loaded (2026-12-09). */
export async function markThreadRead(id, upTo = null) {
  return apiFetch(`/appointment-threads/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    ...(upTo ? { body: JSON.stringify({ up_to: upTo }) } : {}),
  });
}

/* The lawyer's Clients index (2026-10-19): stages and counts computed on the
 * server from this lawyer's appointments and cases. */
export async function listMyClients() {
  return apiFetch('/lawyer-clients');
}

/* What is waiting on the lawyer, counted once on the server (2026-10-20):
 * appointment_requests, outcomes_to_record, hire_requests (the actions, with
 * `to_do` their sum and `next` the oldest of each), plus upcoming and
 * waiting_for_client. Every page reads these instead of counting its own. */
export async function getLawyerActions() {
  return apiFetch('/lawyer-actions');
}

/* A case's consultations, for its lawyer (2026-10-20): `originating` (the
 * meeting the hire followed, from the engagement's stored appointment_id, or
 * null with `originating_unavailable`), `has_hire`, and `linked` -- only the
 * meetings booked for THIS case. */
export async function getCaseConsultations(caseId) {
  return apiFetch(`/case-consultations/${encodeURIComponent(caseId)}`);
}

/* In-app video (Daily) for a confirmed video consultation (2026-10-19). The
 * key stays on the backend; Join returns a short-lived token for one room. */
export async function getVideoConfig() {
  return apiFetch('/appointment-video');
}
export async function getVideoStatus(appointmentId) {
  return apiFetch(`/appointment-video/${encodeURIComponent(appointmentId)}`);
}
export async function joinVideo(appointmentId) {
  return apiFetch(`/appointment-video/${encodeURIComponent(appointmentId)}/join`, { method: 'POST' });
}
/* Did both really meet in the room? The server asks Daily (2026-10-21);
 * nothing the browser says is taken as attendance. -> { video_met } */
export async function checkVideoAttendance(appointmentId) {
  return apiFetch(`/appointment-video/${encodeURIComponent(appointmentId)}/attendance`, { method: 'POST' });
}

export async function listAppointmentFiles(appointmentId) {
  return apiFetch(`/appointment-files/${encodeURIComponent(appointmentId)}`);
}

export async function uploadAppointmentFile(appointmentId, file, { note = '', shareBeforeAccept = false } = {}) {
  const fd = new FormData();
  fd.append('file', file, file.name);
  if (note) fd.append('note', note);
  fd.append('share_before_accept', shareBeforeAccept ? 'true' : 'false');
  return apiFetchMultipart(`/appointment-files/${encodeURIComponent(appointmentId)}`, fd);
}

/** The file as a blob URL the caller opens and later revokes. */
export async function openAppointmentFile(appointmentId, fileId) {
  const { data: res, error } = await apiFetch(
    `/appointment-files/${encodeURIComponent(appointmentId)}/${encodeURIComponent(fileId)}/download`,
    { returnResponse: true },
  );
  if (!res) return { data: null, error: error?.message || 'Could not open this file.' };
  const blob = await res.blob();
  return { data: URL.createObjectURL(blob), error: null };
}

export async function deleteAppointmentFile(appointmentId, fileId) {
  return apiFetch(`/appointment-files/${encodeURIComponent(appointmentId)}/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
}

// ── Quick document review: one document, by a lawyer the client has not hired ──

export async function listQuickReviewers(q) {
  const qs = q ? `?q=${encodeURIComponent(q)}` : '';
  return apiFetch(`/quick-review/lawyers${qs}`);
}

export async function requestQuickReview(body) {
  return apiFetch('/quick-review/requests', { method: 'POST', body: JSON.stringify(body) });
}

export async function myQuickReviews(docId) {
  const qs = docId ? `?doc_id=${encodeURIComponent(docId)}` : '';
  return apiFetch(`/quick-review/requests/mine${qs}`);
}

export async function cancelQuickReview(requestId) {
  return apiFetch(`/quick-review/requests/${encodeURIComponent(requestId)}/cancel`, { method: 'POST' });
}

export async function quickReviewInbox() {
  return apiFetch('/quick-review/inbox');
}

export async function acceptQuickReview(requestId) {
  return apiFetch(`/quick-review/requests/${encodeURIComponent(requestId)}/accept`, { method: 'POST' });
}

export async function declineQuickReview(requestId) {
  return apiFetch(`/quick-review/requests/${encodeURIComponent(requestId)}/decline`, { method: 'POST' });
}

export async function getReviewOffer() {
  return apiFetch('/quick-review/offer');
}

export async function setReviewOffer(body) {
  return apiFetch('/quick-review/offer', { method: 'PUT', body: JSON.stringify(body) });
}

/** A lawyer opens a case for a client who is not on the platform (walk-in). */
export async function createWalkInCase(body) {
  return apiFetch('/cases/walk-in', { method: 'POST', body: JSON.stringify(body) });
}

export async function createCase({ title, description, case_type, province }) {
  return apiFetch('/cases', {
    method: 'POST',
    body: JSON.stringify({ title, description, case_type, province }),
  });
}

export async function updateCase(caseId, updates) {
  return apiFetch(`/cases/${caseId}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

// Promote the client's draft case to open. The end of the intake.
// Idempotent: a second press returns the same already-open case.
export async function confirmCase(caseId, caseType = null, title = null) {
  // `title`: the client's own short name for the case (2026-11-23); omitted,
  // the case keeps the title it was created with.
  const body = { case_type: caseType };
  if (title) body.title = title;
  return apiFetch(`/cases/${caseId}/confirm`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function getCaseTimeline(caseId) {
  return apiFetch(`/cases/${caseId}/timeline`);
}

// Peshi tracker: record what happened at a hearing (lawyer only).
// outcome: adjourned | arguments_heard | evidence_recorded | order_reserved | decided | judge_on_leave | other
export async function recordHearingOutcome(caseId, hearingId, { outcome, note, next_date, next_time, next_purpose } = {}) {
  return apiFetch(`/cases/${caseId}/hearings/${hearingId}`, {
    method: 'PATCH',
    body: JSON.stringify({ outcome, note, next_date, next_time, next_purpose }),
  });
}

// `request_id`: one per hearing FORM, kept across retries of that form, so
// the server can recognise a repeat (double click, retry after a lost reply)
// and return the hearing it already created instead of adding another.
export async function addHearing(caseId, { date, court, judge, purpose, time, outcome, request_id }) {
  return apiFetch(`/cases/${caseId}/hearings`, {
    method: 'POST',
    body: JSON.stringify({
      date,
      court,
      judge: judge || null,
      purpose: purpose || null,
      time: time || null,
      outcome: outcome || null,
      ...(request_id ? { request_id } : {}),
    }),
  });
}

export async function addMilestone(caseId, { title, description, date }) {
  return apiFetch(`/cases/${caseId}/milestones`, {
    method: 'POST',
    body: JSON.stringify({ title, description: description || null, date }),
  });
}

// Move an upcoming hearing to a new date; the client is notified.
export async function rescheduleHearing(caseId, hearingId, { date, time, reason }) {
  return apiFetch(`/cases/${caseId}/hearings/${hearingId}/reschedule`, {
    method: 'PATCH',
    body: JSON.stringify({ date, time: time || null, reason: reason || null }),
  });
}

/** Take an upcoming hearing (no outcome yet) off the schedule; the client is
 *  notified and the server keeps a copy on the case (2026-10-19). */
export async function cancelHearing(caseId, hearingId, { reason } = {}) {
  return apiFetch(`/cases/${caseId}/hearings/${hearingId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason || null }),
  });
}

export async function listMessages(caseId) {
  return apiFetch(`/cases/${caseId}/messages`);
}

/* `clientKey`: one per message typed (2026-12-09). A retry after a lost
 * reply sends the SAME key, and the server returns the stored message. */
export async function sendMessage(caseId, text, clientKey = null) {
  return apiFetch(`/cases/${caseId}/messages`, {
    method: 'POST',
    body: JSON.stringify(clientKey ? { text, client_key: clientKey } : { text }),
  });
}

export async function listTasks(caseId) {
  return apiFetch(`/cases/${caseId}/tasks`);
}

export async function addTask(caseId, { title, due, priority, description }) {
  return apiFetch(`/cases/${caseId}/tasks`, {
    method: 'POST',
    body: JSON.stringify({ title, due: due || null, priority: priority || 'medium', description: description || null }),
  });
}

export async function toggleTask(caseId, taskId, done) {
  return apiFetch(`/cases/${caseId}/tasks/${taskId}`, {
    method: 'PATCH',
    body: JSON.stringify({ done }),
  });
}

// ─── Users ────────────────────────────────────────────────────────────────────
export async function getMe() {
  return apiFetch('/users/me');
}

export async function updateMe(updates) {
  return apiFetch('/users/me', { method: 'PATCH', body: JSON.stringify(updates) });
}

export async function changePassword(current_password, new_password) {
  return apiFetch('/users/me/password', { method: 'PATCH', body: JSON.stringify({ current_password, new_password }) });
}

// Close your own account: revokes access and erases personal details. Refuses
// while engagements or payments are still live, and says which.
export async function closeAccount(password) {
  return apiFetch('/users/me/close', { method: 'POST', body: JSON.stringify({ password }) });
}

// ─── Lawyers ─────────────────────────────────────────────────────────────────
export async function searchLawyers({ province, case_type, specialization, min_rating, availability, q, bar_number, sort, page = 1, page_size = 10 } = {}) {
  const p = new URLSearchParams();
  if (province) p.set('province', province);
  if (case_type) p.set('case_type', case_type);
  // One practice area a lawyer lists (property, corporate, tax…).
  if (specialization) p.set('specialization', specialization);
  if (min_rating !== undefined) p.set('min_rating', min_rating);
  if (availability !== undefined && availability !== null) p.set('availability', availability);
  // The search box and the sort menu. Both were sent by the Lawyers page and
  // dropped here, so typing a name or changing the order did nothing.
  if (q && String(q).trim()) p.set('q', String(q).trim());
  if (bar_number && String(bar_number).trim()) p.set('bar_number', String(bar_number).trim());
  if (sort) p.set('sort', sort);
  p.set('page', page);
  p.set('page_size', page_size);
  return apiFetch(`/lawyers?${p}`);
}

// Every count the client Lawyers page shows, in one request: per practice area
// (under the other filters) plus the whole-directory and accepting totals.
export async function lawyerDirectoryCounts({ province, min_rating, availability, specializations = [] } = {}) {
  const p = new URLSearchParams();
  if (province) p.set('province', province);
  if (min_rating) p.set('min_rating', min_rating);
  if (availability !== undefined && availability !== null) p.set('availability', availability);
  specializations.forEach(s => p.append('specialization', s));
  return apiFetch(`/lawyers/counts?${p}`);
}

export async function matchLawyers(case_id) {
  return apiFetch(`/lawyers/match/${case_id}`);
}

export async function submitReview(lawyer_id, stars, comment) {
  return apiFetch(`/lawyers/${lawyer_id}/review`, {
    method: 'POST',
    body: JSON.stringify({ stars, comment: comment || null }),
  });
}

// May the signed-in client review this lawyer now (2026-10-12):
// { can_review, already_reviewed, reason }.
export async function getReviewEligibility(lawyer_id) {
  return apiFetch(`/lawyers/${encodeURIComponent(lawyer_id)}/review-eligibility`);
}

/* Review moderation (2026-12-09). */
export async function deleteMyReview(lawyer_id) {
  return apiFetch(`/lawyers/${encodeURIComponent(lawyer_id)}/review`, { method: 'DELETE' });
}
export async function getMyLawyerReviews(page = 1) {
  return apiFetch(`/lawyers/reviews/mine?page=${page}`);
}
export async function reportLawyerReview(review_id, reason) {
  return apiFetch(`/lawyers/reviews/${encodeURIComponent(review_id)}/report`, {
    method: 'POST', body: JSON.stringify({ reason }),
  });
}
export async function adminReportedReviews() {
  return apiFetch('/admin/reviews/reported');
}
export async function adminModerateReview(review_id, hide) {
  return apiFetch(`/admin/reviews/${encodeURIComponent(review_id)}/moderate`, {
    method: 'POST', body: JSON.stringify({ hide }),
  });
}

export async function getLawyerReviews(lawyer_id, { page = 1, page_size = 10 } = {}) {
  const p = new URLSearchParams();
  p.set('page', page);
  p.set('page_size', page_size);
  return apiFetch(`/lawyers/${lawyer_id}/reviews?${p}`);
}

// ── Appointments ─────────────────────────────────────────────────────────────

export async function bookAppointment({ lawyer_id, case_id, scheduled_at, duration_minutes, mode, notes, idempotency_key }) {
  return apiFetch('/appointments', {
    method: 'POST',
    body: JSON.stringify({
      lawyer_id,
      case_id: case_id || null,
      scheduled_at,
      duration_minutes: duration_minutes || 60,
      mode: mode || 'video',
      notes: notes || null,
      // Identifies ONE booking intent across retries, so a dropped response
      // does not become a second appointment. Omitted rather than sent as null
      // when absent: the server indexes this field only when it is a string.
      ...(idempotency_key ? { idempotency_key } : {}),
    }),
  });
}

export async function listAppointments({ status, page, page_size, starts_from, starts_before, upcoming_only, order, case_id, needs_action } = {}) {
  const p = new URLSearchParams();
  if (status) p.set('status', status);
  // Lawyer list (2026-10-20): Upcoming = not yet ended; order=action = "All" as it is worked.
  if (upcoming_only) p.set('upcoming_only', 'true');
  if (order) p.set('order', order);
  if (case_id) p.set('case_id', case_id);
  if (needs_action) p.set('needs_action', 'true');
  // Optional start-time window, ISO instants with an offset.
  if (starts_from) p.set('starts_from', starts_from);
  if (starts_before) p.set('starts_before', starts_before);
  if (page) p.set('page', page);
  if (page_size) p.set('page_size', page_size);
  const qs = p.toString() ? `?${p}` : '';
  return apiFetch(`/appointments${qs}`);
}

export async function getAppointment(id) {
  return apiFetch(`/appointments/${id}`);
}

// ── Appointment messages (2026-10-12): a thread for ONE appointment, between
// its client and its lawyer. The server says whether it is open (`can_send`).
export async function listAppointmentMessages(id, { before_created_at, before_id, page_size } = {}) {
  const p = new URLSearchParams();
  if (page_size) p.set('page_size', page_size);
  if (before_created_at && before_id) { p.set('before_created_at', before_created_at); p.set('before_id', before_id); }
  const qs = p.toString();
  return apiFetch(`/appointments/${encodeURIComponent(id)}/messages${qs ? `?${qs}` : ''}`);
}

export async function sendAppointmentMessage(id, { text, idempotency_key }) {
  return apiFetch(`/appointments/${encodeURIComponent(id)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text, idempotency_key }),
  });
}

// ── Meeting proposals (2026-10-12): a lawyer proposes up to three times on a
// case; the client chooses one and it becomes a confirmed appointment.
export async function proposeMeeting({ case_id, options, duration_minutes = 60, mode, agenda, meeting_link = null }) {
  return apiFetch('/meeting-proposals', {
    method: 'POST',
    body: JSON.stringify({ case_id, options, duration_minutes, mode, agenda, meeting_link: meeting_link || null }),
  });
}

export async function listMeetingProposals({ case_id, status, page = 1, page_size = 100, all = false } = {}) {
  const read = async (pageNumber) => {
    const p = new URLSearchParams();
    if (case_id) p.set('case_id', case_id);
    if (status) p.set('status', status);
    p.set('page', String(pageNumber));
    p.set('page_size', String(page_size));
    return apiFetch(`/meeting-proposals?${p}`);
  };
  const first = await read(page);
  if (!first || first.error || !Array.isArray(first.data?.items)) return first;
  if (!all) return { ...first, data: first.data.items, page: first.data };
  const out = [...first.data.items];
  const pages = Number.isInteger(first.data.pages) ? first.data.pages : 1;
  for (let next = page + 1; next <= pages; next += 1) {
    const result = await read(next);
    if (!result || result.error || !Array.isArray(result.data?.items)) return result;
    out.push(...result.data.items);
  }
  return { ...first, data: out, page: first.data };
}

export async function acceptMeetingProposal(id, option_index) {
  return apiFetch(`/meeting-proposals/${encodeURIComponent(id)}/accept`, {
    method: 'POST',
    body: JSON.stringify({ option_index }),
  });
}

export async function declineMeetingProposal(id, reason = null) {
  return apiFetch(`/meeting-proposals/${encodeURIComponent(id)}/decline`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason || null }),
  });
}

export async function withdrawMeetingProposal(id) {
  return apiFetch(`/meeting-proposals/${encodeURIComponent(id)}/withdraw`, { method: 'POST' });
}

export async function setMeetingLink(id, meeting_link) {
  return apiFetch(`/appointments/${id}/meeting-link`, {
    method: 'PATCH',
    body: JSON.stringify({ meeting_link }),
  });
}

export async function confirmAppointment(id, { schedule_version, meeting_link, allow_clash } = {}) {
  return apiFetch(`/appointments/${id}/confirm`, {
    method: 'PATCH',
    // The schedule the lawyer was SHOWN. Required by the server: a client can
    // move a pending request while the page is open, and the status stays
    // PENDING throughout, so without this the confirmation would accept a time
    // the lawyer never saw.
    // The joining link belongs here, not at completion — a link that
    // arrives once the consultation is over is not a joining link.
    // allow_clash (2026-12-09): the lawyer ticked "accept anyway" over a
    // hearing or diary clash; without it the server refuses a clash.
    body: JSON.stringify({ schedule_version,
      ...(meeting_link ? { meeting_link } : {}),
      ...(allow_clash ? { allow_clash: true } : {}) }),
  });
}

// ─── Documents ────────────────────────────────────────────────────────────────

export async function extractDocumentFields(case_id, template_type) {
  return apiFetch('/documents/extract', {
    method: 'POST',
    body: JSON.stringify({ case_id, template_type }),
  });
}

export async function generateDocument(case_id, template_type, fields = {}) {
  return apiFetch('/documents/generate', {
    method: 'POST',
    body: JSON.stringify({ case_id, template_type, fields }),
  });
}

export async function listDocuments(case_id) {
  return apiFetch(`/documents/case/${case_id}`);
}

// One legacy document. Only for reopening a document the legacy generator made
// while DOCUMENTS_V2 is off — see lib/documentLoader.js, which decides when.
export async function getDocumentLegacy(doc_id) {
  return apiFetch(`/documents/${encodeURIComponent(doc_id)}`);
}

export async function downloadDocument(doc_id, filename = 'document.pdf') {
  // BASE already includes /api/v1 — do not append it again
  const { data: res, error } = await apiFetch(`/documents/${doc_id}/download`, { returnResponse: true });
  if (error) return { error: error.message || 'Download failed' };
  return _saveBlob(res, filename);
}

// Fetch the REAL generated PDF as an object URL for INLINE preview (iframe).
// This is what replaced the hardcoded placeholder documents both the client and
// the lawyer used to see: the bytes rendered here are the exact bytes of the
// downloaded PDF. The caller owns the URL and must revoke it when done/replaced.
export async function fetchDocumentPreviewUrl(doc_id) {
  const { data: res, error } = await apiFetch(`/documents/${doc_id}/download`, { returnResponse: true });
  if (error) return { error: error.message || 'Preview failed' };
  try {
    const blob = await res.blob();
    return { data: URL.createObjectURL(blob) };
  } catch {
    return { error: 'Preview failed' };
  }
}

// Streams a Response body to a browser download. Shared by the PDF endpoints.
/* The client's intake behind a case, for the hired lawyer (2026-12-09). */
export async function getCaseIntake(caseId) {
  return apiFetch(`/cases/${encodeURIComponent(caseId)}/intake`);
}

export async function downloadCaseIntakeEvidence(caseId, fileId, filename) {
  const { data: res, error } = await apiFetch(
    `/cases/${encodeURIComponent(caseId)}/intake/evidence/${encodeURIComponent(fileId)}`,
    { returnResponse: true },
  );
  if (error) return { error: error.message || 'Download failed' };
  return _saveBlob(res, filename || 'evidence');
}

/** A Word copy of ONE revision's text (2026-12-10). Owner only. */
export async function downloadRevisionDocx(docId, revisionId, filename = 'document.docx') {
  const { data: res, error } = await apiFetch(
    `/documents/v2/${encodeURIComponent(docId)}/revisions/${encodeURIComponent(revisionId)}/docx`,
    { returnResponse: true },
  );
  if (res) return _saveBlob(res, filename);
  return { error: error?.message || 'Word download failed' };
}

/** Email the PDF of ONE revision to the owner's own account email (2026-12-10). */
export async function emailRevisionToSelf(docId, revisionId) {
  return apiFetch(
    `/documents/v2/${encodeURIComponent(docId)}/revisions/${encodeURIComponent(revisionId)}/email`,
    { method: 'POST' },
  );
}

async function _saveBlob(res, filename) {
  let blob;
  try {
    blob = await res.blob();
  } catch {
    return { error: 'Download failed' };
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke on the next tick — revoking synchronously can abort the download
  // in Firefox/Safari before the browser has read the object URL.
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return { data: true };
}

// ─── Document review pipeline ────────────────────────────────────────────────
// Client submits a generated document to a lawyer; lawyer approves/returns/rejects.

export async function submitDocumentForReview(doc_id, { lawyer_id, note, urgency } = {}) {
  return apiFetch(`/documents/${doc_id}/submit`, {
    method: 'POST',
    body: JSON.stringify({
      lawyer_id: lawyer_id || null,
      note: note || null,
      urgency: urgency || 'normal',
    }),
  });
}

export async function reviewDocument(doc_id, { action, note } = {}) {
  return apiFetch(`/documents/${doc_id}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ action, note: note || null }),
  });
}

export async function listReviewQueue() {
  return apiFetch('/documents/review-queue');
}

// ─── Live notifications ──────────────────────────────────────────────────────
// Exchanges the JWT for a one-time 60s WS ticket (the JWT itself never goes in
// the URL). Goes through apiFetch so an expired access token is refreshed and
// retried rather than failing the socket connect. Returns the ticket or null.
export async function getWsTicket() {
  if (!getToken()) return null;
  const { data } = await apiFetch('/auth/ws-ticket', { method: 'POST' });
  return data?.ticket ?? null;
}

// Keep sockets on the same public origin as the page unless an explicit
// WebSocket origin is configured.  A relative HTTP API base (`/api/v1`) must
// not be treated as a socket base: doing so sends `/ws` to Next without a
// usable absolute URL and breaks tunnels/HTTPS.  The matching Next rewrite
// forwards this same-origin path to the backend.
export function websocketUrl(path) {
  const configured = process.env.NEXT_PUBLIC_WS_URL?.replace(/\/$/, '');
  const cleanPath = `/${String(path || '').replace(/^\/+/, '')}`;
  if (configured) return `${configured}${cleanPath}`;

  if (typeof window !== 'undefined' && window.location) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}${cleanPath}`;
  }

  // Used only outside a browser (mainly tests/SSR); sockets are never opened
  // during SSR, but returning a deterministic URL keeps the helper total.
  if (/^https?:\/\//i.test(BASE)) {
    return `${BASE.replace(/\/api\/v1\/?$/, '').replace(/^http/i, 'ws')}${cleanPath}`;
  }
  return cleanPath;
}

// Opens the notification socket. Returns the WebSocket or null.
export async function openNotificationSocket(onMessage) {
  const ticket = await getWsTicket();
  if (!ticket) return null;

  const ws = new WebSocket(
    `${websocketUrl('/ws/notifications')}?ticket=${encodeURIComponent(ticket)}`);
  ws.onmessage = (ev) => {
    try { onMessage(JSON.parse(ev.data)); } catch { }
  };
  return ws;
}

// ─── Case-law citator ────────────────────────────────────────────────────────

export async function citatorSearch(q, n = 8) {
  return apiFetch(`/citator/search?q=${encodeURIComponent(q)}&n=${n}`);
}

export async function citatorCitedBy(cite) {
  return apiFetch(`/citator/cited-by?cite=${encodeURIComponent(cite)}`);
}

export async function citatorStats() {
  return apiFetch('/citator/stats');
}

export async function citatorJudgment(id) {
  return apiFetch(`/citator/judgment/${id}`);
}

// ─── Payments (peshi/professional fees) ──────────────────────────────────────

// `engagement_id` is REQUIRED: the Hire this fee is billed under. The server
// validates it against the case, the lawyer and the client (§17 R5-5).
export async function createFeeRequest({ case_id, amount, purpose, note, hearing_id, engagement_id, request_id }) {
  return apiFetch('/payments/fee-request', {
    method: 'POST',
    // request_id (2026-12-09): a retry after a lost reply returns the first fee.
    body: JSON.stringify({ case_id, amount, purpose, note, hearing_id, engagement_id, request_id }),
  });
}

// `caseId` (2026-11-23): one case's fees, filtered by the server inside the
// caller's own fees. Omitted, every fee (All my payments, My matters).
export async function listPayments({ caseId = null } = {}) {
  return apiFetch(caseId ? `/payments?case_id=${encodeURIComponent(caseId)}` : '/payments');
}

export async function paymentSummary() {
  return apiFetch('/payments/summary');
}

export async function getPayment(id) {
  return apiFetch(`/payments/${id}`);
}

// The lawyer withdraws an unpaid fee (2026-12-09).
export async function cancelFeeRequest(id, reason = null) {
  return apiFetch(`/payments/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) });
}

// Support records a refund made in the gateway, or clears a review flag (2026-12-09).
export async function adminRecordRefund(id, note, scope = 'full') {
  return apiFetch(`/admin/payments/${id}/refund`, { method: 'POST', body: JSON.stringify({ note, scope }) });
}
export async function adminClearPaymentReview(id) {
  return apiFetch(`/admin/payments/${id}/review-done`, { method: 'POST' });
}

export async function startCheckout(id) {
  return apiFetch(`/payments/${id}/checkout`, { method: 'POST' });
}

export async function mockPay(id) {
  return apiFetch(`/payments/${id}/mock-pay`, { method: 'POST' });
}

export async function downloadReceipt(id, filename = 'receipt.pdf') {
  const { data: res, error } = await apiFetch(`/payments/${id}/receipt`, { returnResponse: true });
  if (error) return { error: error.message || 'Download failed' };
  return _saveBlob(res, filename);
}

// The structured case summary as a PDF (Module 2, 2026-12-05): the case's
// client and its lawyer may download it.
export async function downloadCaseSummaryPdf(caseId, filename = 'case-summary.pdf') {
  const { data: res, error } = await apiFetch(`/cases/${encodeURIComponent(caseId)}/summary.pdf`, { returnResponse: true });
  if (error) return { error: error.message || 'Download failed' };
  return _saveBlob(res, filename);
}

// Notification preferences and personal reminders (Module 7, 2026-12-05).
export async function getNotificationPrefs() {
  return apiFetch('/users/me/notification-preferences');
}

export async function setNotificationPrefs(muted) {
  return apiFetch('/users/me/notification-preferences', { method: 'PUT', body: JSON.stringify({ muted }) });
}

export async function listReminders() {
  return apiFetch('/users/me/reminders');
}

export async function createReminder(body) {
  return apiFetch('/users/me/reminders', { method: 'POST', body: JSON.stringify(body) });
}

export async function cancelReminder(id) {
  return apiFetch(`/users/me/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// Platform settings (Module 9, 2026-12-05).
export async function adminGetSettings() {
  return apiFetch('/admin/settings');
}

export async function adminUpdateSettings(changes) {
  return apiFetch('/admin/settings', { method: 'PUT', body: JSON.stringify(changes) });
}

// The announcement and whether sign-ups are open; no sign-in needed.
export async function getPublicSettings() {
  return apiFetch('/settings/public');
}

// Free / Paid templates and document share links (Module 6, 2026-12-05).
export async function adminListTemplates() {
  return apiFetch('/admin/templates');
}

// plan: "free" | "professional" | "firm" (the website's plan names, 2026-12-06)
export async function adminSetTemplatePlan(templateType, plan) {
  return apiFetch(`/admin/templates/${encodeURIComponent(templateType)}`, { method: 'PUT', body: JSON.stringify({ plan }) });
}

export async function adminSetTemplatePaid(templateType, paid) {
  return apiFetch(`/admin/templates/${encodeURIComponent(templateType)}`, { method: 'PUT', body: JSON.stringify({ paid }) });
}

// Who sees a template (2026-12-08): built-in "clients" | "hidden"; an uploaded
// one also "lawyers" | "both".
export async function adminSetTemplateAudience(templateType, audience) {
  return apiFetch(`/admin/templates/${encodeURIComponent(templateType)}`, { method: 'PUT', body: JSON.stringify({ audience }) });
}

// Admin-uploaded templates (2026-12-08). parse reads a .docx and saves nothing.
export async function adminParseTemplate(file) {
  const fd = new FormData();
  fd.append('file', file);
  return apiFetchMultipart('/admin/templates/parse', fd);
}

export async function adminCreateUploadedTemplate({ label, category, audience, plan, body_html, filename }) {
  return apiFetch('/admin/templates/uploaded', {
    method: 'POST', body: JSON.stringify({ label, category, audience, plan, body_html, filename: filename || null }),
  });
}

export async function adminGetUploadedTemplate(id) {
  return apiFetch(`/admin/templates/uploaded/${encodeURIComponent(id)}`);
}

export async function adminUpdateUploadedTemplate(id, patch) {
  return apiFetch(`/admin/templates/uploaded/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(patch) });
}

// An uploaded copy (Hidden) of any template (2026-12-09).
export async function adminCopyTemplate(templateType) {
  return apiFetch(`/admin/templates/${encodeURIComponent(templateType)}/copy`, { method: 'POST' });
}

export async function adminDeleteUploadedTemplate(id) {
  return apiFetch(`/admin/templates/uploaded/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// The lawyers' template library as the admin left it (2026-12-09): hidden
// ones are not listed; one on a plan above the lawyer's comes without text.
export async function listLawyerTemplates() {
  return apiFetch('/documents/lawyer-templates');
}

// The admin's uploaded templates this user's role is shown (lawyers' Legal
// Drafting), each with its text unless its plan locks it.
export async function listUploadedTemplates() {
  return apiFetch('/documents/uploaded-templates');
}

// A new document from an uploaded template, with the details filled in.
export async function draftFromUploadedTemplate(id, { fields = {}, html = null, caseId = null } = {}, key) {
  return apiFetch(`/documents/v2/uploaded-templates/${encodeURIComponent(id)}/draft`, {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({ fields, html, case_id: caseId }),
  });
}

export async function createShareLink(docId, revisionId = null) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/share-links`, { method: 'POST', body: JSON.stringify({ revision_id: revisionId }) });
}

export async function listShareLinks(docId) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/share-links`);
}

export async function revokeShareLink(docId, linkId) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/share-links/${encodeURIComponent(linkId)}`, { method: 'DELETE' });
}

// Today's AI questions against the admin's free daily limit (2026-12-06).
export async function getChatUsage() {
  return apiFetch('/users/me/chat-usage');
}

// Sidebar modules on/off (2026-12-06).
export async function getMyModules() {
  return apiFetch('/users/me/modules');
}

export async function adminGetModuleDefaults() {
  return apiFetch('/admin/modules');
}

export async function adminSetModuleDefault(role, key, on) {
  return apiFetch('/admin/modules', { method: 'PUT', body: JSON.stringify({ role, key, on }) });
}

export async function adminGetUserModules(userId) {
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/modules`);
}

// value: true | false | null (null = follow the role default)
export async function adminSetUserModule(userId, key, value) {
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/modules`, { method: 'PUT', body: JSON.stringify({ key, value }) });
}

// ─── Billing / subscription ──────────────────────────────────────────────────

export async function billingPlans() {
  return apiFetch('/billing/plans');
}

export async function mySubscription() {
  return apiFetch('/billing/subscription');
}

export async function subscribePlan(tier, cycle = 'monthly') {
  return apiFetch('/billing/subscribe', {
    method: 'POST',
    body: JSON.stringify({ tier, cycle }),
  });
}

export async function cancelSubscription() {
  return apiFetch('/billing/cancel', { method: 'POST' });
}

// ─── Cause-list watcher (lawyer) ─────────────────────────────────────────────

export async function createCauselistWatch({ case_no, title_hint, case_id } = {}) {
  return apiFetch('/causelist/watches', {
    method: 'POST',
    body: JSON.stringify({ case_no, title_hint: title_hint || null, case_id: case_id || null }),
  });
}

export async function listCauselistWatches() {
  return apiFetch('/causelist/watches');
}

// Link a watch to one of my cases (case_id), or unlink it (null).
export async function linkCauselistWatch(id, case_id) {
  return apiFetch(`/causelist/watches/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ case_id: case_id || null }),
  });
}

export async function deleteCauselistWatch(id) {
  return apiFetch(`/causelist/watches/${id}`, { method: 'DELETE' });
}

export async function checkCauselist() {
  return apiFetch('/causelist/check', { method: 'POST' });
}

export async function listCauselistEntries() {
  return apiFetch('/causelist/entries');
}

export async function matchCauselistText(text) {
  return apiFetch('/causelist/match-text', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

// ─── Editor drafts (lawyer Drafter page) ─────────────────────────────────────

export async function saveDocDraft({ draft_id, title, content, template_name, template_icon, case_id } = {}) {
  return apiFetch('/documents/drafts', {
    method: 'POST',
    body: JSON.stringify({
      draft_id: draft_id || null,
      title,
      content,
      template_name: template_name || null,
      template_icon: template_icon || null,
      case_id: case_id || null,
    }),
  });
}

export async function listDocDrafts() {
  return apiFetch('/documents/drafts');
}

/** The client deletes their own case that never went anywhere (no lawyer,
 *  nothing linked). The server refuses anything with a history (409). */
export async function deleteCase(caseId) {
  return apiFetch(`/cases/${caseId}`, { method: 'DELETE' });
}

export async function deleteDocDraft(id) {
  return apiFetch(`/documents/drafts/${id}`, { method: 'DELETE' });
}

export async function rescheduleAppointment(id, { scheduled_at, schedule_version }) {
  return apiFetch(`/appointments/${id}/reschedule`, {
    method: 'PATCH',
    body: JSON.stringify({
      scheduled_at,
      // The schedule the client was looking at. Sent so a write composed
      // against a time they have since moved away from is refused rather than
      // applied — including A -> B -> A, where the time alone is identical.
      ...(Number.isInteger(schedule_version) ? { schedule_version } : {}),
    }),
  });
}

export async function cancelAppointment(id, reason, outcomeCode = null) {
  return apiFetch(`/appointments/${id}/cancel`, {
    method: 'PATCH',
    body: JSON.stringify(outcomeCode ? { reason: reason || null, outcome_code: outcomeCode } : { reason: reason || null }),
  });
}

/* A case summary the client chooses to share with the appointment's lawyer
 * (2026-10-19). Separate from documents: one never shares or revokes the other. */
export async function getSummaryDraft(id) {
  return apiFetch(`/appointments/${encodeURIComponent(id)}/summary/draft`);
}
export async function readSharedSummary(id) {
  return apiFetch(`/appointments/${encodeURIComponent(id)}/summary`);
}
export async function shareSummary(id, text) {
  return apiFetch(`/appointments/${encodeURIComponent(id)}/summary`, { method: 'PUT', body: JSON.stringify({ text }) });
}
export async function revokeSummary(id) {
  return apiFetch(`/appointments/${encodeURIComponent(id)}/summary`, { method: 'DELETE' });
}

/* Moving a CONFIRMED appointment by agreement (2026-10-19): one side proposes,
 * the other accepts or declines, the proposer may withdraw. */
export async function proposeNewTime(id, { scheduledAt, note = "" }) {
  return apiFetch(`/appointments/${encodeURIComponent(id)}/reschedule-proposal`, {
    method: 'POST', body: JSON.stringify({ scheduled_at: scheduledAt, note: note || null }),
  });
}
export async function withdrawNewTime(id) {
  return apiFetch(`/appointments/${encodeURIComponent(id)}/reschedule-proposal/withdraw`, { method: 'POST' });
}
export async function declineNewTime(id) {
  return apiFetch(`/appointments/${encodeURIComponent(id)}/reschedule-proposal/decline`, { method: 'POST' });
}
export async function acceptNewTime(id, proposalId) {
  return apiFetch(`/appointments/${encodeURIComponent(id)}/reschedule-proposal/accept`, {
    method: 'POST', body: JSON.stringify({ proposal_id: proposalId }),
  });
}

export async function completeAppointment(id, { lawyer_notes, meeting_link, lawyer_view } = {}) {
  // `lawyer_view` (2026-12-10): {choice, reason}, shown to the client.
  return apiFetch(`/appointments/${id}/complete`, {
    method: 'PATCH',
    body: JSON.stringify({ lawyer_notes: lawyer_notes || null, meeting_link: meeting_link || null,
      ...(lawyer_view ? { lawyer_view } : {}) }),
  });
}

/** Consultations this lawyer has finished and not recorded an outcome for.
 *
 * KEYSET, not a page number. Rows leave this queue as outcomes are recorded,
 * so an offset would shift under the caller and the next page would step over
 * a row nobody has seen. Pass `next_cursor` back WHOLE — it carries the sort
 * position and the cutoff the scan started with, and the server refuses a
 * partial one rather than silently restarting at the beginning.
 *
 * The lawyer is taken from the token; there is deliberately no way to ask for
 * somebody else's queue.
 */
export async function listPendingOutcomes({ page_size, cursor, immediate } = {}) {
  const params = new URLSearchParams();
  if (page_size) params.set('page_size', String(page_size));
  // The Needs outcome list (2026-10-20): listed the moment a meeting ends; the
  // server's two-hour grace is for reminders only.
  if (immediate) params.set('immediate', 'true');
  if (cursor) {
    params.set('after_end_at', cursor.after_end_at);
    params.set('after_id', cursor.after_id);
    params.set('cutoff', cursor.cutoff);
  }
  const qs = params.toString();
  return apiFetch(`/appointments/outcomes/pending${qs ? `?${qs}` : ''}`);
}

export async function markNoShow(id) {
  return apiFetch(`/appointments/${id}/no-show`, { method: 'PATCH' });
}

/** A lawyer's own working-hours configuration, as the public sees it.
 *
 * `configured: false` means they have not set any. It does NOT mean "closed",
 * and it must never be rendered as a list of plausible office hours — nobody
 * here is entitled to say when somebody else works.
 */
/** Report that an appointment's record is wrong.
 *
 * FILING CHANGES NOTHING. The appointment keeps whatever status it has; this
 * opens a case for support. An identical retry returns the existing report
 * rather than filing a second one; a retry saying something different is a
 * 409.
 */
export async function openAppointmentDispute(appointment_id, { category, statement }) {
  return apiFetch(`/appointments/${appointment_id}/disputes`, {
    method: 'POST',
    body: JSON.stringify({ category, statement }),
  });
}

/** Reports this client has filed about one appointment. Never carries the
 * private support note. */
export async function listAppointmentDisputes(appointment_id) {
  return apiFetch(`/appointments/${appointment_id}/disputes`);
}

/** Support queue: open reports, oldest first, paginated server-side. */
export async function listOpenDisputes({ page, page_size } = {}) {
  const params = new URLSearchParams();
  if (page) params.set('page', String(page));
  if (page_size) params.set('page_size', String(page_size));
  const qs = params.toString();
  return apiFetch(`/admin/appointment-disputes${qs ? `?${qs}` : ''}`);
}

/** Decide a report. `expected_version` is required: two officers working the
 * same queue must not silently overwrite each other's decision. */
export async function resolveDispute(dispute_id, {
  expected_version, decision, resolution_explanation, support_note,
}) {
  return apiFetch(`/admin/appointment-disputes/${dispute_id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      expected_version, decision, resolution_explanation,
      support_note: support_note || null,
    }),
  });
}

export async function getLawyerWorkingHours(lawyer_id) {
  return apiFetch(`/lawyers/${lawyer_id}/availability`);
}

/** Times a client may actually book, computed on the server.
 *
 * working hours − days off − pending/confirmed appointments − past times.
 * ADVICE, NOT A RESERVATION: the unique slot indexes still decide between two
 * clients offered the same slot at the same moment.
 */
export async function getBookableSlots(lawyer_id, { from, to, duration_minutes } = {}) {
  const params = new URLSearchParams({ from });
  if (to) params.set('to', to);
  if (duration_minutes) params.set('duration_minutes', String(duration_minutes));
  return apiFetch(`/lawyers/${lawyer_id}/bookable-slots?${params.toString()}`);
}

/** The caller's own schedule, reasons for days off included. */
export async function getMyWorkingHours() {
  return apiFetch('/lawyers/me/availability');
}

/** Replace the caller's whole schedule.
 *
 * Wholesale, never patched: the rule that matters most — no two intervals on
 * one weekday may overlap — is about the set as a whole.
 */
// ── Lawyer diary: the lawyer's own meetings and events ──
// Private to the lawyer; not appointments (only clients book those).

/** Entries starting in [start, end) — ISO strings with an offset, at most 62 days apart. */
export async function listLawyerEvents({ start, end }) {
  const p = new URLSearchParams({ start, end });
  return apiFetch(`/lawyer-events?${p}`);
}

export async function createLawyerEvent(body) {
  return apiFetch('/lawyer-events', { method: 'POST', body: JSON.stringify(body) });
}

export async function deleteLawyerEvent(id) {
  return apiFetch(`/lawyer-events/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function saveMyWorkingHours({ working_hours, exceptions }) {
  return apiFetch('/lawyers/me/availability', {
    method: 'PUT',
    body: JSON.stringify({
      working_hours: working_hours || [],
      exceptions: exceptions || [],
    }),
  });
}

// ─── Engagements (hire a lawyer) ─────────────────────────────────────────────
//
//   client requests → lawyer proposes terms → CLIENT accepts → case is linked
//                                           ↘ client declines
//   accepted → complete (handshake) | terminate (either party, with a reason)
//
// Client acceptance is the only path that assigns a lawyer to a case. It used
// to be the lawyer's `accept` call, which set the fee and took the case at
// once — so the client saw the price for the first time from inside a
// relationship they could not leave. `acceptEngagement` is gone rather than
// deprecated; keeping it would keep that gap open.

// The caller's completed consultations with this lawyer that can lead to a
// hire. Scoped to the one lawyer and unpaged, so an eligible consultation is
// never missed because it fell outside a page of the client's diary. The
// server still re-checks whichever one the request names.
export async function listHireConsultations(lawyer_id) {
  return apiFetch(`/appointments/hire-eligible/${encodeURIComponent(lawyer_id)}`);
}

// `appointment_id` is REQUIRED: a new hire follows a completed consultation
// with the same lawyer (AGREEMENTS_PRODUCT_PLAN.md §17 R5-1).
export async function requestEngagement({ case_id, lawyer_id, appointment_id, message }) {
  return _changesEngagement(apiFetch('/engagements', {
    method: 'POST',
    body: JSON.stringify({ case_id, lawyer_id, appointment_id, message: message || null }),
  }));
}

// The client shell (sidebar badge), Overview, Lawyers and Tracking all read
// the engagement list, often in the same moment: opening Overview fetched it
// twice. A read within ENGAGEMENTS_REUSE_MS of an identical one shares its
// request. Kept deliberately short, and dropped by every engagement change made
// here, because the LAWYER can change an engagement too (proposed terms), so a
// longer cache would show the client a stale state. Each caller gets its own
// copy of the data, so one screen sorting its list cannot reorder another's.
const ENGAGEMENTS_REUSE_MS = 2000;
const _engagementReads = new Map();
export function invalidateEngagements() { _engagementReads.clear(); }
const _ownCopy = (res) => (res && res.data && typeof structuredClone === 'function'
  ? { ...res, data: structuredClone(res.data) } : res);
export async function listEngagements({ status, caseId = null } = {}) {
  // `caseId` (2026-11-23): one case's requests, filtered by the server. It is
  // part of the reuse key, so a case read never stands in for the full list.
  const p = new URLSearchParams();
  if (status) p.set('status', status);
  if (caseId) p.set('case_id', caseId);
  const qs = p.toString() ? `?${p}` : '';
  const hit = _engagementReads.get(qs);
  if (hit && Date.now() - hit.at < ENGAGEMENTS_REUSE_MS) return hit.request.then(_ownCopy);
  const request = apiFetch(`/engagements${qs}`).then(res => {
    if (!res || res.error) _engagementReads.delete(qs);
    return res;
  });
  _engagementReads.set(qs, { at: Date.now(), request });
  return request.then(_ownCopy);
}
// Every engagement change drops the shared reads, so the next list is fresh.
const _changesEngagement = (request) => { invalidateEngagements(); return request.finally(invalidateEngagements); };

// Lawyer: answer a request with a price. Claims nothing.
export async function proposeEngagementTerms(engagement_id, { fee_amount, fee_type, scope_note } = {}) {
  return _changesEngagement(apiFetch(`/engagements/${engagement_id}/propose-terms`, {
    method: 'PATCH',
    body: JSON.stringify({
      fee_amount,
      fee_type,
      scope_note: scope_note || null,
    }),
  }));
}

// Client: agree to the proposed terms. THIS assigns the lawyer.
export async function acceptEngagementTerms(engagement_id) {
  return _changesEngagement(apiFetch(`/engagements/${engagement_id}/accept-terms`, { method: 'PATCH' }));
}

// Client: refuse the proposed terms; the case goes back on the market.
export async function declineEngagementTerms(engagement_id, reason) {
  return _changesEngagement(apiFetch(`/engagements/${engagement_id}/decline-terms`, {
    method: 'PATCH',
    body: JSON.stringify({ reason: reason || null }),
  }));
}

// Either party. Without `one_sided` the first call proposes and the second
// (from the other party) confirms.
// A lawyer closes their own walk-in case (2026-12-09).
export async function closeWalkInCase(case_id, { note } = {}) {
  return apiFetch(`/cases/${case_id}/close-walk-in`, {
    method: 'POST',
    body: JSON.stringify({ note: note || null }),
  });
}

export async function completeEngagement(engagement_id, { note, one_sided } = {}) {
  return _changesEngagement(apiFetch(`/engagements/${engagement_id}/complete`, {
    method: 'PATCH',
    body: JSON.stringify({ note: note || null, one_sided: !!one_sided }),
  }));
}

// Either party, no confirmation, reason required.
export async function terminateEngagement(engagement_id, reason) {
  return _changesEngagement(apiFetch(`/engagements/${engagement_id}/terminate`, {
    method: 'PATCH',
    body: JSON.stringify({ reason }),
  }));
}

export async function declineEngagement(engagement_id, reason) {
  return _changesEngagement(apiFetch(`/engagements/${engagement_id}/decline`, {
    method: 'PATCH',
    body: JSON.stringify({ reason: reason || null }),
  }));
}

export async function cancelEngagement(engagement_id) {
  return _changesEngagement(apiFetch(`/engagements/${engagement_id}/cancel`, { method: 'PATCH' }));
}

// Read back an uploaded evidence file, saving it the way every other download
// in this file does. Served through the API, not a static path, so the
// ownership check cannot be bypassed by guessing a filename.
export async function downloadIntakeEvidence(sessionToken, fileId, filename = 'evidence') {
  const { data: res, error } = await apiFetch(
    `/intake/${sessionToken}/evidence/${fileId}`, { returnResponse: true });
  if (error) return { error: error.message || 'Download failed' };
  return _saveBlob(res, filename);
}

// Remove an uploaded file — record AND bytes. The ✕ used to filter a React
// array and leave the file on the server for ever.
export async function deleteIntakeEvidence(sessionToken, fileId) {
  return apiFetch(`/intake/${sessionToken}/evidence/${fileId}`, { method: 'DELETE' });
}

// ─── Notifications ────────────────────────────────────────────────────────────
export async function getNotifications() {
  return apiFetch('/notifications');
}

export async function markNotificationRead(notification_id) {
  return apiFetch(`/notifications/${notification_id}/read`, { method: 'PATCH' });
}

/* `before`: the newest notice the reader had loaded (2026-12-09), so one that
 * arrived while they looked is not marked read unseen. Optional. */
export async function markAllNotificationsRead(before = null) {
  return apiFetch('/notifications/read-all', {
    method: 'POST',
    ...(before ? { body: JSON.stringify({ before }) } : {}),
  });
}

// ─── Agreements ───────────────────────────────────────────────────────────────

/* Create, sign and send in ONE call.
 *
 * WAS TWO CALLS: create, then sign. Between them the counterparty had been
 * notified of an agreement its sender had not signed, and the wizard showed
 * "SIGNED" as soon as the first returned. The signature travels with the
 * request now, and the backend writes both in one transaction.
 *
 * `Idempotency-Key` is REQUIRED by the route. A retry after a timeout must not
 * produce a second agreement, and the caller is the only one who knows the two
 * attempts were the same intent.
 *
 * `party_ids` entries name EITHER a registered user or an email address:
 *   { user_id: "..." }                      a party who signs from their account
 *   { email: "x@y.pk", full_name: "..." }   invited; signs via a one-time link
 */
export async function createAgreement({ title, body_html, body_format, party_ids, case_id,
                                        method, signature_data, consent,
                                        idempotency_key, derived_from }) {
  return apiFetch('/agreements', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotency_key || idempotencyKey() },
    // `body_format` only when given: absent means plain text, as before.
    // `derived_from` (2026-12-08): { agreement_id, kind: "revise" | "amend" }.
    body: JSON.stringify({ title, body_html, ...(body_format ? { body_format } : {}),
                           party_ids, case_id, method, signature_data, consent,
                           ...(derived_from ? { derived_from } : {}) }),
  });
}

/* Request changes / amendments (2026-12-08). Signed text is never edited:
 * changes on a PENDING agreement end it with a list for the author; an
 * amendment request on an EXECUTED one changes nothing and asks the author to
 * send an "Amendment to ..." agreement. `changes`: [{ clause?, request }]. */
export async function requestAgreementAmendment(agreement_id, changes, note = null) {
  return apiFetch(`/agreements/${encodeURIComponent(agreement_id)}/amendment-request`, {
    method: 'POST',
    body: JSON.stringify({ changes, note: (note || '').trim() || null }),
  });
}

export async function getAgreementPrefill(agreement_id, mode) {
  return apiFetch(`/agreements/${encodeURIComponent(agreement_id)}/prefill?mode=${encodeURIComponent(mode)}`);
}

/* The canonical form of a rich agreement body. The builder shows THIS at Review
 * and sends it, because the server refuses a rich body it would have to change:
 * the text that is hashed and signed is the text the creator reviewed. */
export async function previewAgreementBody(body_html) {
  return apiFetch('/agreements/body-preview', {
    method: 'POST',
    body: JSON.stringify({ body_html }),
  });
}

/* What an invited signer may read, with no account. The token goes in the BODY
 * — a path or query parameter lands in logs, history and referrer headers, and
 * this token is the whole authority to sign. */
export async function viewAgreementByInvitation(token) {
  return apiFetch('/agreements/invitation/view', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export async function signAgreementByInvitation({ token, method, signature_data,
                                                  consent }) {
  return apiFetch('/agreements/invitation/sign', {
    method: 'POST',
    body: JSON.stringify({ token, method, signature_data, consent }),
  });
}

/* An invited signer declines, with the reason the sender is told (2026-12-07).
 * The token travels in the BODY, as for viewing and signing. */
export async function declineAgreementByInvitation({ token, reason }) {
  return apiFetch('/agreements/invitation/decline', {
    method: 'POST',
    body: JSON.stringify({ token, reason }),
  });
}

/* The executed copy, for an invited signer who signed (2026-12-09). They have
 * no account, so the account route could never serve them. Token in the BODY. */
export async function downloadExecutedByInvitation(token) {
  const { data: res, error } = await apiFetch('/agreements/invitation/executed-pdf', {
    method: 'POST',
    body: JSON.stringify({ token }),
    returnResponse: true,
  });
  if (error) return { error: error.message || error.detail || 'Download failed' };
  return _saveBlob(res, 'signed-agreement.pdf');
}

/* A FRESH LINK for an invited signer whose old one never arrived — filtered by
 * their mail server, or lost when the one-time panel was closed. The response
 * carries the new token exactly once, like the original send, and says whether
 * the email went out. The previous link stops working. */
export async function reissueAgreementInvitation(agreement_id, party_id) {
  return apiFetch(
    `/agreements/${encodeURIComponent(agreement_id)}/invitations/${encodeURIComponent(party_id)}/reissue`,
    { method: 'POST' });
}

/* REMOVE FROM MY LIST, not delete. `DELETE /agreements/drafts/{id}` removes an
 * unsent draft and refuses anything else, because a sent agreement is a record
 * the other parties hold too. This hides it for the caller alone and is
 * reversible with unarchiveAgreement. */
export async function archiveAgreement(agreement_id) {
  return apiFetch(`/agreements/${encodeURIComponent(agreement_id)}/archive`,
                  { method: 'POST' });
}

export async function unarchiveAgreement(agreement_id) {
  return apiFetch(`/agreements/${encodeURIComponent(agreement_id)}/unarchive`,
                  { method: 'POST' });
}

export async function revokeAgreementInvitation(agreement_id, party_id) {
  return apiFetch(
    `/agreements/${encodeURIComponent(agreement_id)}/invitations/${encodeURIComponent(party_id)}/revoke`,
    { method: 'POST' });
}

export async function signAgreement(agreement_id, method, signature_data, consent) {
  return apiFetch(`/agreements/${agreement_id}/sign`, {
    method: 'POST',
    body: JSON.stringify({ method, signature_data, consent }),
  });
}

// The counterpart to signAgreement. Without it a party could only sign or
// ignore: the backend has supported refusal since AgreementStatus.CANCELLED
// existed, and the UI rendered a "Rejected" filter for a state nothing could
// reach. A legal product that lets someone commit but not refuse is one-sided.
//
// `reason` is optional and bounded at 2000 chars server-side (AgreementDecline).
/* The sender takes back an agreement still waiting for signatures (2026-12-09). */
export async function withdrawAgreement(agreement_id, reason = null) {
  return apiFetch(`/agreements/${encodeURIComponent(agreement_id)}/withdraw`, {
    method: 'POST',
    body: JSON.stringify({ reason: (typeof reason === 'string' && reason.trim()) || null }),
  });
}

export async function declineAgreement(agreement_id, reason = null, changes = null) {
  const trimmed = typeof reason === 'string' ? reason.trim() : '';
  return apiFetch(`/agreements/${agreement_id}/decline`, {
    method: 'POST',
    body: JSON.stringify({ reason: trimmed || null,
                           ...(changes && changes.length ? { changes } : {}) }),
  });
}

/* Whether the client builder is on: the server's switch, the only one. */
export async function getAgreementCapabilities() {
  return apiFetch('/agreements/capabilities');
}

export async function getAgreement(agreement_id) {
  return apiFetch(`/agreements/${agreement_id}`);
}

// ─── Active sessions ──────────────────────────────────────────────────────────
//
// The backend has listed and revoked sessions all along and nothing called it,
// so "sign out everywhere" — the control that matters after a device is lost or
// a password is exposed — existed and was unreachable from the UI.

export async function listSessions() {
  return apiFetch('/auth/sessions');
}

export async function revokeSession(session_id) {
  return apiFetch(`/auth/sessions/${encodeURIComponent(session_id)}`, {
    method: 'DELETE',
  });
}

// Ends every session including this one, and the server clears the refresh
// cookie. The caller is responsible for sending the user back to the login
// screen — see SessionsPanel, which does not try to keep the page usable
// afterwards.
export async function revokeAllSessions() {
  return apiFetch('/auth/sessions/revoke-all', { method: 'POST' });
}

// ─── Lawyer Profile ───────────────────────────────────────────────────────────
// ─── Lawyer KYC documents (onboarding "Credentials & Photo") ────────────────
// kind: "photo" | "bar_certificate" | "education" | "professional".
export async function listMyKycDocuments() {
  return apiFetch('/users/me/kyc/documents');
}

// A rejected lawyer asks for verification to be reviewed again (the only way
// back to pending; the server refuses when there is nothing to resubmit).
export async function resubmitKyc() {
  return apiFetch('/users/me/kyc/resubmit', { method: 'POST' });
}

export async function uploadKycDocument(kind, file) {
  const fd = new FormData();
  fd.append('kind', kind);
  fd.append('file', file);
  return apiFetchMultipart('/users/me/kyc/documents', fd);
}

/** Is this Bar number free for me? (2026-12-10) {available, message}. */
export async function checkBarNumber(bar_number) {
  return apiFetch('/users/me/lawyer-profile/bar-number-check', {
    method: 'POST',
    body: JSON.stringify({ bar_number }),
  });
}

export async function updateLawyerProfile(updates) {
  return apiFetch('/users/me/lawyer-profile', {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

/* One page of the caller's agreements: {items, total, page, page_size, pages}.
 *
 * NO USER ID, deliberately. The server answers for whoever the token says you
 * are; a user id in the query string would be a request for somebody else's
 * agreements, and `status=draft` would then be a way to read a lawyer's unsent
 * wording. Paging and filtering describe the SLICE, never the subject.
 *
 * The rows carry no `body_html`. Open an agreement to read it. */
export async function listAgreements({ page = 1, page_size = 20, status = null,
                                       archived = false, case_id = null, unlinked = false } = {}) {
  const p = new URLSearchParams({ page, page_size });
  if (status) p.set('status', status);
  if (case_id) p.set('case_id', case_id);
  else if (unlinked) p.set('unlinked', 'true');   // on no matter
  if (archived) p.set('archived', 'true');
  const r = await apiFetch(`/agreements?${p}`);
  // Agreements turned off for this user by the admin (2026-12-06): every screen
  // that lists them (Overview, My Cases, a case, the lawyer dashboard) reads
  // "none" instead of "could not load". The Agreements page itself is locked.
  if (r?.status === 403 && (r.error?.code === 'module_off' || r.error?.error?.code === 'module_off')) {
    return { data: { items: [], total: 0, page: 1, pages: 1 }, error: null, status: 200, moduleOff: true };
  }
  return r;
}

/* Download the executed agreement with its signature record.
 *
 * The bytes are rendered SERVER-SIDE from the stored row. The body, the
 * signatures and the audit log never travel as JSON -- only the finished
 * document does -- so there is no client-side assembly here to get wrong.
 *
 * Only a party to a fully executed agreement gets one. A non-party is told it
 * does not exist rather than refused, so this surfaces as an ordinary "not
 * found" and must not be reported as though the user lacked permission for
 * something they can see. */
export async function downloadExecutedAgreement(agreementId, filename) {
  const { data: res, error } = await apiFetch(
    `/agreements/${encodeURIComponent(agreementId)}/pdf`,
    { returnResponse: true },
  );
  if (error) return { error: error.message || 'Download failed' };
  return _saveBlob(res, filename || `agreement-${agreementId}.pdf`);
}

// ─── Agreement drafts (Gate 3C routes) ───────────────────────────────────────
//
// A draft is the lawyer's private working copy. It reaches nobody until it is
// SENT, and sending and signing are one call — the parked two-step wizard could
// leave a counterparty holding an agreement its sender never signed.
//
// Three things travel with these calls that the older /agreements routes never
// carried, and each exists to stop a specific failure:
//
//   expected_version       optimistic concurrency. Two tabs editing one draft
//                          must not silently overwrite each other.
//   expected_body_sha256   the digest of the wording the signer actually READ.
//                          If a concurrent edit landed, it will not match and
//                          the send is refused rather than binding them to text
//                          they never saw.
//   Idempotency-Key        a retry of a lost response must not send twice.

export async function createDraft({ title, body_html, client_id, case_id }) {
  return apiFetch('/agreements/drafts', {
    method: 'POST',
    body: JSON.stringify({ title, body_html, client_id, case_id }),
  });
}

/* An edit. `expected_version` is REQUIRED — the server rejects the call
   without it, and that is deliberate: a save that does not say what it
   believed it was editing cannot be checked for conflicts.

   A field that is absent OR null is left out of the payload entirely. Absent
   already falls out of JSON.stringify, which drops undefined; NULL does not,
   and `{"title": null}` is a 422 against a schema whose title has
   min_length=1. Both spellings mean the same thing to a caller — "I am not
   changing this" — so both are treated the same here rather than one of them
   failing the save for a field the caller never meant to touch. */
export async function updateDraft(agreementId, { expected_version, title, body_html }) {
  return apiFetch(`/agreements/drafts/${encodeURIComponent(agreementId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      expected_version,
      ...(title != null ? { title } : {}),
      ...(body_html != null ? { body_html } : {}),
    }),
  });
}

export async function deleteDraft(agreementId) {
  return apiFetch(`/agreements/drafts/${encodeURIComponent(agreementId)}`, {
    method: 'DELETE',
  });
}

/* Sign and send, in one server-side transaction.
 *
 * `key` is minted once per INTENT (see idempotencyKey) and reused by every
 * retry of that same send. A fresh key on a retry is a second agreement. */
export async function sendDraft(
  agreementId,
  { expected_version, expected_body_sha256, method = 'typed', signature_data, consent },
  key,
) {
  return apiFetch(`/agreements/drafts/${encodeURIComponent(agreementId)}/send`, {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({
      expected_version, expected_body_sha256, method, signature_data, consent,
    }),
  });
}

// The body digest lives in lib/agreementBody.js, not here. It is pure
// computation rather than a request, and the test loader replaces this module
// with spies for any component that imports it -- which would have made the
// one value a signature record depends on unobservable in a mounted test.

// ─── AI ──────────────────────────────────────────────────────────────────────
// opts: { templateId?: "chat" | "case_context", context?: object, history?: array }
// `context` is a whitelisted set of case fields (case_title, case_type, court,
// client_name, next_hearing) — the server ignores any free-text system prompt.
export async function aiQuery(message, { templateId = "chat", context = {}, history = [] } = {}) {
  return apiFetch('/ai/query', {
    method: 'POST',
    body: JSON.stringify({ message, template_id: templateId, context, history }),
  });
}

// ─── Inheritance (Faraid) calculator ─────────────────────────────────────────
export async function inheritanceCalculate(estate_value, heirs) {
  return apiFetch('/inheritance/calculate', {
    method: 'POST',
    body: JSON.stringify({ estate_value, heirs }),
  });
}

// The one-click document tools below take an optional Idempotency-Key (see
// lib/intentKey.js). Same key + same request replays the document already made.
export async function inheritanceSettlementPdf({ estate_value, heirs, deceased_name, date_of_death, estate_description }, key = null) {
  return apiFetch('/inheritance/settlement-pdf', {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({ estate_value, heirs, deceased_name, date_of_death, estate_description }),
  });
}

export async function inheritanceDemandLetter(payload, key = null) {
  return apiFetch('/inheritance/demand-letter', {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify(payload),
  });
}

export async function wasiyyatCompute(payload) {
  return apiFetch('/inheritance/wasiyyat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function wasiyyatPdf(payload, key = null) {
  return apiFetch('/inheritance/wasiyyat-pdf', {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify(payload),
  });
}

// ─── Special-Court forum lookup (property disputes) ──────────────────────────

export async function disputeSpecialCourtProvinces() {
  return apiFetch('/disputes/special-court/provinces');
}
export async function disputeSpecialCourtPath(province) {
  return apiFetch(`/disputes/special-court/path?province=${encodeURIComponent(province)}`);
}

// Property-dispute intake (Special Courts, 2024 Act) — Phase 5a/5b/5c
export async function disputeFilingRisk(province) {
  return apiFetch(`/disputes/filing-risk?province=${encodeURIComponent(province)}`);
}
export async function disputeEligibility(id_type, days_abroad) {
  return apiFetch('/disputes/eligibility', { method: 'POST', body: JSON.stringify({ id_type, days_abroad }) });
}
export async function disputeClassify(text) {
  return apiFetch('/disputes/classify', { method: 'POST', body: JSON.stringify({ text }) });
}
export async function disputeCreate(payload) {
  return apiFetch('/disputes', { method: 'POST', body: JSON.stringify(payload) });
}
export async function disputeList() {
  return apiFetch('/disputes');
}
export async function disputeDraftPetition(id, key = null) {
  return apiFetch(`/disputes/${id}/petition`, { method: 'POST', headers: v2Headers(key) });
}
// Case-brief handoff (read/handoff only — no fee, engagement or payment)
export async function disputeSendToLawyer(id) {
  return apiFetch(`/disputes/${id}/send-to-lawyer`, { method: 'POST' });
}
export async function disputeBrief(id) {
  return apiFetch(`/disputes/${id}/brief`);
}
export async function disputeLawyerInbox() {
  return apiFetch('/disputes/lawyer/inbox');
}

// ─── Legal calculators ────────────────────────────────────────────────────────

export async function courtFeeCalculate(payload) {
  return apiFetch('/calculators/court-fee', { method: 'POST', body: JSON.stringify(payload) });
}

export async function labourDuesCalculate(payload) {
  return apiFetch('/calculators/labour-dues', { method: 'POST', body: JSON.stringify(payload) });
}

export async function labourDemandPdf(payload, key = null) {
  return apiFetch('/calculators/labour-demand-pdf', {
    method: 'POST', headers: v2Headers(key), body: JSON.stringify(payload) });
}

// ─── Bail checker ─────────────────────────────────────────────────────────────

export async function bailSearch(q, limit = 12) {
  const params = new URLSearchParams({ q: q || '', limit: String(limit) });
  return apiFetch(`/bail/search?${params.toString()}`);
}

export async function bailCheck({ law = 'PPC', section, arrested = true }) {
  return apiFetch('/bail/check', { method: 'POST', body: JSON.stringify({ law, section, arrested }) });
}

// Thumbs up/down on an AI answer (quality-feedback flywheel).
export async function rateAnswer({ request_id, session_id, rating, comment = null, source = 'chat' }) {
  return apiFetch('/ai/rate', {
    method: 'POST',
    body: JSON.stringify({ request_id, session_id, rating, comment, source }),
  });
}

// One-description fast path: legal notice / FIR pack / FIA complaint without a case.
export async function quickNotice(text, template_type = 'legal_notice', fields = null, key = null) {
  return apiFetch('/documents/quick-notice', {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({ text, template_type, fields }),
  });
}

// RAG-grounded research (LangGraph pipeline) — returns { answer, citations, confidence } or a clarification question.
/** Attach a document to the lawyer's research chat; returns {id, filename, chars, truncated}. */
export async function attachResearchDocument(file) {
  const fd = new FormData();
  fd.append('file', file, file.name);
  return apiFetchMultipart('/ai/research/attachments', fd);
}

export async function aiResearch(message, session_id, { language = 'en', province = null, history = [], case_id = null, client_message_id = null, attachment_id = null, signal = null } = {}) {
  // `case_id` only — never case facts. The server fetches the case, checks the
  // caller is assigned to it, and whitelists the fields that reach the model.
  // Sending facts from here meant the browser decided what the model believed
  // about a matter, with nothing verifying the sender was on the case.
  return apiFetch('/ai/research', {
    method: 'POST',
    // `client_message_id` identifies the whole TURN, not just the message: the
    // server claims it before the graph runs, so a retry replays the first
    // answer instead of paying a provider for a second one.
    //
    // `history` is sent for backward compatibility and is IGNORED by the
    // server, which rebuilds the conversation from its own stored record. The
    // browser used to decide what the model believed had already been said —
    // a tab could drop an assistant message or invent one — and a reopened
    // conversation carried no history at all.
    body: JSON.stringify({ message, session_id, language, province, history, case_id, client_message_id, ...(attachment_id ? { attachment_id } : {}) }),
    // Lets the caller impose a deadline and offer a Stop. Aborting only ends
    // the WAIT — the turn keeps running on the server until it is cancelled
    // there, which is what `cancelResearchTurn` is for.
    signal,
  });
}

// Stop a turn that is still running.
//
// This does not stop the provider call — that is in flight and cannot be
// recalled. It discards the ANSWER: the server clears the turn's lease, so the
// running worker's fenced completion matches nothing and stores no message.
// The work is paid for either way; what this buys is that a user who changed
// their mind is not handed an answer they said they no longer wanted, and the
// conversation is usable again immediately instead of after the lease expires.
export async function cancelResearchTurn(session_id, client_message_id) {
  return apiFetch(`/research-conversations/${session_id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ client_message_id }),
  });
}

export async function cancelClientTurn(session_id, client_message_id) {
  return apiFetch(`/conversations/${session_id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ client_message_id }),
  });
}

// Open the corpus document behind a citation, in a new tab.
//
// `path` is the `source_url` the SERVER stamped onto the citation — it is only
// present when the document is really held, so this is never called on a link
// that would 404. It cannot be a plain <a href>: /ai/source is bearer-
// authenticated like every other API route, and a new tab carries no
// Authorization header, so an anchor would open a 401 page. Same
// fetch-then-blob route the document downloads already take, except the tab is
// opened rather than a file saved — this is a citation being checked mid-answer.
export async function openSourceDocument(path, label = 'source document') {
  if (!path) return { error: 'No source document for this citation' };
  // `path` comes back with the /api/v1 prefix the server publishes; BASE
  // already carries it, so strip it rather than requesting /api/v1/api/v1/...
  return _openAuthenticatedInNewTab(path.replace(/^\/api\/v1/, ''), label);
}

/* Fetch a bearer-authenticated file and open it in a new tab. Shared by every
   "open this document" action: a failed fetch, an unreadable body and a
   blocked pop-up each come back as { error }, never as a button that silently
   does nothing. Returns { data: true } on success. */
async function _openAuthenticatedInNewTab(rel, label) {
  const { data: res, error } = await apiFetch(rel, { returnResponse: true });
  if (error) return { error: error.message || `Could not open ${label}` };
  let blob;
  try {
    blob = await res.blob();
  } catch {
    return { error: `Could not open ${label}` };
  }
  const url = URL.createObjectURL(blob);
  // The fetch above means this window.open no longer happens inside the click's
  // own task, so a strict popup blocker can refuse it. Detected and reported
  // rather than left as a chip that appears to do nothing when pressed.
  //
  // NOT with the "noopener" feature: per the HTML spec that makes window.open
  // return null even when the tab DID open, so a successful open read as
  // "blocked" and the URL was revoked under the new tab. The opener link is
  // cut by hand instead, which is what noopener existed to do.
  const win = window.open(url, '_blank');
  if (!win) {
    URL.revokeObjectURL(url);
    return { error: 'Your browser blocked the new tab — allow pop-ups for this site' };
  }
  try { win.opener = null; } catch { /* cross-origin: already isolated */ }
  // Long enough for the tab to have read the object URL; revoking immediately
  // aborts the load in Firefox and Safari.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { data: true };
}

/* ── Persistent AI conversations ──────────────────────────────────────────
 *
 * Two surfaces, two endpoints, one rule: the server scopes every read and write
 * to the authenticated caller, so none of these helpers sends a user id. A
 * conversation that is not yours does not come back.
 *
 * The client surface has NO case binding — the case id used to be read off the
 * WebSocket frame and stored with no check. Only research conversations take a
 * `case_id`, and the server verifies it against the case record before storing.
 */

// One PAGE of conversations: { conversations, next_cursor, has_more }.
//
// `after` is an opaque cursor from a previous page, not an offset. The server
// keys it on (updated_at, _id) because a conversation answered while the user
// is scrolling moves to the top — under an offset that shifts every later row
// and page two repeats what page one ended on.
export async function listConversations(
  { includeArchived = false, limit = 30, after = null, search = null } = {},
) {
  const params = new URLSearchParams({
    include_archived: String(includeArchived), limit: String(limit),
  });
  if (after) params.set('after', after);
  if (search) params.set('search', search);
  return apiFetch(`/conversations?${params.toString()}`);
}

// Creates a REAL persisted conversation and returns its server-minted id.
// "New Chat" used to be a client-side array reset with a browser-generated id,
// so nothing existed until the first answer and a refresh lost the chat.
export async function createConversation(title = null) {
  return apiFetch('/conversations', {
    method: 'POST',
    body: JSON.stringify({ title, case_id: null }),
  });
}

// Full message history, with the trust metadata each answer originally showed.
export async function getConversation(
  session_id, { afterSeq = null, beforeSeq = null, pageSize = 50 } = {},
) {
  // Reads from the END by default: with no cursor the server returns the
  // NEWEST page, because a reader opens a conversation at its end. Follow
  // `older_cursor` while `has_older` is true to walk backwards.
  //
  // `afterSeq` still walks forward from a point, for a caller that wants a
  // conversation from its beginning.
  const params = new URLSearchParams({ page_size: String(pageSize) });
  if (afterSeq !== null && afterSeq !== undefined) params.set('after_seq', String(afterSeq));
  if (beforeSeq !== null && beforeSeq !== undefined) params.set('before_seq', String(beforeSeq));
  return apiFetch(`/conversations/${encodeURIComponent(session_id)}?${params.toString()}`);
}

export async function renameConversation(session_id, title) {
  return apiFetch(`/conversations/${encodeURIComponent(session_id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });
}

export async function deleteConversation(session_id) {
  return apiFetch(`/conversations/${encodeURIComponent(session_id)}`, {
    method: 'DELETE',
  });
}

// Lawyer research conversations. `case_id` filters to one matter; the literal
// string "none" selects general (unbound) research, which is how the UI
// switches between the two.
// One PAGE of research conversations. Same envelope as the client list.
export async function listResearchConversations(
  { caseId = null, includeArchived = false, limit = 30, after = null,
    search = null } = {},
) {
  const params = new URLSearchParams({
    include_archived: String(includeArchived), limit: String(limit),
  });
  if (caseId) params.set('case_id', caseId);
  if (after) params.set('after', after);
  if (search) params.set('search', search);
  return apiFetch(`/research-conversations?${params.toString()}`);
}

export async function createResearchConversation({ title = null, caseId = null } = {}) {
  return apiFetch('/research-conversations', {
    method: 'POST',
    body: JSON.stringify({ title, case_id: caseId }),
  });
}

// Returns messages plus `pending_question` — set when the last turn ended by
// asking for facts rather than answering.
export async function getResearchConversation(
  session_id, { afterSeq = null, beforeSeq = null, pageSize = 50 } = {},
) {
  // Same contract as the client surface — newest page first, then
  // `older_cursor` backwards.
  const params = new URLSearchParams({ page_size: String(pageSize) });
  if (afterSeq !== null && afterSeq !== undefined) params.set('after_seq', String(afterSeq));
  if (beforeSeq !== null && beforeSeq !== undefined) params.set('before_seq', String(beforeSeq));
  return apiFetch(`/research-conversations/${encodeURIComponent(session_id)}?${params.toString()}`);
}

export async function renameResearchConversation(session_id, title) {
  return apiFetch(`/research-conversations/${encodeURIComponent(session_id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });
}

export async function archiveResearchConversation(session_id, archived = true) {
  return apiFetch(`/research-conversations/${encodeURIComponent(session_id)}/archive`, {
    method: 'POST',
    body: JSON.stringify({ archived }),
  });
}

export async function deleteResearchConversation(session_id) {
  return apiFetch(`/research-conversations/${encodeURIComponent(session_id)}`, {
    method: 'DELETE',
  });
}

// The audit trail for one answer, by the `request_id` the answer carried.
// Lawyer-only, owner-scoped: a lawyer reads their own turns and nobody else's.
// The server returns a whitelist projection — no prompt, no secret, and no
// provider response body. See app/services/provenance_view.py.
export async function aiProvenance(request_id) {
  return apiFetch(`/provenance/${encodeURIComponent(request_id)}/view`);
}

// Streaming version — calls onToken(chunk) for each token, resolves when done.
// opts: { templateId?: "chat" | "case_context", context?: object, history?: array }
export async function aiQueryStream(message, { templateId = "chat", context = {}, history = [] } = {}, onToken) {
  const { data: res, error, status } = await apiFetch('/ai/query/stream', {
    method: 'POST',
    returnResponse: true,
    body: JSON.stringify({ message, template_id: templateId, context, history }),
  });
  if (error) throw new Error(error.message || `HTTP ${status}`);
  return _consumeSSE(res, onToken);
}

// RAG-grounded drafting: retrieves real Pakistani law before the LLM drafts.
export async function aiDraftStream({ instruction, document = '', template = '', case_id = null, case_type = 'civil', province = '', history = [], mode = 'full', selection = '' }, onToken, onEvent) {
  // case_id (CASE-BOUND mode): the server authorises the case and DERIVES
  // case_type + province from it. case_type/province below are the GENERAL-mode
  // fallback used only when no case_id is sent.
  const { data: res, error, status } = await apiFetch('/ai/draft/stream', {
    method: 'POST',
    returnResponse: true,
    // mode: what the Draft Assistant returns (full | clause | rewrite | answer);
    // selection: the passage to rewrite. Server: DraftRequest.mode.
    body: JSON.stringify({ instruction, document, template, case_id, case_type, province, history, mode, selection }),
  });
  if (error) throw new Error(error.message || `HTTP ${status}`);
  // A draft is complete only when the server says so: its legal check runs
  // after the last token and `[DONE]` follows it. A stream that stops early
  // (connection drop, proxy timeout) is NOT a shorter draft, so it is an
  // error here -- never text the lawyer can insert (2026-10-14).
  let completed = false;
  try {
    completed = await _consumeSSE(res, onToken, onEvent);
  } catch (e) {
    if (e?.sse) throw e;                       // the server's own reason
    completed = false;                         // the connection broke mid-stream
  }
  if (!completed) {
    const err = new Error('The reply was cut off before the legal check finished. Nothing was added to the draft — please try again.');
    err.code = 'stream_incomplete';
    throw err;
  }
  return true;
}

// ─── Court-Urdu pleading generator ────────────────────────────────────────────

export async function aiPleadingUrduStream({ document = '', template = '' }, onToken) {
  const { data: res, error, status } = await apiFetch('/ai/pleading-urdu/stream', {
    method: 'POST',
    returnResponse: true,
    body: JSON.stringify({ document, template }),
  });
  if (error) throw new Error(error.message || `HTTP ${status}`);
  return _consumeSSE(res, onToken);
}

/* A finished draft as a real, hashed document.
 *
 * Until now this page's output could only leave as a .doc export: outside the
 * system, with no hash, no revision, and no authority ever checked. A lawyer
 * could file it and nothing recorded what had been filed.
 *
 * Through V2 it gets what every other document gets — an immutable artifact
 * with a sha256, a revision it can be named by, and the citation existence
 * check run over its text. What it does NOT get is a statutory completeness
 * verdict, and that is correct: the system does not know what instrument this
 * is, so `pleading_rules` reports `checked: false` rather than inventing one.
 *
 * `caseId` is the case the DRAFT is bound to (null for a caseless draft). It
 * was not sent at all, so a draft written under a matter was filed as a
 * caseless document that never appeared against that matter.
 *
 * Returns { docId, revisionId, pdfSha256, verification } or { error }.
 */
export async function publishDraftAsDocumentV2(
  { title, bodyHtml, authorName = '', caseId = null }, key,
) {
  const created = await createDocumentV2({
    templateType: 'lawyer_draft',
    title: title || 'Lawyer draft',
    caseId,
  }, key);
  if (created.error) {
    return { error: created.error, status: created.status,
             code: errorCode(created.error) };
  }

  const docId = created.data.id;
  const rev = await generateRevisionV2(docId, {
    templateType: 'lawyer_draft',
    fields: { title, body_html: bodyHtml, author_name: authorName },
  }, key);
  if (rev.error) {
    return { error: rev.error, status: rev.status, code: errorCode(rev.error) };
  }

  return {
    docId,
    revisionId: rev.data.revision_id,
    pdfSha256: rev.data.pdf_sha256,
    verification: rev.data.verification,
  };
}

/* A court-Urdu pleading as a real, hashed document.
 *
 * The legacy call below creates a document with NO idempotency key, so a second
 * click — a slow render, an impatient lawyer, a retried request — produces a
 * second document and a second PDF. This is the same intent expressed once:
 * one key covers the create and the render, exactly as the client's generate
 * does, so a retry returns the work already done instead of repeating it.
 *
 * Returns { docId, revisionId, pdfSha256 } or { error }. Callers fall back to
 * pleadingUrduPdf when the flag is off — that 404 is the flag saying "not
 * here", not a failure worth showing a lawyer mid-draft.
 */
export async function pleadingUrduDocumentV2(
  { urdu_text, title_ur = '', court_ur = '', english_label = '', case_id = null }, key,
) {
  const created = await createDocumentV2({
    templateType: 'urdu_pleading',
    title: title_ur || english_label || 'Court Urdu pleading',
    caseId: case_id || null,          // on the case it was written under (2026-12-09)
  }, key);
  if (created.error) {
    return { error: created.error, status: created.status,
             code: errorCode(created.error) };
  }

  const docId = created.data.id;
  // THE SAME KEY. The create and the render are one intent — "make me this
  // pleading" — and they are two calls only because a create that also rendered
  // would make the retry of a failed render create a second document. Keying
  // them separately would reintroduce exactly the duplicate this replaces.
  const rev = await generateRevisionV2(docId, {
    templateType: 'urdu_pleading',
    fields: { urdu_text, title_ur, court_ur, english_label },
  }, key);
  if (rev.error) {
    return { error: rev.error, status: rev.status, code: errorCode(rev.error) };
  }

  return {
    docId,
    revisionId: rev.data.revision_id,
    pdfSha256: rev.data.pdf_sha256,
    verification: rev.data.verification,
  };
}

export async function pleadingUrduPdf({ urdu_text, title_ur = '', court_ur = '', english_label = '' }, key = null) {
  return apiFetch('/ai/pleading-urdu/pdf', {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({ urdu_text, title_ur, court_ur, english_label }),
  });
}

// ─── Admin ────────────────────────────────────────────────────────────────────
export async function adminGetAnalytics() {
  return apiFetch('/admin/analytics/overview');
}

export async function adminListPendingKYC() {
  return apiFetch('/admin/kyc/pending');
}

/* Open a lawyer's uploaded KYC file for review. The route needs the bearer
   token, so it cannot be a plain link: fetched as a blob and opened as an
   object URL. Returns { error } on failure. */
export async function adminOpenKycDocument(lawyerId, kind) {
  return _openAuthenticatedInNewTab(
    `/admin/kyc/${encodeURIComponent(lawyerId)}/documents/${encodeURIComponent(kind)}`,
    'the document');
}

export async function adminProcessKYC(lawyerId, approved, rejectionReason = null) {
  return apiFetch(`/admin/kyc/${lawyerId}`, {
    method: 'PATCH',
    body: JSON.stringify({ approved, rejection_reason: rejectionReason }),
  });
}

export async function adminListUsers({ page = 1, pageSize = 20, role, search } = {}) {
  const q = new URLSearchParams({ page, page_size: pageSize });
  if (role && role !== 'all') q.set('role', role);
  if (search) q.set('search', search);
  return apiFetch(`/admin/users?${q}`);
}

// No password: the new user is emailed a link to set their own, so no admin
// ever knows another person's password. The response carries setup_link_sent.
// The body is the Add-a-user form: name, email, role, plus that role's own
// fields (phone/province; a lawyer's bar number, practice areas, office and
// fee; a client's source and note; an admin's reason and acknowledgement).
// The server checks the same rules (AdminUserCreate).
export async function adminCreateUser(body) {
  return apiFetch('/admin/users', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function adminUpdateUser(userId, data) {
  return apiFetch(`/admin/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

// Signs the user out everywhere and emails them a reset link. The admin
// never chooses or sees the new password.
export async function adminResetPassword(userId) {
  return apiFetch(`/admin/users/${userId}/reset-password`, { method: 'POST' });
}

export async function adminDeleteUser(userId) {
  return apiFetch(`/admin/users/${userId}`, { method: 'DELETE' });
}

export async function adminListCases({ page = 1, pageSize = 20, status, search, stale = false, lawyerId, clientId } = {}) {
  const q = new URLSearchParams({ page, page_size: pageSize });
  if (lawyerId) q.set('lawyer_id', lawyerId);     // one lawyer's cases (2026-12-09)
  if (clientId) q.set('client_id', clientId);     // one client's cases
  if (status && status !== 'all') q.set('status', status);
  if (search) q.set('search', search);
  // Live cases with no update for 30+ days, counted by the server (2026-12-05).
  if (stale) q.set('stale', 'true');
  return apiFetch(`/admin/cases?${q}`);
}

// The only case change an admin may make: close or dismiss, with a reason
// both parties are sent.
export async function adminEndCase(caseId, status, reason) {
  return apiFetch(`/admin/cases/${encodeURIComponent(caseId)}/end`, {
    method: 'POST',
    body: JSON.stringify({ status, reason }),
  });
}

// Payments, admin view (2026-12-05): every fee and lawyer plan asked or paid in
// the last `days` days (0 = all time). Read only.
export async function adminListPayments({ days = 365 } = {}) {
  return apiFetch(`/admin/payments?days=${encodeURIComponent(days)}`);
}

// The same receipt the client gets, for a paid payment. The server records each download.
export async function adminDownloadPaymentReceipt(id, filename = 'receipt.pdf') {
  const { data: res, error } = await apiFetch(`/admin/payments/${encodeURIComponent(id)}/receipt`, { returnResponse: true });
  if (error) return { error: error.message || 'Download failed' };
  return _saveBlob(res, filename);
}

// Dashboard calendar: appointments per day of one month ("YYYY-MM"). Counts only.
export async function adminAppointmentsPerDay(month) {
  return apiFetch(`/admin/appointments/per-day?month=${encodeURIComponent(month)}`);
}

export async function adminListLawyers() {
  return apiFetch('/admin/lawyers/monitoring');
}

// What the pipeline is doing for one running research turn.
//
// `/ai/research` is a single long POST with no channel to report progress on,
// so the stage is recorded on the turn and read here. It lives on the turn
// rather than in a connection, which is why it survives a refresh: a lawyer who
// reloads mid-answer sees the pipeline still working instead of a blank page.
export async function researchTurnStatus(session_id, client_message_id) {
  const params = new URLSearchParams({ client_message_id });
  return apiFetch(
    `/research-conversations/${encodeURIComponent(session_id)}/turn-status?${params}`,
  );
}

// Find your own conversations by what was said in them.
//
// A sidebar capped at fifty entries with no search meant a conversation from
// six months ago was reachable only by scrolling past everything since.
//
// The path is /search/messages rather than /search because /{session_id} sits
// on the same router: two segments cannot be shadowed by a one-segment
// parameter, and route ORDER is a poor place to keep a distinction that
// decides whose data is read.
export async function searchConversations(q, { limit = 25 } = {}) {
  const params = new URLSearchParams({ q, limit: String(limit) });
  return apiFetch(`/conversations/search/messages?${params.toString()}`);
}

export async function searchResearchConversations(q, { limit = 25 } = {}) {
  const params = new URLSearchParams({ q, limit: String(limit) });
  return apiFetch(`/research-conversations/search/messages?${params.toString()}`);
}

// ═══════════════════════════════════════════════════════════════════════════
// DOCUMENTS_V2
// ═══════════════════════════════════════════════════════════════════════════
//
// The legacy calls above (/documents/generate, /{id}/submit, /{id}/review,
// /{id}/download) carry no version, no hash and no idempotency key. A retry of
// a lost response there generates a second document or applies a review twice,
// and a preview fetches "the current file" rather than the revision whose hash
// and verification verdict the reader is looking at.
//
// These carry all three. Every mutating call takes an Idempotency-Key, and the
// key is minted ONCE PER INTENT rather than per transmission — a retry of the
// same intent must reuse it, or the whole mechanism is unreachable from the UI
// in exactly the way it was on the chat surfaces.

/* ── Document Analyzer (DOC_ANALYZER_PLAN.md) ───────────────────────────────
 *
 * Every call answers 404 `feature_disabled` while DOC_ANALYZER is off and 503
 * `analyzer_unavailable` when the server cannot run it safely; the screen
 * falls back to the fictional demonstration in both cases.
 *
 * The synthetic-data confirmation and the Idempotency-Key travel as HEADERS:
 * the server checks them before it parses (or receives) the uploaded file. */

export async function analyzerAttestation() {
  return apiFetch('/documents/analyses/attestation');
}

export async function createAnalysis(file, { side = 'tenant', depth = 'medium' } = {},
                                     attestationVersion, key) {
  const form = new FormData();
  form.append('file', file);
  form.append('side', side);
  form.append('depth', depth);
  return apiFetchMultipart('/documents/analyses', form, {
    'X-Synthetic-Data-Attested': 'true',
    'X-Synthetic-Attestation-Version': attestationVersion,
    'Idempotency-Key': key,
  });
}

export async function listAnalyses({ before = null, limit = 20 } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set('before', before);
  return apiFetch(`/documents/analyses?${params.toString()}`);
}

export async function getAnalysisRun(runId) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}`);
}

export async function getAnalysisText(runId) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/text`);
}

export async function confirmAnalysisOcr(runId, expectedStateVersion, text = null) {
  const body = { expected_state_version: expectedStateVersion };
  if (text !== null) body.text = text;
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/ocr-text`,
                  { method: 'POST', body: JSON.stringify(body) });
}

export async function confirmAnalysisDocument(runId, expectedStateVersion, documentType, jurisdiction) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/document`, {
    method: 'POST',
    body: JSON.stringify({ expected_state_version: expectedStateVersion,
                           document_type: documentType, jurisdiction }),
  });
}

export async function confirmAnalysisTerms(runId, expectedStateVersion, terms) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/terms`, {
    method: 'POST',
    body: JSON.stringify({ expected_state_version: expectedStateVersion, terms }),
  });
}

export async function getAnalysisReport(runId) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/report`);
}

/* The owner-only processing receipt: ids, hashes, versions and codes only. */
export async function getProcessingReceipt(runId) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/processing-receipt`);
}

export async function cancelAnalysisRun(runId) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
}

export async function deleteAnalysis(sourceId) {
  return apiFetch(`/documents/analyses/${encodeURIComponent(sourceId)}`, { method: 'DELETE' });
}

/* The lawyer's review before anything is sent to the AI (lawyer-confirm
 * mode): the original text beside the masked request, flagged spans, and the
 * exact final request. Bound to the text and masking-policy hashes the screen
 * received; the submit attests the previewed request hash. */
export async function getPiiConfirmation(runId) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/pii-confirmation`);
}

export async function previewPii(runId, { textSha256, policySha256, decisions }) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/pii-confirmation/preview`, {
    method: 'POST',
    body: JSON.stringify({ text_sha256: textSha256, policy_sha256: policySha256, decisions }),
  });
}

export async function confirmPii(runId, { textSha256, policySha256, expectedStateVersion, decisions,
                                          previewSha256, attested, peopleConfirmed = [] }, key) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/pii-confirmation`, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: JSON.stringify({ text_sha256: textSha256, policy_sha256: policySha256,
                           expected_state_version: expectedStateVersion, decisions,
                           preview_sha256: previewSha256, attested,
                           people_confirmed: peopleConfirmed }),
  });
}

/* The INTERNAL drafting-question review (synthetic documents only). Every
 * response carries the server's evaluation status; a decision must echo it
 * back (`evaluationAck`), so the screen cannot act without showing it.
 * Decisions are append-only: there is no edit or delete call. */
export async function getDraftingReview(runId) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/drafting-review`);
}

export async function recordDraftingDecision(runId, { questionId, decision, reasonCode = null,
                                                      sentenceIds = [], evaluationAck }, key) {
  return apiFetch(`/documents/analyses/runs/${encodeURIComponent(runId)}/drafting-review/decisions`, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: JSON.stringify({ question_id: questionId, decision, reason_code: reasonCode,
                           sentence_ids: sentenceIds, evaluation_ack: evaluationAck }),
  });
}

/* A key for one intent. Mint it where the user acts, not where the request is
   sent, and pass the SAME one to every retry of that action. */
export function idempotencyKey() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `k-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/* Which of the V2 failures this is, as a stable string the UI can branch on.
 *
 * The server returns { error: { code, message } } precisely so a client does
 * not have to match on prose. `error.code` survives `formatResponseError`;
 * this is the accessor so no caller has to know that. */
export function errorCode(error) {
  return error?.code || null;
}

/* Is this failure worth retrying with the SAME key?
 *
 * 503 means the backlog could not be read — the work may or may not have
 * happened, which is exactly what an idempotency key exists for. A 409 is a
 * decision (the document moved, or the key was reused for different content)
 * and repeating it changes nothing. A 422 is malformed and will stay so. */
export function isRetryable(status, error) {
  // Named rather than left to fall out of the status check below. Both are 409
  // today, so both are already excluded — but a future change to how conflicts
  // are treated must not quietly make either of these retryable. An
  // idempotency mismatch is a client bug that retrying hides; a review limit is
  // permanent for that document, and retrying it loops forever.
  // `generation_failed` is a FINISHED failure bound to its key: the same key
  // replays it forever. Callers retry it only with a fresh key.
  if (['idempotency_mismatch', 'review_limit_reached', 'generation_failed'].includes(errorCode(error))) {
    return false;
  }
  return !status || status === 0 || status === 503 || status === 504;
}

function v2Headers(key) {
  return key ? { 'Idempotency-Key': key } : {};
}

export async function createDocumentV2(
  { templateType, title, caseId = null }, key,
) {
  // No trailing slash: Next.js 308-redirects one away before proxying.
  return apiFetch('/documents/v2', {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({ template_type: templateType, title, case_id: caseId }),
  });
}

export async function generateRevisionV2(docId, { fields = {}, templateType = null }, key) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/generate`, {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({ fields, template_type: templateType }),
  });
}

// Client prompt -> reviewed plan -> immutable V2 document.  The planner is an
// intake layer only; generation still ends in the same revision engine used by
// every other V2 document flow.
export async function createDraftPlanV2(
  { prompt, templateType = null, title = null, caseId = null }, key,
) {
  return apiFetch('/documents/v2/plans', {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({
      prompt, template_type: templateType, title, case_id: caseId,
    }),
  });
}

export async function getDraftPlanV2(planId) {
  return apiFetch(`/documents/v2/plans/${encodeURIComponent(planId)}`);
}

export async function answerDraftPlanV2(planId, { expectedVersion, answers }) {
  return apiFetch(`/documents/v2/plans/${encodeURIComponent(planId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ expected_version: expectedVersion, answers }),
  });
}

export async function confirmDraftPlanV2(
  planId, { expectedVersion, skipMissing = false },
) {
  return apiFetch(`/documents/v2/plans/${encodeURIComponent(planId)}/confirm`, {
    method: 'POST',
    body: JSON.stringify({
      expected_version: expectedVersion, skip_missing: skipMissing,
    }),
  });
}

export async function generateDraftPlanV2(planId, { expectedVersion }, key) {
  return apiFetch(`/documents/v2/plans/${encodeURIComponent(planId)}/generate`, {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({ expected_version: expectedVersion }),
  });
}

export async function getDocumentWorkspaceV2(docId) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/workspace`);
}

/* The template's wording for these unsaved details, as HTML -- the live text
 * view while details are typed. Saves nothing: no revision, no PDF. */
export async function previewDocumentTextV2(docId, fields) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/workspace/text-preview`, {
    method: 'POST',
    body: JSON.stringify({ fields }),
  });
}

export async function assistDocumentWorkspaceV2(docId, {
  bodyHtml = null, fields = null, instruction,
  expectedRevisionId, expectedVersion, expectedContentEpoch,
}) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/workspace/assist`, {
    method: 'POST',
    body: JSON.stringify({
      body_html: bodyHtml, fields, instruction,
      expected_revision_id: expectedRevisionId,
      expected_version: expectedVersion,
      expected_content_epoch: expectedContentEpoch,
    }),
  });
}

export async function saveDocumentWorkspaceV2(docId, {
  bodyHtml = null, fields = null, title = null,
  expectedRevisionId, expectedVersion, expectedContentEpoch,
}, key) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/workspace/revisions`, {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({
      body_html: bodyHtml, fields, title,
      expected_revision_id: expectedRevisionId,
      expected_version: expectedVersion,
      expected_content_epoch: expectedContentEpoch,
    }),
  });
}

/* Bring an older version back as the NEXT version (2026-10-19). Guarded like
 * a save: the screen's current revision, version and epoch. */
export async function restoreRevisionV2(docId, revisionId, {
  expectedRevisionId, expectedVersion, expectedContentEpoch,
}, key) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/revisions/${encodeURIComponent(revisionId)}/restore`, {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({
      expected_revision_id: expectedRevisionId,
      expected_version: expectedVersion,
      expected_content_epoch: expectedContentEpoch,
    }),
  });
}

export async function getDocumentV2(docId) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}`);
}

/* Every document this system can actually render.
 *
 * NOT a V2 call and not behind the flag: it describes the PDF builders, which
 * both generation paths use. It exists because two screens each hardcoded their
 * own template list, disagreeing with each other and with the backend — a tile
 * for a document nothing can build produces either nothing or a well-formatted
 * PDF of a different instrument, and the user files it.
 *
 * Every entry names its builder's real fields, so a form built from this cannot
 * ask for a key the renderer ignores. */
/* What the Code requires of an instrument, as a checklist to confirm. For
 * prose drafts: every item comes back `to_confirm`, never "satisfied". */
export async function pleadingRequirements(templateType) {
  return apiFetch(`/documents/requirements/${encodeURIComponent(templateType)}`);
}

/* A template's own wording (its builder's text), every detail as
 * `[[FIELD_NAME]]`. `text_html` is null for a PDF-only template. */
export async function templateText(templateType) {
  return apiFetch(`/documents/templates/${encodeURIComponent(templateType)}/text`);
}

export async function listTemplates(
  { includeSystem = false, includeLawyerAuthored = false } = {},
) {
  const params = new URLSearchParams();
  if (includeSystem) params.set('include_system', 'true');
  if (includeLawyerAuthored) params.set('include_lawyer_authored', 'true');
  const qs = params.toString();
  return apiFetch(`/documents/templates${qs ? `?${qs}` : ''}`);
}

export async function listRevisionsV2(docId, { limit = 50 } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/revisions?${params}`);
}

/* The PDF of ONE named revision, as an object URL.
 *
 * `expectedPdfSha256` is the hash the caller READ, and the server compares it
 * to the hash it holds — so a regeneration between loading the document and
 * fetching its bytes comes back as a 409 the UI can act on, instead of
 * different bytes rendered under the old verdict. Pass the hash from the same
 * response the preview was opened from; passing null asks for whatever is
 * there, which is the legacy behaviour and should be rare.
 *
 * Returns { url, revisionId, etag } — the caller MUST revokeObjectURL(url)
 * when it is done, including when the component unmounted while this was in
 * flight. See the callers: a URL created after unmount is a leak that no
 * cleanup function has a reference to. */
export async function previewRevisionV2(docId, revisionId, { expectedPdfSha256 = null } = {}) {
  const params = new URLSearchParams();
  if (expectedPdfSha256) params.set('expected_pdf_sha256', expectedPdfSha256);
  const qs = params.toString();
  const { data, error, status } = await apiFetch(
    `/documents/v2/${encodeURIComponent(docId)}/revisions/`
    + `${encodeURIComponent(revisionId)}/preview${qs ? `?${qs}` : ''}`,
    { returnResponse: true },
  );
  if (error || !data) return { data: null, error, status };

  const blob = await data.blob();
  return {
    data: {
      url: URL.createObjectURL(blob),
      revisionId: data.headers.get('X-Revision-Id') || revisionId,
      version: data.headers.get('X-Revision-Version') || null,
      // The strong ETag is the hash of exactly these bytes, so a caller can
      // check what it received rather than trusting what it asked for.
      etag: (data.headers.get('ETag') || '').replace(/"/g, ''),
    },
    error: null,
    status,
  };
}

export async function submitDocumentV2(
  docId, { expectedVersion, expectedPdfSha256, lawyerId, urgency = 'normal', note = null }, key,
) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/submit`, {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({
      expected_version: expectedVersion,
      expected_pdf_sha256: expectedPdfSha256,
      lawyer_id: lawyerId, urgency, note,
    }),
  });
}

export async function reviewDocumentV2(
  docId, { action, expectedVersion, expectedPdfSha256, note = null }, key,
) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/review`, {
    method: 'PATCH',
    headers: v2Headers(key),
    body: JSON.stringify({
      action,
      expected_version: expectedVersion,
      expected_pdf_sha256: expectedPdfSha256,
      note,
    }),
  });
}

/** The submitted revision's wording, for the reviewing lawyer to edit. */
export async function getReviewTextV2(docId) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/review/text`);
}

/** Save the reviewing lawyer's wording as a new revision and RETURN the
 *  document to the client with it. Never an approval: the client sends it
 *  back if they accept the edits. */
export async function returnWithEditsV2(
  docId, { bodyHtml, note = null, expectedVersion, expectedPdfSha256 }, key,
) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/review/return-with-edits`, {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({
      body_html: bodyHtml,
      note,
      expected_version: expectedVersion,
      expected_pdf_sha256: expectedPdfSha256,
    }),
  });
}

export async function withdrawDocumentV2(docId, key) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/withdraw`, {
    method: 'POST',
    headers: v2Headers(key),
  });
}

/* The lawyer's inbox for ONE tab.
 *
 * `status` is one of QUEUE_FILTERS below and is sent on every call. It used not
 * to be: the caller took the default, got only pending documents, and then
 * filtered client-side over that one page — so the Approved, Returned and
 * Rejected tabs were permanently empty and their counts read 0 while the work
 * existed. An unknown status is a 422 from the server, never an empty page.
 *
 * The response carries `counts` on the FIRST page only (no cursor). They are a
 * grouped scan over the lawyer's whole history, which is the unbounded work
 * pagination exists to avoid, so a continuation returns `counts: null` — which
 * means "unchanged", not zero, and must never be rendered as a number.
 *
 * `status` also comes back on the response, so a client that changed tabs
 * mid-flight can tell a late reply belongs to a tab it is no longer showing.
 */
export const QUEUE_FILTERS = ['all', 'submitted', 'approved', 'returned', 'rejected'];

export async function reviewQueueV2({ status = 'submitted', cursor = null, limit = 25 } = {}) {
  const params = new URLSearchParams({ status, limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  return apiFetch(`/documents/v2/review/queue?${params.toString()}`);
}

/* Everything this caller owns, newest first, cursor-paginated.
 *
 * ONE ENDPOINT FOR BOTH ROLES. Ownership is `client_id`, whoever that is: a
 * lawyer drafting for themselves owns their output exactly as a client owns
 * theirs. It exists because nothing listed a document by its owner — a saved
 * draft or a standalone pleading was reachable only by id, in the session that
 * created it, so navigating away lost it for good.
 *
 * Each row carries `revision_id` and `pdf_sha256`, which is exactly what
 * downloadDocumentFile needs to fetch the right bytes. `downloadable` is false
 * for a document whose render never produced any.
 */
export async function myDocumentsV2({ cursor = null, limit = 25, folder = null, caseId = null, needsAction = false } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  // A lawyer's Vault folder: an id, or "none" for documents in no folder.
  if (folder) params.set('folder', folder);
  // One case's documents, still only the caller's own (the case Tracking page).
  if (caseId) params.set('case', caseId);
  if (needsAction) params.set('needs_action', 'true');
  return apiFetch(`/documents/v2/mine?${params.toString()}`);
}

/* A download that is safe whichever backend produced the document.
 *
 * THE LEGACY ROUTE 404s ON EVERY V2 DOCUMENT. `/documents/{id}/download` serves
 * `file_path`, and a V2 document does not have one: its bytes live in the
 * artifact store under a revision id, and `repoint_document` never writes a
 * file path back. So the Download button on both screens failed for every
 * document generated through V2 — the exact documents this whole pipeline
 * exists to produce.
 *
 * Same shape and the same fallback rule as fetchRevisionPreview: name the
 * revision when the caller knows it, fall through to legacy when the flag is
 * off. `expectedPdfSha256` makes a regeneration between reading the document
 * and saving its bytes a 409 rather than a silent swap — a downloaded file
 * outlives the page, so getting different bytes than the verdict on screen
 * described is worse here than in a preview, not better.
 *
 * Returns { error } on failure, matching downloadDocument, so callers that
 * already handle that keep working.
 */
export async function downloadDocumentFile(
  docId, filename = 'document.pdf',
  { revisionId = null, expectedPdfSha256 = null } = {},
) {
  if (revisionId) {
    const params = new URLSearchParams();
    if (expectedPdfSha256) params.set('expected_pdf_sha256', expectedPdfSha256);
    const qs = params.toString();
    const { data: res, error, status } = await apiFetch(
      `/documents/v2/${encodeURIComponent(docId)}/revisions/`
      + `${encodeURIComponent(revisionId)}/preview${qs ? `?${qs}` : ''}`,
      { returnResponse: true },
    );
    if (res) return _saveBlob(res, filename);
    // The flag is off. Anything else is a real failure and is reported as one
    // rather than quietly retried against a route that cannot serve this
    // document either.
    if (!(status === 404 && errorCode(error) === 'feature_disabled')) {
      return { error: error?.message || 'Download failed' };
    }
  }
  return downloadDocument(docId, filename);
}

/* A preview that is safe whichever backend is live.
 *
 * V2 when the caller knows which revision it wants, legacy otherwise, and the
 * V2 attempt falls back when the feature flag is off — that 404 is the flag
 * saying "not here", not an error worth surfacing. Written as one function
 * because the alternative is every screen learning which backend it is talking
 * to, and screens get that wrong.
 *
 * Always returns { data: {url, revisionId, etag} | null, error, code }. The
 * caller MUST revoke `url`, including when it arrives after unmount.
 */
export async function fetchRevisionPreview(
  docId, { revisionId = null, expectedPdfSha256 = null } = {},
) {
  if (revisionId) {
    const { data, error, status } = await previewRevisionV2(
      docId, revisionId, { expectedPdfSha256 });
    if (data) return { data, error: null, code: null };
    // The flag is off: fall through to the legacy path rather than showing the
    // user an error about a feature they were never offered.
    if (!(status === 404 && errorCode(error) === 'feature_disabled')) {
      return { data: null, error, code: errorCode(error) };
    }
  }
  const legacy = await fetchDocumentPreviewUrl(docId);
  if (legacy?.data) {
    return { data: { url: legacy.data, revisionId: null, etag: null },
             error: null, code: null };
  }
  return { data: null, error: { message: legacy?.error || 'Preview failed' },
           code: null };
}

/* ── Document review requests (DOCUMENT_REVIEW_REQUEST_PLAN.md §5) ─────────
 *
 * A client shares ONE exact version of a Vault document with the lawyer of an
 * accepted engagement. Every route answers 404 `feature_disabled` while
 * DOCUMENT_REVIEW_REQUESTS is off, which is how the Vault knows to hide the
 * feature. Mutations take an Idempotency-Key (reuse it on a retry) and, for an
 * existing request, the `expected_state_version` the caller read. */
export async function reviewRequestEligibleEngagements(documentId) {
  const params = new URLSearchParams({ document_id: documentId });
  return apiFetch(`/review-requests/eligible-engagements?${params}`);
}

export async function listReviewRequests({ status = null, cursor = null, limit = 20 } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (status) params.set('status', status);
  if (cursor) params.set('cursor', cursor);
  return apiFetch(`/review-requests?${params}`);
}

export async function getReviewRequest(requestId) {
  return apiFetch(`/review-requests/${encodeURIComponent(requestId)}`);
}

export async function createReviewRequest(
  { documentId, revisionId, expectedPdfSha256, engagementId, note = null, focus = [] }, key,
) {
  return apiFetch('/review-requests', {
    method: 'POST',
    headers: v2Headers(key),
    body: JSON.stringify({
      document_id: documentId, revision_id: revisionId, expected_pdf_sha256: expectedPdfSha256,
      engagement_id: engagementId, note, focus,
    }),
  });
}

/* Only the fields passed are sent: `note: null` clears the note, an absent
 * `note` leaves it. */
export async function editReviewRequest(requestId, { expectedStateVersion, ...changes }, key) {
  const body = { expected_state_version: expectedStateVersion };
  if ('note' in changes) body.note = changes.note;
  if ('focus' in changes) body.focus = changes.focus;
  return apiFetch(`/review-requests/${encodeURIComponent(requestId)}`, {
    method: 'PATCH', headers: v2Headers(key), body: JSON.stringify(body),
  });
}

export async function deleteReviewRequest(requestId, { expectedStateVersion }, key) {
  return apiFetch(`/review-requests/${encodeURIComponent(requestId)}`, {
    method: 'DELETE',
    headers: { ...v2Headers(key), 'Expected-State-Version': String(expectedStateVersion) },
  });
}

export async function submitReviewRequest(requestId, { expectedStateVersion, expectedPdfSha256 = null }, key) {
  return apiFetch(`/review-requests/${encodeURIComponent(requestId)}/submit`, {
    method: 'POST', headers: v2Headers(key),
    body: JSON.stringify({ expected_state_version: expectedStateVersion,
                           expected_pdf_sha256: expectedPdfSha256 }),
  });
}

export async function cancelReviewRequest(requestId, { expectedStateVersion }, key) {
  return apiFetch(`/review-requests/${encodeURIComponent(requestId)}/cancel`, {
    method: 'POST', headers: v2Headers(key),
    body: JSON.stringify({ expected_state_version: expectedStateVersion }),
  });
}

/* ── Document review requests: the lawyer's side (plan §5, Phase 2 queue) ──
 * The request's frozen lawyer only; anyone else gets the same 404 as a
 * missing id. Every GET here is read-only: opening a request is an explicit
 * `markReviewRequestViewed`. Nothing here starts an analysis. */
export async function listReviewInbox({ status = null, cursor = null, limit = 20 } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (status) params.set('status', status);
  if (cursor) params.set('cursor', cursor);
  return apiFetch(`/review-requests/inbox?${params}`);
}

export async function markReviewRequestViewed(requestId) {
  return apiFetch(`/review-requests/${encodeURIComponent(requestId)}/view`, { method: 'POST' });
}

export async function acceptReviewRequest(requestId, { expectedStateVersion }, key) {
  return apiFetch(`/review-requests/${encodeURIComponent(requestId)}/accept`, {
    method: 'POST', headers: v2Headers(key),
    body: JSON.stringify({ expected_state_version: expectedStateVersion }),
  });
}

export async function declineReviewRequest(requestId, { expectedStateVersion, reason = null }, key) {
  return apiFetch(`/review-requests/${encodeURIComponent(requestId)}/decline`, {
    method: 'POST', headers: v2Headers(key),
    body: JSON.stringify({ expected_state_version: expectedStateVersion, reason }),
  });
}

/* The FROZEN PDF the client sent. The server re-hashes the bytes before
 * sending; a mismatch is a 409 and no file. Returns { data: true } or
 * { error, code, status }. */
export async function downloadReviewRequestDocument(requestId, filename = 'document.pdf') {
  const { data: res, error, status } = await apiFetch(
    `/review-requests/${encodeURIComponent(requestId)}/document`, { returnResponse: true });
  if (res) return _saveBlob(res, filename);
  return { error: error?.message || 'Download failed', code: errorCode(error), status };
}

/* ── Vault: recoverable deletion (services/vault_deletion.py) ──────────────
 * Delete MOVES a document to "Recently deleted"; it can be restored until
 * `purge_after`. Ask for the preview first: it carries the warnings the client
 * must see (open review requests, a lawyer's read-only access). */
export async function getDocumentDeletionPreview(docId) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/deletion-preview`);
}

export async function deleteDocumentV2(docId) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}`, { method: 'DELETE' });
}

export async function listDeletedDocumentsV2() {
  return apiFetch('/documents/v2/trash');
}

export async function restoreDocumentV2(docId) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/restore`, { method: 'POST' });
}

/* ── A lawyer's Vault folders (lawyer only; services/document_folders.py) ── */
export async function listDocumentFoldersV2() {
  return apiFetch('/documents/v2/folders');
}

export async function createDocumentFolderV2(name) {
  return apiFetch('/documents/v2/folders', { method: 'POST', body: JSON.stringify({ name }) });
}

export async function renameDocumentFolderV2(folderId, name) {
  return apiFetch(`/documents/v2/folders/${encodeURIComponent(folderId)}`, {
    method: 'PATCH', body: JSON.stringify({ name }),
  });
}

export async function deleteDocumentFolderV2(folderId) {
  return apiFetch(`/documents/v2/folders/${encodeURIComponent(folderId)}`, { method: 'DELETE' });
}

/* File one of the caller's own documents into a folder, or (null) out of every folder. */
export async function moveDocumentToFolderV2(docId, folderId) {
  return apiFetch(`/documents/v2/${encodeURIComponent(docId)}/folder`, {
    method: 'PUT', body: JSON.stringify({ folder_id: folderId || null }),
  });
}
