# Controller design

A static web app (no build step, no dependencies) served from GitHub Pages.
Works in any modern browser: iPhone, Android, laptop. After the first visit
it works offline; on iPhone use Share → Add to Home Screen.

## Layers

| folder              | job                                                   | browser APIs |
|---------------------|-------------------------------------------------------|--------------|
| `src/parsers/`      | collector captures → plain facts (null when unknown)  | none         |
| `src/rules/`        | facts + expected profile + thresholds → findings, verdict | none     |
| `src/session/model.js` | sessions, imports, identity checks, manual entries | none         |
| `src/session/store.js`, `files.js` | IndexedDB, file download/upload        | yes          |
| `src/ui/`           | rendering only                                        | yes          |

Everything except storage and UI runs in Node, which is how `npm test` covers it.

## Results and verdict

Results: PASS, WARNING, FAIL, UNKNOWN (couldn't establish), NOT_TESTED
(not done yet). Missing data is never PASS. Verdict rules, in order:

1. Any critical FAIL → DO NOT PURCHASE
2. Any critical UNKNOWN/NOT_TESTED → REQUIRES FURTHER INSPECTION
3. Any other FAIL → REQUIRES FURTHER INSPECTION
4. Any WARNING/UNKNOWN/NOT_TESTED left → GOOD CANDIDATE WITH WARNINGS
5. Otherwise → GOOD CANDIDATE

Critical checks: every specification field, current MDM enrollment, booting
from the internal disk, filesystem verification failures, Apple Diagnostics,
the display, and the post-erase ownership checkpoint. So a Mac can never be a
GOOD CANDIDATE until it has been erased and set up cleanly.

## Battery health, worked example

Two figures are compared:

- `maximum_capacity_pct`: Apple's own figure (System Settings → Battery).
- `raw_health_pct = AppleRawMaxCapacity / DesignCapacity × 100`, where
  `AppleRawMaxCapacity` is what the battery can hold today (mAh) and
  `DesignCapacity` is what it held new (mAh).

Example: 5530 / 6075 × 100 = 91.0%. macOS says 91%, gap 0 points: PASS on
consistency. With thresholds 90/80 it is PASS on health. If macOS said 97%
while the raw gauge said 91%, the 6-point gap (> 5) gives a WARNING.

## Persistence

IndexedDB keeps sessions on the device, but browsers may clear it. The app
tracks a `revision` number and shows "not backed up" until you export a
JSON backup. Restoring compares revisions so an old backup can't silently
overwrite newer work.
