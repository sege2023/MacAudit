#!/bin/bash
# MacAudit collector: captures read-only evidence from the Mac being
# inspected, bundles it into one JSON file and serves it to the controller.
#
# Usage: ./macaudit.sh [--quick | --full] [--only MODULE[,MODULE...]]
#                      [--with-sudo] [--port N] [--no-serve] [--keep DIR]
#        ./macaudit.sh --tests     open the display/keyboard/trackpad/audio tests
#
# Safety: read-only, installs nothing, changes no settings, writes only to
# a private temp folder that is deleted on exit (unless --keep is given).

set -u

COLLECTOR_VERSION="0.1.0"
HERE=$(cd "$(dirname "$0")" && pwd)

MODE=quick
ONLY=""
WITH_SUDO=0  # read by modules/enrollment.sh
export WITH_SUDO
PORT=8080
SERVE=1
SERVE_ONLY=0
OPEN_TESTS=0
KEEP_DIR=""
ALL_MODULES="environment hardware battery storage memory enrollment thermal logs"

usage() {
  sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
  cat <<'EOF'

Modules: environment hardware battery storage memory enrollment thermal logs
  --quick        default; skips the slow filesystem verification
  --full         adds `diskutil verifyVolume /` (can take several minutes)
  --only LIST    run only the listed modules, e.g. --only battery,storage
  --with-sudo    also ask Apple for the ADE record (needs the admin password)
  --no-serve     bundle only, don't start the download server
  --serve-only   re-serve the most recent bundle from --keep DIR
  --keep DIR     also copy the results file into DIR (otherwise nothing remains)
  --tests        open the hardware test pages in Safari (no collection)
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --quick) MODE=quick ;;
    --full) MODE=full ;;
    --only) shift; ONLY=$(printf '%s' "${1:-}" | tr ',' ' ') ;;
    --battery|--storage|--memory|--hardware|--enrollment|--thermal|--logs)
      ONLY="$ONLY ${1#--}" ;;
    --with-sudo) WITH_SUDO=1 ;;
    --port) shift; PORT=${1:-8080} ;;
    --no-serve) SERVE=0 ;;
    --serve-only) SERVE_ONLY=1 ;;
    --tests) OPEN_TESTS=1 ;;
    --keep) shift; KEEP_DIR=${1:-} ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n\n' "$1" >&2; usage; exit 2 ;;
  esac
  shift
done

# shellcheck source=lib/common.sh
. "$HERE/lib/common.sh"
# shellcheck source=lib/serve.sh
. "$HERE/lib/serve.sh"

if [ "$(uname -s)" != Darwin ]; then
  warn "This collector only runs on macOS."
  exit 1
fi

if [ "$OPEN_TESTS" = 1 ]; then
  page="$HERE/testpages/index.html"
  [ -f "$page" ] || { warn "test pages not found at $page"; exit 1; }
  # Safari is on every Mac and supports Force Click and pinch events.
  open -a Safari "$page" 2>/dev/null || open "$page"
  log "opened hardware tests; record results in the controller's Physical section"
  exit 0
fi

if [ "$SERVE_ONLY" = 1 ]; then
  [ -n "$KEEP_DIR" ] || { warn "--serve-only needs --keep DIR"; exit 2; }
  # shellcheck disable=SC2012
  latest=$(ls -t "$KEEP_DIR"/macaudit-collect-*.json 2>/dev/null | head -n 1)
  [ -n "$latest" ] || { warn "no results file in $KEEP_DIR"; exit 1; }
  serve_file "$latest" "$PORT"
  exit $?
fi

WORK_DIR=$(mktemp -d -t macaudit) || { warn "cannot create temp folder"; exit 1; }
RAW_DIR="$WORK_DIR/raw"
mkdir -p "$RAW_DIR"
CAFFEINATE_PID=""

cleanup() {
  [ -n "$CAFFEINATE_PID" ] && kill "$CAFFEINATE_PID" 2>/dev/null
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# Keep the Mac awake while collecting. caffeinate only holds a temporary
# assertion and dies with this script; it changes no settings.
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -dims -w $$ &
  CAFFEINATE_PID=$!
fi

MODULES=${ONLY:-$ALL_MODULES}
# environment always runs: every other result is read in its light.
case " $MODULES " in *" environment "*) ;; *) MODULES="environment $MODULES" ;; esac

COLLECTED_AT=$(iso_now)
log "MacAudit collector $COLLECTOR_VERSION, mode=$MODE"
log "modules: $MODULES"

for m in $MODULES; do
  f="$HERE/modules/$m.sh"
  if [ ! -f "$f" ]; then
    warn "unknown module: $m"
    continue
  fi
  # shellcheck source=/dev/null
  . "$f"
  "module_$m"
done

STAMP=$(date +%Y%m%d-%H%M%S)
# shellcheck disable=SC2086  # word-splitting $MODULES is intended
MODULES_FLAT=$(printf '%s\n' $MODULES | tr '\n' ' ')
OUT="$WORK_DIR/macaudit-collect-$STAMP.json"
printf 'collector_version=%s\nmode=%s\nmodules=%s\ncollected_at=%s\nfinished_at=%s\n' \
  "$COLLECTOR_VERSION" "$MODE" "$MODULES_FLAT" "$COLLECTED_AT" "$(iso_now)" > "$WORK_DIR/bundle.meta"

if ! osascript -l JavaScript "$HERE/lib/bundle.js" "$RAW_DIR" "$OUT" "$WORK_DIR/bundle.meta" >/dev/null; then
  warn "bundling failed; raw captures are in $RAW_DIR until you press Enter"
  read -r _
  exit 1
fi
log "results: $OUT"

if [ -n "$KEEP_DIR" ]; then
  mkdir -p "$KEEP_DIR" && cp "$OUT" "$KEEP_DIR/" && log "copied to $KEEP_DIR"
fi

if [ "$SERVE" = 1 ]; then
  serve_file "$OUT" "$PORT"
fi
