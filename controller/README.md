# Controller (planned)

Static PWA hosted on GitHub Pages. Runs on any phone or laptop browser.

- Imports `macaudit-collect-*.json` from the collector (file picker).
- Owns ALL parsing, thresholds and the final assessment (single rules engine).
- Stores sessions in IndexedDB and exports `macaudit-session-*.json` backups.
- Generates the HTML report entirely from the saved session.
