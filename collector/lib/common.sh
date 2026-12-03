# shellcheck shell=bash
# Shared helpers for the MacAudit collector.
#
# Constraints (see docs/collector.md):
#   - Must run on /bin/bash 3.2 (no associative arrays, no mapfile,
#     no ${var,,}, no EPOCHREALTIME, careful with empty arrays under set -u).
#   - BSD userland: macOS has no `timeout`, BSD sed/date/stat flags differ.
#   - The collector captures evidence only. It never interprets results;
#     parsing and PASS/WARN/FAIL rules live in the controller.

# Every capture writes into $RAW_DIR/<id>/ :
#   command   the command line that was run
#   stdout    raw standard output
#   stderr    raw standard error
#   meta      key=value lines: status, exit_code, started_at, duration_s

log()  { printf '[macaudit] %s\n' "$*" >&2; }
warn() { printf '[macaudit] WARNING: %s\n' "$*" >&2; }

iso_now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# run_with_timeout SECS MARKER_FILE CMD [ARGS...]
# Bash 3.2 replacement for GNU timeout. If the deadline passes, the
# command gets SIGTERM, then SIGKILL 2s later, and MARKER_FILE is created
# so the caller can tell a timeout apart from an ordinary non-zero exit.
run_with_timeout() {
  local secs=$1 marker=$2
  shift 2
  "$@" &
  local pid=$!
  (
    sleep "$secs"
    if kill -0 "$pid" 2>/dev/null; then
      : > "$marker"
      kill -TERM "$pid" 2>/dev/null
      sleep 2
      kill -KILL "$pid" 2>/dev/null
    fi
  ) &
  local watchdog=$!
  local rc=0
  wait "$pid" || rc=$?
  kill "$watchdog" 2>/dev/null
  wait "$watchdog" 2>/dev/null
  return "$rc"
}

# capture ID TIMEOUT_SECS CMD [ARGS...]
# Runs a read-only command and records everything about how it went.
# Status values: ok | nonzero_exit | timed_out | missing_command
# A missing command is recorded, never silently skipped.
capture() {
  local id=$1 secs=$2
  shift 2
  local dir="$RAW_DIR/$id"
  mkdir -p "$dir"
  printf '%s\n' "$*" > "$dir/command"
  : > "$dir/stdout"
  : > "$dir/stderr"

  if ! command -v "$1" >/dev/null 2>&1; then
    printf 'status=missing_command\nexit_code=\nstarted_at=%s\nduration_s=0\n' "$(iso_now)" > "$dir/meta"
    warn "$id: command not found: $1"
    return 0
  fi

  local started start_s end_s rc=0 status=ok
  started=$(iso_now)
  start_s=$(date +%s)
  run_with_timeout "$secs" "$dir/.timed_out" "$@" >"$dir/stdout" 2>"$dir/stderr" </dev/null || rc=$?
  end_s=$(date +%s)

  if [ -f "$dir/.timed_out" ]; then
    status=timed_out
    rm -f "$dir/.timed_out"
  elif [ "$rc" -ne 0 ]; then
    status=nonzero_exit
  fi
  printf 'status=%s\nexit_code=%s\nstarted_at=%s\nduration_s=%s\n' \
    "$status" "$rc" "$started" "$((end_s - start_s))" > "$dir/meta"
  log "$id: $status (${rc}, $((end_s - start_s))s)"
  return 0
}

# record_value ID VALUE
# Stores a value the collector computed itself (no external command).
record_value() {
  local id=$1 value=$2
  local dir="$RAW_DIR/$id"
  mkdir -p "$dir"
  printf '(collector internal)\n' > "$dir/command"
  printf '%s\n' "$value" > "$dir/stdout"
  : > "$dir/stderr"
  printf 'status=ok\nexit_code=0\nstarted_at=%s\nduration_s=0\n' "$(iso_now)" > "$dir/meta"
}
