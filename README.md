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
    ./macaudit.sh --tests    # display, keyboard, trackpad and speaker tests in Safari

The same test pages are also hosted with the controller at `/tests/`.

## Reports

The controller builds the report from the saved inspection only, so it still
works after the Mac is erased. HTML (static, no scripts, mobile-friendly; use
Print → Save as PDF for a PDF) and JSON. Serial number, hardware UUID and raw
command output are left out unless you tick them. See `docs/sample-report.html`
(synthetic data).

See `docs/collector.md` for design, transfer and safety details.

## Development

    npm test          # parsers, rules, sessions (Node 22, no dependencies)
    npm run lint:sh   # shellcheck the collector

## Status

- [x] Collector: evidence capture, timeouts, bundling, serving
- [x] Controller: import, parsers, rules engine, sessions, manual checks, backups
- [ ] Fixtures captured from real Macs
- [x] HTML and JSON report export
- [x] Display, keyboard, trackpad and speaker test pages for the Mac
