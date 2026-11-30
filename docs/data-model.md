# Data model (v3) and migration notes

Postgres through Prisma. Business dates are `date` (IST), instants are `timestamptz`, money is integer paise.
This page covers what v3 added or changed. The full schema is `prisma/schema.prisma`.

## New and changed tables

| Table | What it holds | Notes |
|---|---|---|
| `Office` (work site) | Head office, branches, plants, client sites | New: `kind` (HEAD_OFFICE, BRANCH, PLANT, CLIENT), `address`, `active`. `radiusM` default 100 m (HR Admin edits it per site; the default for new sites is in Settings). |
| `EmployeeSite` | Which extra sites a person may punch at | The home site (`Employee.officeId`) always counts too. |
| `Employee` | | New: `fieldStaff` (punch anywhere, live tracking while on duty), `shiftPolicyId`. `geoRule` value `ASSIGNED_OFFICE` renamed to `ASSIGNED_SITES`. |
| `ShiftPolicy` | Attendance policy group | Replaces `Shift`. Start/end, `graceMin` (late after start + grace), `earlyGraceMin`, `fullDayHours` (less = shortage), `halfDayHours` (less = short day), `weeklyOff` (0 = Sunday), `isDefault`. People without a policy use the default. |
| `PenaltyRule` | e.g. every 3 lates → 0.5 day | `trigger` (LATE, EARLY_LEAVE, MISSING_PUNCH, SHORTFALL, ABSENT), `threshold`, `deductDays`, `leaveTypeCode` (null = loss of pay). |
| `AttendancePenalty` | Penalty worked out for one person, rule and month | `days`, `fromLeaveDays`, `lopDays`. Unique per (employee, rule, month). Recomputing a month first gives back the leave taken last time, so it is safe to run again. Payroll preview adds `lopDays` to loss of pay. |
| `Punch` | | New: `inside` (inside a geofence), `spoofSignals[]`, `review` (NONE, PENDING, APPROVED, REJECTED), `reviewReason` (OUTSIDE_GEOFENCE, SPOOF_SIGNAL, FACE_FAILED), `reviewerId`, `reviewedAt`, `reviewNote`. Rejected punches do not count towards the day. |
| `AttendanceDay` | | New flags: `late`, `lateMin`, `earlyLeave`, `earlyMin`, `missingPunch`, `shortfall`. Rebuilt from punches with the person's policy. |
| `LocationPing` | Field staff live location | Only while punched in, only with `TRACKING` consent. `lat`, `lng`, `accuracyM`, `speedMps`, `battery`, `charging`, `spoofSignals`. Deleted after the tracking retention period (90 days by default). |
| `ConsentRecord` | | New kind `TRACKING`. |
| `FaceTemplate` | Encrypted face embeddings | Now 3–5 samples of 1024 numbers (Human `faceres`). Consent version `face-v2-…`. Still no photos. |
| `Setting` | JSON settings | `punch` (Smart Punch on/off, office code on/off, match threshold, GPS fallback accuracy, code rotation, liveness challenges and time), `tracking` (interval, retention, stop minutes), `sites` (default radius), `dataMigrations` (applied data-migration steps). |

## Schema migration

`prisma/migrations/20261130090000_v3_attendance/migration.sql` was generated with `prisma migrate diff` and then
edited by hand so existing data carries over:

1. `ALTER TYPE "GeoRule" RENAME VALUE 'ASSIGNED_OFFICE' TO 'ASSIGNED_SITES'` (keeps everyone's rule).
2. The old default `Shift` row becomes the default `ShiftPolicy` (grace = late-after minus start).
3. Every employee's home office is copied into `EmployeeSite`.
4. `Shift` is dropped.

It runs with `prisma migrate deploy` in the Vercel build. It does not delete punches or people.

## Data migrations (run once, after the schema migration)

`scripts/data-migrations.ts` runs in the Vercel build (`scripts/vercel-build.mjs`) with
`tsx --conditions=react-server`. Each step is recorded in `Setting.dataMigrations` and never runs twice. Each
writes an `AuditLog` row (`data-migration.<step>`).

| Step | What it does |
|---|---|
| `v3-role-permissions` | Adds `sites.manage`, `tracking.view`, `attendance.policy` to the built-in roles that hold them by default (HR Admin all three; Director, HR Executive and Manager `tracking.view`). Custom role edits are kept. |
| `v3-delete-web-punches` | Deletes punches with method `WEB` (web check-in had no location or IP check) and rebuilds the affected days. **Irreversible.** Approved by the product owner. |
| `v3-reset-old-face-templates` | Deletes face-api (v1) templates; they cannot match the new engine. People set up Face ID again (about 15 seconds). |
| `v3-punch-settings` | Rewrites the `punch` setting in the v3 shape (keeps the face and kiosk switches). |
| `v3-default-late-rule` | If no penalty rules exist, adds "every 3 lates → 0.5 day CL" to the default policy and makes its grace at least 15 minutes. |

**Demo databases only** (`SEED_DEMO=true`): the build reloads the sample company once (`v3-demo-reseed`) so the
plants, policies, Harsh's route and the penalty example exist. This replaces all demo data. A real company
database must not have `SEED_DEMO=true`.

## Retention

- Precise punch coordinates: cleared after `retention.coordsDays` (default 90); site and distance are kept.
- Live-location pings: deleted after `tracking.retentionDays` (default 90).
- Both run in the daily `/api/cron/retention` job and are written to the audit log.
