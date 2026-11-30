# Changelog

## v3.0.0 (2026-11-30): Smart Punch, work sites, live tracking, attendance policies

Phase 1 of the v3 plan (`docs/v3-audit-and-plan.md`). Demo walk-through: `docs/demo-script.md`.
Data model and migration notes: `docs/data-model.md`.

### Punching

- **Smart Punch** is the default: on-device face match plus GPS in one tap. Inside a work site it is
  auto-approved; outside it is recorded and sent to the manager (or refused, per person: block or flag).
- New face engine (`@vladmandic/human`): random liveness challenge (blink, turn or smile) within a configurable
  time; quality gates for one face, size, centring, light and blur; the face after the challenge must match
  the face before it. Match score and liveness evidence go to the audit log. Still no photos stored.
- Guided 5-angle Face ID set-up (3 minimum, checked to be the same face). HR can reset someone's Face ID.
- If Face ID cannot be done, **Punch with manager approval** records a location punch that waits for review.
- **Office code fallback** when GPS is worse than a threshold (default ±50 m): the kiosk code now rotates every
  60 seconds (configurable) and the kiosk shows a QR that opens the punch page with the code filled in.
- **Web check-in retired.** It had no IP or location check. Its historic punches are deleted by a data
  migration and the affected days rebuilt.
- Spoofing signals on every location: accuracy exactly 0 m, impossible jumps (over 250 km/h), the same
  coordinates repeated. A punch with a signal goes to the manager.
- **Approvals → Punches to review**: approve, or reject with a reason (a rejected punch stops counting).

### Work sites

- Head office, branches, plants and client sites, each with its own geofence (default 100 m, editable by HR
  Admin). Leaflet + OpenStreetMap site manager: tap to place, slider for the radius, overview map.
- People are assigned one or more sites; each punch stores latitude, longitude, accuracy, matched site,
  distance and inside/outside.

### Field staff live tracking

- Only for people marked as field staff, only while punched in, only after they agree (consent stored).
- Foreground web app: sends location every 10 minutes (configurable) with battery level, keeps the screen on
  with a Wake Lock and shows an "On duty: location sharing" banner.
- **Team → Live map** with last ping and battery; **route playback** with distance, stops over 15 minutes and
  honest "tracking paused" gaps. Route views are audited. Pings are deleted after 90 days (configurable).
- Native background tracking is documented, not built: `docs/native-tracking.md`.

### Attendance policies

- Policy groups with shift times, late grace (default 15 min), early-leaving grace, full-day and half-day
  hours, and weekly offs. Days now carry late, early leaving, missing punch and shortage flags.
- Penalty rules, e.g. every 3 lates → 0.5 day from casual leave, else loss of pay. Worked out on the last day
  of each month or on demand; safe to re-run.
- **HR → Monthly summary** with CSV export. Penalty loss of pay feeds the payroll preview (still a prototype:
  verify statutory figures with a CA).

### Settings, roles and privacy

- New settings: face match threshold, GPS fallback accuracy, code rotation, liveness challenges and time,
  tracking interval, stop length, tracking retention, default site radius. All changes are audited.
- New permissions: `sites.manage`, `tracking.view`, `attendance.policy` (added to built-in roles by a data
  migration).
- Privacy notice updated for live location, spoofing checks and the new face templates.

### Upgrade notes

- Existing Face ID templates are deleted (the new engine cannot read them); people set up Face ID again.
- Demo databases (`SEED_DEMO=true`) reload the sample company once to get the v3 demo data.
