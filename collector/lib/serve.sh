# shellcheck shell=bash
# Serves the results file to any phone or laptop on the same network,
# using only the built-in BSD `nc`. One file, download only, no routes,
# no uploads, nothing else exposed. Stops when the operator presses Ctrl-C.

local_ip() {
  local ip="" iface
  for iface in en0 en1 en2 bridge100; do
    ip=$(ipconfig getifaddr "$iface" 2>/dev/null || true)
    [ -n "$ip" ] && break
  done
  printf '%s' "$ip"
}

serve_file() {
  local file=$1 port=$2
  local name len ip
  name=$(basename "$file")
  len=$(wc -c < "$file" | tr -d ' ')
  ip=$(local_ip)

  printf '\n'
  printf '==================================================================\n'
  if [ -n "$ip" ]; then
    printf '  On your phone or laptop (same Wi-Fi or hotspot), open:\n\n'
    printf '      http://%s:%s/\n\n' "$ip" "$port"
  else
    printf '  No network address found. Join a Wi-Fi network or your phone'"'"'s\n'
    printf '  hotspot, then run:  ./macaudit.sh --serve-only\n\n'
  fi
  printf '  File:    %s (%s bytes)\n' "$name" "$len"
  printf '  SHA-256: %s\n' "$(shasum -a 256 "$file" | cut -d' ' -f1)"
  printf '  Then import it in the MacAudit controller.\n'
  printf '  Press Ctrl-C when the download is done. Everything is deleted then.\n'
  printf '==================================================================\n\n'

  while :; do
    {
      printf 'HTTP/1.1 200 OK\r\n'
      printf 'Content-Type: application/json\r\n'
      printf 'Content-Disposition: attachment; filename="%s"\r\n' "$name"
      printf 'Content-Length: %s\r\n' "$len"
      printf 'Cache-Control: no-store\r\n'
      printf 'Connection: close\r\n\r\n'
      cat "$file"
    } | nc -l "$port" -w 5 >/dev/null 2>&1 || {
      warn "nc stopped (port $port busy?). Try: ./macaudit.sh --serve-only --port 8081"
      return 1
    }
    log "results sent to a client"
  done
}
