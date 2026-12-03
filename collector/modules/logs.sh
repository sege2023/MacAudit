# shellcheck shell=bash
# Recent panic/crash reports: file names and timestamps only, no contents.
module_logs() {
  local d
  for d in /Library/Logs/DiagnosticReports /Library/Logs/DiagnosticReports/Retired; do
    [ -d "$d" ] || continue
    local id
    id="logs.$(basename "$d" | tr '[:upper:]' '[:lower:]')"
    capture "$id" 30 find "$d" -maxdepth 1 -type f \
      \( -iname '*.panic' -o -iname 'panic-*.ips' -o -iname 'ResetCounter*' -o -iname 'LowBatteryLog*' -o -iname 'Sleep Wake Failure*' \) \
      -mtime -30 -exec stat -f '%Sm|%N' -t '%Y-%m-%dT%H:%M:%S' {} +
  done
}
