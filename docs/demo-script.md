# v3 demo script (about 15 minutes, on a phone)

Open the app on a phone over HTTPS (camera and GPS need it). Every demo profile uses the password `demo123`
(sign in with `name@demo.example`). The sample data is invented and regenerated on a fresh database.

Tip: install the app first (browser menu → Add to Home screen). It opens full screen like a native app.

## 1. Smart Punch: face + location in one tap (Arjun, `arjun@demo.example`)

1. **My profile → Face ID for Smart Punch → Enrol my face.** Read the notice (no photos stored), tick, Start.
2. Follow the five prompts: straight, slightly left, slightly right, chin up, straight. It captures by itself.
   Try covering half your face or standing in a dark corner: it tells you what to fix (too dark, move closer,
   hold still, only one face).
3. **Test my Face ID** shows the match score against the threshold.
4. **Punch** → the big **Check in** button. The phone reads GPS while the camera runs a random liveness check
   (blink, turn your head, or smile) with a 5-second countdown. Then it records the punch with the match score.
5. Hold up a photo of yourself instead: it cannot pass the challenge.

## 2. Weak GPS indoors → office code or QR (Arjun, or anyone)

1. On a laptop, open the demo kiosk link (printed when the database was seeded; Super Admin can register one
   under **Admin → Office kiosk**). It shows a 6-digit code that changes every 60 seconds and a QR code.
2. If GPS is worse than ±50 m, Smart Punch says so and offers **Use office code**. Or scan the QR with the phone
   camera: the punch page opens with the code filled in.

## 3. Outside the site, or Face ID not possible → manager approval

1. Sign in as **Kunal** (`kunal`): he has no Face ID, so the punch page offers **Punch with manager approval**.
2. Sign in as **Rohan** (`rohan`), his manager → **Approvals → Punches to review**. Kunal's earlier punch from
   6.6 km away is there ("Outside site"), with GPS accuracy and a map link. Approve, or reject with a reason.
   A rejected punch stops counting for that day.

## 4. Work sites and per-person rules (Priya, HR Admin, `priya`)

1. **Admin → Work sites**: head office, Vadodara branch and three plants (Sanand, Halol, Dahej) on one map.
   **Edit site and geofence**: tap the map to move a site, drag the radius slider (default 100 m).
   **Who can punch here** assigns people to a plant.
2. **HR → Employee records → Manish Solanki → Punch rules**: assigned sites (Sanand, Halol), field staff
   switch, block or flag outside, and his attendance policy (Plant shift).

## 5. Field staff live map and route (Priya or Rohan)

1. **Team → Live map**: Harsh Vyas (field sales) with last ping time and battery. Nobody else is tracked.
2. **Route** → today so far; **Previous day** → a full day: distance, numbered stops (over 15 minutes, named
   when at a site), and a dashed red **tracking paused** gap where his phone slept. Drag the slider or press
   play. Each route view is written to the audit log.
3. Sign in as **Harsh** (`harsh`) on a phone: the green **On duty: location sharing** banner shows while he is
   checked in. Checking out stops it. My profile → **Stop sharing my location** withdraws consent.

## 6. Policies, penalties and the monthly summary (Priya)

1. **HR → Attendance policies**: General shift (09:30–18:30, late after 15 min) and Plant shift (08:00–17:00).
   Each has "every 3 late arrivals → 0.5 day from CL, else loss of pay".
2. **HR → Monthly summary**: late marks, early leaving, missing punches, shortage per person. **Sneha Patel**
   was late 6 times this month → 1 day taken from her casual leave. **CSV** downloads it.
3. **Work out penalties** recomputes the month safely (it gives back leave first, then applies again). It also
   runs automatically on the last day of each month.
4. **Finance → Payroll preview** includes penalty loss of pay. Statutory figures are a prototype: verify with
   your CA.

## 7. Settings (Aditya, Super Admin, `aditya`)

**Admin → Settings**: face match threshold, GPS fallback accuracy, office code rotation, which liveness
challenges to use and how long, tracking interval, stop length and retention, default site radius.
Every change is in **Admin → Audit log**.
