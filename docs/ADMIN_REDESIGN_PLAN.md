# Admin panel redesign — implementation plan (2026-12-05)

Source of truth for the look: the approved previews v2 → v11
(Users / Dashboard / KYC v2, Case tracking v3, Appointments v5→v10, Reports v6→v11,
filters v9, layout v10). Style reference: `tra/` (Jones Street Travel, Decimal, TurkRealtors).

Rules that hold on every page
- Heading on the left. Search + 2–4 dropdowns + Clear in ONE row (the filter bar).
  Nothing is filtered twice (status lives in pills/tabs, not in a dropdown).
- At most 4 numbers on top, and they never repeat the status pills.
- Add / Download / Export sit on the row right above the table.
- Buttons always filled (mint = main, teal = open, red = reject/block); no stripes,
  no rotating icons. Light and dark, the admin's choice remembered.
- Privacy unchanged: the admin sees who / when / status, never case or meeting content.

## Phase 1 — frontend only, on the APIs the admin already has
1. Shell: light/dark toggle (saved), sidebar grouped Overview / People / Activity /
   Settings, gold counts on KYC and Reports, palette aligned with the app.
2. Shared pieces: page header, 4-number row, filter bar, status pills (with a right
   slot for Export), table + Columns menu + selection + pagination, drawer, modal.
3. Users: Lawyers / Clients / Admins tabs, 4 cards, filter bar, Add + Download row,
   table (inline Active/Blocked, Edit, Reset password, Delete — all existing calls).
4. KYC: cards, filter bar, Waiting / Approved / Rejected pills, table, review drawer
   with documents, Approve, Reject with a reason (existing calls).
5. Lawyer monitoring: filter bar + KYC-state pills (kyc_state already shipped).
6. Case tracking: cards, filter bar, status pills, Table / Board toggle, details
   drawer with "End case" + reason (existing calls).
7. Dashboard: numbered sections, donuts from `/admin/analytics/overview`.
8. Reports (today's disputes API): new look; only today's 2 report types and
   3 decisions until Phase 2b.

## Phase 2 — backend + the rest of the frontend
a. `GET /admin/appointments` (who, when, how, status only; filters; counts) →
   Appointments page (4 numbers, status pills, Export, View with the timeline).
b. Reports, "middle" level: lawyer can report; 7 types; report about an
   appointment or an account; decisions = record action + account action
   (warning / block) + messages; warnings stored and shown to the user; block
   from a report cancels the user's open appointments; history counts; Decided list.
c. CSV export for Users, KYC, Cases, Appointments, Reports.
d. Dashboard period filter (Daily … All time + range) on analytics.
e. KYC "sent" date; profile completion %; case "days in this stage".

## Phase 3 — client and lawyer screens
"Report" on the lawyer's appointment view and "Report account" on profiles.

Each phase: tests for every behaviour change, mutation-checked; demo rebuilt and
every page checked in light and dark. Nothing is committed unless asked.
