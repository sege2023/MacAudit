# MacAudit

A screening toolkit for inspecting a used Apple Silicon MacBook before
buying it. Primary target: 14-inch MacBook Pro, M1 Pro, 10-core CPU,
16-core GPU, 32 GB, 1 TB.

It is a screening tool. It cannot guarantee future hardware reliability.

## Parts

- **collector/**: runs on the Mac being inspected. Bash 3.2 plus built-in
  macOS tools only. Read-only, installs nothing, leaves nothing behind.
  Produces one JSON evidence file and serves it over the local network.
- **controller/**: static web app on GitHub Pages for any phone or laptop.
  Imports evidence, runs the rules, holds the manual checklists, Apple
  Diagnostics entry and ownership checkpoint, and keeps sessions with JSON
  backups. See `docs/controller.md`.

## Quick start (on the Mac being inspected)

    cd collector
    ./macaudit.sh            # quick run, then serves results on :8080
    ./macaudit.sh --full     # adds filesystem verification (slow)
    ./macaudit.sh --only battery,storage --no-serve --keep ~/Desktop

See `docs/collector.md` for design, transfer and safety details.

## Development

    npm test          # parsers, rules, sessions (Node 22, no dependencies)
    npm run lint:sh   # shellcheck the collector

## Status

- [x] Collector: evidence capture, timeouts, bundling, serving
- [x] Controller: import, parsers, rules engine, sessions, manual checks, backups
- [ ] Fixtures captured from real Macs
- [ ] HTML report export
- [ ] Display, keyboard and speaker test pages for the Mac
