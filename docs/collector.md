# Collector design

## Job

Capture evidence. Nothing else. For each command the collector records the
command line, stdout, stderr, exit code, start time, duration and a status:

| status            | meaning                                         |
|-------------------|-------------------------------------------------|
| `ok`              | exited 0                                        |
| `nonzero_exit`    | ran, exited non-zero (often permission denied)  |
| `timed_out`       | killed after its time limit                     |
| `missing_command` | not present on this Mac                         |

It does not decide PASS/WARN/FAIL. The controller parses every capture and
applies the rules, so thresholds live in one place and the same parsers can
be tested against fixtures on any machine.

## Why Bash 3.2 + built-ins

A stock Mac has `/bin/bash` 3.2, `curl`, `plutil`, `osascript` and BSD `nc`.
It does **not** have a usable Python or Git: `/usr/bin/python3` and
`/usr/bin/git` are stubs that open an installer for Command Line Tools, and
`command -v python3` still finds them. So the collector never runs them.

- JSON in: `plutil -extract <key.path> raw -o - file` (macOS 12+).
- JSON out: `osascript -l JavaScript lib/bundle.js` (JXA has `JSON.stringify`).
- Timeouts: `run_with_timeout` in `lib/common.sh` (macOS has no `timeout`).
- Transfer: `lib/serve.sh` serves the one results file with `nc -l`.

Bash 3.2 rules for contributors: no `declare -A`, no `mapfile`, no
`${var,,}`, no `|&`, no `EPOCHREALTIME`; never expand a possibly empty array
under `set -u`; use BSD flags (`stat -f`, `date -j`, `sed -i ''`).

## Transfer to the controller

The phone (or laptop) and the Mac join the same network. If there's no
usable Wi-Fi, turn on the phone's hotspot and join it from the Mac. The
collector prints `http://<mac-ip>:8080/`; opening it downloads the JSON,
which you import in the controller. The controller never calls the Mac
directly: an HTTPS page can't fetch from a plain-HTTP local address.

## Getting the collector onto the Mac

    curl -fsSL https://github.com/<you>/macaudit/archive/refs/tags/vX.Y.Z.tar.gz -o /tmp/ma.tgz
    shasum -a 256 /tmp/ma.tgz      # compare with the hash in the release notes
    tar -xzf /tmp/ma.tgz -C /tmp && cd /tmp/macaudit-*/collector && ./macaudit.sh

Nothing is installed. The script's own temp folder is deleted on exit;
afterwards `rm -rf /tmp/ma.tgz /tmp/macaudit-*` removes the download.

## Hardware test pages

`./macaudit.sh --tests` opens `testpages/index.html` in Safari. One static
file, no network, nothing saved:

- Display: full-screen black, white, red, green, blue, greys and a gradient.
- Keyboard: MacBook Pro 14" layout; keys light up when they register, and a
  second press within 40 ms of a release is flagged as possible chattering.
- Trackpad: tracking, click, right click, two-finger scroll, pinch and Force
  Click (pressure meter; Safari only).
- Audio: left/right/both tones, a 80 Hz–12 kHz sweep for rattles, mic level.

The operator records the outcome in the controller's Physical section.

## Privacy

`SPSoftwareDataType` (user name, computer name) is never collected. Panic
reports are listed by name and time only. The serial number is captured
because identity checks need it; the controller redacts it in reports.
