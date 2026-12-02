# Changelog

## v3.1.0 (2026-12-02): punch locations, speed, companies, expenses, assets and ID cards

### Quick fixes

- **Managers see where people punched:** Team → Punch locations (map plus list with site, distance, coordinates,
  GPS accuracy and review state), linked from each person on Team overview.
- **GPS only** (when Face ID does not work) now counts straight away inside an assigned work site; outside a site
  it goes to the manager. Punch options: Smart Punch (face + GPS), GPS only, office code. No web check-in.
- **Backdated leave:** apply for days up to 30 days back (Settings); approvers see "Backdated".
- **Faster tab switching:** visited pages stay in the browser for a minute, pages load in full when you hover
  or touch a menu item, and the bottom tabs are pre-loaded.

### People

- **Companies:** Silver Touch and Silver Touch Green; each person belongs to one (shown on records, used for
  ID cards, filters and later payslips).
- **Personal passwords:** HR issues a temporary password (shown once); the person must choose their own at
  first sign-in. The shared demo password works only for invented @demo.example profiles.
- **New profiles:** Shubham Thakkar (Super Admin, Manager), Shruti Rawal (HR Admin, Manager), Shahil Singh
  (Director), Silver Touch Green.
- **People dashboard:** today's status, teams and work mode as donuts; attendance trend, late marks and leave by
  team, tenure and joiners; filter by team, company or manager.

### Expenses

- **Policy categories:** 2-wheeler (Rs 4/km) and 4-wheeler (Rs 9/km) by distance, fuel, phone, food, travel,
  hotel and more, each with per-claim and monthly limits, receipt rules, and soft (flag) or hard (refuse)
  limits. Finance edits them under Finance → Expense policy.
- **Trips:** put hotel, travel and food from one trip under one umbrella and send it once.
- **Approval chain:** manager first; above Rs 10,000 (configurable) a second approver (Finance or Director)
  must also approve; then Finance reimburses.

### Assets and ID cards

- Asset register (laptops, phones, SIMs, ID cards...), assignment with the holder's acknowledgement, condition
  at hand-over and return (damaged goes to repair, lost is retired), and requests for new items, replacements,
  repairs and ID cards.
- **ID cards:** photo and card details (blood group, emergency contact) on My profile; HR prints branded cards
  (front and back, CR80 size) per company or team; the QR opens a public check page that confirms the person
  still works here. Card photos are separate from Face ID, which still stores no photos.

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
