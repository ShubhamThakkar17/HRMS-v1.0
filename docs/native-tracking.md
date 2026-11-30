# Native background tracking (not built)

v3 tracks field staff from the web app, in the foreground only. This note explains the limits and what a native
wrapper would change. **Nothing here is built.** Building it needs a separate go-ahead.

## What the web app does today

- Field staff only, only after they agree (`TRACKING` consent, stored with a timestamp), only while punched in.
- While the HRMS is open, it sends a location every few minutes (default 10), with accuracy and battery level
  where the browser shares it (Android Chrome does; iOS Safari does not).
- A Wake Lock keeps the screen on, and an "On duty: location sharing" banner is always visible.
- When the phone sleeps, the app is closed or the browser is in the background, browsers stop the timers. The
  manager's route view shows this honestly as **"tracking paused"** (a dashed line), with no guessed path.
- Checking out stops sharing at once (the server also refuses pings from anyone not punched in).

## Why a web app cannot do more

- iOS Safari and installed PWAs get no background location at all.
- Android Chrome stops timers and geolocation for background tabs within minutes.
- There is no web API for "keep sending location with the screen off".

## What a native wrapper would add

A small Capacitor (or React Native) shell around the same web app, with one native plugin:

| Need | Android | iOS |
|---|---|---|
| Location with the screen off | Foreground service with a permanent notification ("Silver Touch: on duty") | "Always" location permission plus background mode `location` |
| Battery-friendly updates | Fused Location Provider, distance filter (e.g. 50 m) and 5–10 min interval | Significant-change service plus region monitoring for sites |
| Store pings offline | Local queue (SQLite), upload in batches to `/api/track` | Same |
| Start/stop | Starts on check-in, stops on check-out (the app already knows both) | Same |
| Store review | Play policy for background location: prominent disclosure screen and a demo video | App Store review of "Always" permission with a clear purpose string |

Candidate plugin: `@capacitor-community/background-geolocation` (free) or Transistorsoft
`react-native-background-geolocation` (paid licence, very good battery handling).

## Privacy rules that must not change

- Only field staff, only while punched in, only after consent, revocable in My profile.
- Visible indicator the whole time (Android notification, iOS blue status pill).
- Same retention (90 days by default) and the same audit trail for every route view.
- India DPDP Act: purpose limited to field attendance and safety; the privacy notice must be updated before
  release. Have the company's legal team review it.

## Rough effort

About 2–3 weeks: wrapper and plugin (1 week), offline queue and batch upload (3–4 days), store submissions and
reviews (1 week, mostly waiting).
