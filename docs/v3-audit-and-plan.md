# Silver Touch HRMS v3: audit, gap table and phased plan

Prepared 30 Nov 2026 for approval. **No code has been changed for v3 yet.**

Effort key: **S** = up to 1 day of build, **M** = 2–3 days, **L** = 4+ days (including tests and demo data).

---

## 0. Decisions I need from you before Phase 1

| # | Question | My recommendation |
| --- | --- | --- |
| D1 | **Data backend.** The brief says the prototype runs on Google Sheets. It doesn't: since the first build it runs on **PostgreSQL (Neon, Singapore) through Prisma**, and the Google Sheet is a one-way **nightly backup** (10 tabs). | Keep Postgres as the system of record and keep the Sheet as the backup HR can open. Moving the data onto Sheets would lose transactions (leave balance deductions, approvals), row-level security, the audit log's integrity and speed, and Sheets cannot handle location pings every 10 minutes. `docs/data-model.md` will document both the tables and the Sheet tabs. |
| D2 | **Web check-in.** It is a plain button: **no IP or Wi-Fi check** (`src/server/services/punch.ts`, case `WEB`). Your rule says remove it and migrate its records to GPS. But web punches have **no coordinates**, so relabelling them "GPS" would make the history claim a location that was never captured. | Remove web check-in for new punches. Keep the ~35 historic web days (almost all invented sample data) as they are, shown as "Web (retired)". This matches your other rule: "keep historic records readable whatever method they used". Reply "relabel" if you still want them changed to GPS. |
| D3 | **Face library.** We use `@vladmandic/face-api` 1.7.15, a maintained fork of face-api.js, last published Feb 2025, in maintenance mode. | Switch to **`@vladmandic/human` 3.3** (same author's successor, last release Aug 2025). One on-device engine gives detection, a 468-point face mesh (blink, head turn), expression (smile), face embeddings, and anti-spoof/liveness models. Trade-off: new embeddings are not compatible, so **everyone re-enrols once** (only demo users today). Alternative: Google's **MediaPipe Face Landmarker** (actively maintained) for liveness, plus the current recognition net for matching. That avoids re-enrolment but ships two engines, so it is heavier on low-end phones. |
| D4 | **Previews vs production.** Today the Vercel production branch is this work branch, so every push goes live. Preview deployments also share the **production database** (the Neon integration is connected to all environments), so a preview's migration would change production data. | (a) Create a `main` branch at today's live commit and make it Vercel's production branch, so my pushes become previews only. (b) In Vercel → Storage → Neon, turn on **"Create a database branch for each preview deployment"** so previews get their own copy of the data. Both need your OK; (b) is one toggle for you. |
| D5 | **Scope vs December.** Phase 1 alone is roughly 3 weeks of focused build. Phases 2 and 3 as written are several more weeks. | Build Phase 1 fully. Then do Phase 2 in your order and stop after each module for you to see it. Phase 3 (payroll) only after you approve Phase 2's results. Treat December go-live as **Phase 1 + Home/Leave/Expenses**. |

Also still open from last round: **Google sign-in** needs the OAuth Client ID and Secret from your Google Cloud account.

---

## 1. Audit: what exists today

### Stack

| Layer | What we use |
| --- | --- |
| App | Next.js 15 (App Router, React 19, TypeScript strict), Tailwind CSS 4, lucide icons, hand-written SVG charts |
| Data | PostgreSQL 16 on Neon (Singapore) via Prisma 6 with the `pg` driver adapter (no native engine) |
| Auth | Auth.js v5: Google (code ready, credentials not yet set), email one-time code, demo password login (`AUTH_DEMO`) |
| Face | `@vladmandic/face-api` in the browser: TinyFaceDetector, 68-point landmarks, 128-number embeddings |
| Hosting | Vercel, functions in `sin1` (Singapore), daily crons, PWA with service worker |
| Backup | Nightly Google Sheets sync via an Apps Script receiver in the sheet |
| Tests | Vitest (104 unit and database tests), Playwright (24 end-to-end journeys), GitHub Actions CI |

### Folder structure

```
src/app/(app)/        one folder per screen: home, punch, approvals, my/*, team/*, hr/*, finance/*, leadership/*, admin/*
src/app/api/          punch, face (enrol, verify), kiosk code, receipts, exports, cron/* (finalise-day, leave-rollover, retention, sheets-backup)
src/app/kiosk/        office kiosk code screen;  src/app/login, src/app/privacy
src/components/       UI kit, charts, face scanner, sidebar, calendar, geofence editor
src/lib/              pure rules with unit tests: dates (IST), geo, kiosk TOTP, leave, attendance, payroll, face, permissions
src/server/           auth, rbac, db, settings, actions/* (form handlers), services/* (one per module)
prisma/               schema.prisma, migrations, seed.ts (14 invented people)
tests/unit, tests/e2e, docs/, scripts/ (backup, restore drill, vercel build)
```

### Data model (Postgres tables; the Sheet backup tab in brackets)

| Table | Key columns |
| --- | --- |
| Employee [Employees] | code, name, email, phone, dept, title, managerId, joinedOn, status, workMode (OFFICE/HYBRID/REMOTE), officeId, ctcPaise, geoRule, geoStrict |
| Role, EmployeeRole [Roles] | 7 roles, 20 permission keys; many roles per person |
| Office | code, name, lat, lng, radiusM (200), faceEnabled, geoEnabled |
| GeoZone | per-employee custom area: name, lat, lng, radiusM |
| Shift | one default shift: start, end, lateAfter, shortDayHours |
| Punch | employeeId, at, businessDate, direction, method (WEB/GEO/FACE/KIOSK/HR/REGULARISED/DEVICE), lat, lng, accuracyM, distanceM, officeId, zoneName, faceScore, flag, deviceInfo |
| AttendanceDay [Attendance] | firstIn, lastOut, hours, status (PRESENT/LATE/SHORT/ABSENT/LEAVE/HOLIDAY/WEEKEND), methods, remote, flagged |
| LeaveType, LeaveBalance [LeaveBalances], LeaveRequest [Leave] | annualDays, carryForward; yearly opening/accrued/used; single-level approval |
| Holiday [Holidays] | date, name, officeId (null = all) |
| Regularisation [Regularisation] | date, in/out time, reason, status, approver |
| ExpenseClaim [Expenses] | category, amountPaise, receipt (stored in DB), status PENDING→APPROVED→REIMBURSED |
| Announcement [Announcements] | title, body, pinned |
| FaceTemplate | encrypted 128-number embeddings (AES-256-GCM), consent version |
| ConsentRecord | FACE / LOCATION consents with timestamps |
| KioskDevice | office, encrypted TOTP secret, token hash, revokedAt |
| AuditLog [AuditLog] | at, actor, role, action, entity, before/after detail |
| Setting, VerificationCode, RateEvent, StoredFile | config, sign-in codes, rate limits, receipt files |

### Roles and permissions

Super Admin (everything), Director (dashboards, reports, payroll view, audit), HR Admin (people, roles, attendance, leave policy, holidays, approvals for all, Sheets sync), HR Executive (people, attendance, holidays, announcements), Finance (reimburse, payroll, reports), Manager (team view and approvals), Employee (self-service). Every server action and API checks permission. Every HR write writes an audit row in the same transaction.

### Attendance methods as implemented today

| Method | How it works | Verified by |
| --- | --- | --- |
| Face ID (FACE) | On-device face match + head-turn liveness + GPS in one flow | Face embedding distance ≤ 0.5 (configurable) + geofence |
| Location (GEO) | GPS reading, refined for up to 12 s, server computes distance | Geofence; accuracy worse than 150 m is rejected |
| Office code (KIOSK) | 6-digit TOTP on a registered reception screen, every **30 s** | Code + device secret |
| Web (WEB) | Button only | **Nothing**: no IP, Wi-Fi or location check |
| HR correction / approved correction | HR edits or manager approves a request | Audit log |

Geofencing today: per-employee rule (any office / own office / offices + own zones / zones only / anywhere) with block-or-flag. Live tracking: **none**. Penalties: **none** (late and short days are labelled only).

---

## 2. Gap table: Keka features from the demo

| Area | Keka feature | Have it? | Status | Effort |
| --- | --- | --- | --- | --- |
| **Punch** | One Smart Punch: selfie + GPS in one flow | Partly | Face+GPS exists as one of four choices | M |
| | Block or flag outside geofence, per employee | Yes | Done (strict / flag) | – |
| | Outside-geofence punch sent to manager for approval | No | Flagged only, no approval item | S |
| | Office code fallback, 60 s rotation, QR | Partly | 30 s code, no QR, no accuracy-based fallback | S |
| | Field mode (anywhere, tracking while on duty) | Partly | "Anywhere" rule exists, no tracking | S |
| | Remove web check-in | – | See D2 | S |
| **Geofence** | Multiple work sites (HO + plants), radius default 100 m | Partly | Offices + per-person zones, default 200 m | M |
| | Employees assigned to one or more sites | Partly | One office + personal zones | M |
| | Site manager with interactive map (Leaflet/OSM) | No | Static OSM embed only | M |
| | Spoofing signals (accuracy 0, impossible jumps, identical coordinates) | No | | S |
| **Live tracking** | Live map of field staff, last ping, battery | No | | L |
| | Route playback, distance, stops > 15 min, gaps shown | No | | M |
| | Consent screen, privacy text, 90-day retention | Partly | Location consent exists for punches only | S |
| | Native background tracking plan | No | `docs/native-tracking.md` only | S |
| **Face** | Maintained on-device engine | Partly | face-api (maintenance mode), see D3 | M |
| | Guided 3–5 angle enrolment, HR reset | Partly | 3 auto samples; no HR reset | S |
| | Random liveness challenge (blink/turn/smile) in ~5 s | Partly | Head turn only | M |
| | Quality gates (one face, size, light, blur) | Partly | No blur check | S |
| | Fail → retry → punch with manager approval | No | | S |
| | Match score logged, threshold in settings | Yes | Done | – |
| | Model cached, punch < 3 s mid-range phone | Partly | Cached; not measured on device | S |
| **Rules** | Shift policies per group, grace period | Partly | One shift, "late after" time | M |
| | Late / early leaving / missing punch / shortage / absent | Partly | Late, short day, absent | M |
| | Penalties (e.g. 3 lates → 0.5 day from chosen leave, else LOP) | No | | M |
| | Regularisation with approval | Yes | Done | – |
| | Monthly attendance summary for payroll | Partly | LOP only in payroll preview | S |
| **Home** | Announcements, holidays, leave balance | Yes | Done | – |
| | Polls | No | | S |
| | Birthdays and work anniversaries | Partly | Join date exists, date of birth missing | S |
| | Recognition / kudos feed | No | | S |
| **Leave** | Multiple types | Yes | Done | – |
| | Monthly accrual, pro-rata for joiners | No | Yearly lump sum | M |
| | Multi-level approval chains | No | Single level | M |
| | Year-end per type: carry with cap / encash / reset | Partly | Carry with cap only | S |
| | Attachment rule (e.g. prescription for sick > N days) | No | | S |
| | Holiday calendar per location | Yes | Done (per office) | – |
| **Core HR** | Lifecycle joining → exit, org tree | Partly | Records, org chart, deactivate | – |
| | Onboarding checklist per joiner | No | | M |
| | Exit workflow: resignation, notice, clearance, F&F flag, exit survey | No | | L |
| **Expenses** | Policy categories (per-km 2W/4W, petrol, phone, food) | Partly | Fixed list, no per-km | M |
| | Limits per category and grade | No | | S |
| | Approval chain Manager → Finance, reports, "approved for payroll" | Partly | Manager → Finance reimburse; no payroll flag | S |
| **Documents** | Letter templates with merge fields → PDF | No | | L |
| | KYC document storage | No | | M |
| | Policy distribution with acknowledgement tracking | No | | M |
| **Assets** | Register, assignment, acknowledgement, condition, return, exit clearance | No | | M |
| **Workforce** | Contingent workers (contractor, freelancer, intern) | No | | S |
| **Entities** | Multiple legal entities (pay groups), name/logo on documents | No | | M |
| **Payroll** | Six-step monthly run wizard | Partly | Preview only (gross, LOP) | L |
| | PT (Gujarat), ESI, PF, TDS, LWF | No | Marked "prototype, verify with CA" | L |
| | Pay register, bank CSV, payslip PDFs, bulk release/email | Partly | Printable single payslip | M |
| | Form 16 upload and distribution | No | | S |

---

## 3. Phased plan

Each feature is committed separately after lint, typecheck, unit tests and build. Each phase ends with Playwright journeys and a preview deploy for you to check. **Nothing goes to production without your OK.**

### Phase 0: safety (before any feature, needs D4)
- `main` = today's live commit, Vercel production branch → `main`; work continues on the current branch as previews.
- Neon preview branching (your toggle).
- Files: none in app code; Vercel project settings.

### Phase 1: attendance overhaul (~3 weeks of build)

| Step | What | Main files |
| --- | --- | --- |
| 1a | Smart Punch default (face + GPS), office code / QR fallback (60 s, configurable) offered automatically when accuracy > 50 m, Field mode; web check-in retired (D2) | `src/app/(app)/punch/*`, `src/server/services/punch.ts`, `src/lib/kiosk.ts`, `src/app/kiosk/*`, `prisma/schema.prisma` (PunchMethod), settings |
| 1b | Work sites (HO + plants, default 100 m) with many-to-many assignment; Leaflet/OSM site manager; per-punch site, distance, inside/outside; spoofing signals; outside punches → manager approval item | new `src/app/(app)/admin/sites/*`, `src/components/map/*` (Leaflet, loaded only on map pages), `src/lib/geo.ts`, new `src/lib/spoof.ts`, `src/server/services/geofence.ts`, `approvals.ts` |
| 1c | Live tracking: consent screen; pings every N min only between punch-in and punch-out; Wake Lock + "On duty: location sharing" banner; live map (last ping, battery where the browser allows); route playback with distance, stops > 15 min and "tracking paused" gaps; 90-day retention; `docs/native-tracking.md` | new `LocationPing` table, `src/app/(app)/team/live/*`, `src/app/api/track/*`, `src/lib/route.ts` (distance, stops, gaps, unit-tested), `src/components/tracking-banner.tsx`, privacy page, retention cron |
| 1d | Face engine swap (D3); guided 3–5 angle enrolment; random liveness challenge (blink / turn / smile, ~5 s); blur gate; fail → retry → "punch with manager approval"; HR enrolment reset; per-step timing logged | `src/components/face/*`, `src/lib/face.ts`, `src/server/services/face.ts`, `src/app/(app)/hr/employees/[id]`, admin settings |
| 1e | Policy engine: shift policy groups (timings, grace 15 min), late / early leaving / missing punch / shortage / absent; penalty rules (e.g. 3 lates → 0.5 day from chosen leave else LOP); monthly attendance summary for payroll | new `ShiftPolicy`, `PenaltyRule`, `AttendancePenalty` tables, `src/lib/attendance-rules.ts`, new `src/lib/penalties.ts`, `src/server/services/attendance.ts`, month-end cron, `src/app/(app)/admin/policies/*`, `finance/payroll` |
| 1f | Demo data: 3 plant sites in Gujarat (invented coordinates near real towns), Harsh's field day with pings, a stop and a paused gap, a late-arrival penalty scenario; `docs/data-model.md`, `CHANGELOG.md`, `docs/demo-script.md` | `prisma/seed.ts`, docs |

**Done means** (demo-able on a phone): Smart Punch inside and outside a site, the office-code fallback, Harsh on the live map with route playback, and a late-arrival penalty visible in the monthly summary.

### Phase 2: Keka-parity modules (your order; ~4–5 weeks)
1. Home / org wall: polls, birthdays (adds date of birth), anniversaries, kudos feed.
2. Leave: monthly/pro-rata accrual, multi-level chains, year-end carry/encash/reset, attachment rules.
3. Core HR: lifecycle, onboarding checklists, exit workflow, exit survey.
4. Expenses: policy categories incl. per-km, limits per grade, Manager → Finance chain, payroll flag, reports.
5. Documents: templates with merge fields → PDF, KYC storage, policy acknowledgements.
6. Assets: register, assignment, acknowledgement, returns, exit clearance hook.
7. Contingent staff as a worker type.
8. Multi-entity (pay groups, entity name/logo on documents and payslips).

### Phase 3: payroll prototype (~2–3 weeks)
Six-step run wizard; PT (Gujarat), ESI, PF, TDS, LWF clearly marked **"prototype, verify with CA"**; pay register, bank CSV, payslip PDFs with bulk release, Form 16 upload.

---

## 4. Honest limits to know now
- **Background location on the web:** phones pause location in browser tabs and installed web apps once the screen is off or the app is in the background. Phase 1 tracks only while the app is open (Wake Lock keeps the screen on) and shows the gaps truthfully. True background tracking needs the native wrapper in `docs/native-tracking.md`.
- **Battery level:** only Chrome on Android exposes it to web pages. iPhone shows "unknown".
- **Spoofing:** browser GPS cannot be fully trusted. We flag signals (accuracy exactly 0, impossible speed between punches, identical coordinates), but we cannot prove a reading is genuine.
- **Statutory payroll:** prototype calculations only, never presented as compliant.
