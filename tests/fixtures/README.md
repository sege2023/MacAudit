# Fixtures

`synthetic/` holds bundles shaped like real macOS output but written by hand
(`make.mjs`). They test the rules, not macOS.

Real fixtures matter more: macOS output changes between versions. To add one,
run on a Mac you're allowed to inspect:

    ./collector/macaudit.sh --no-serve --keep /tmp/fixture

Replace the serial number, hardware UUID and anything personal in the JSON
with fake values, then save it under `real/<model>-macos<version>.collect.json`.
