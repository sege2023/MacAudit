# shellcheck shell=bash
# Current MDM / ADE state. A clean result does NOT prove the Mac won't
# enroll after erasure; the controller says so in the report.
module_enrollment() {
  capture enrollment.status 30 profiles status -type enrollment
  # Optional, needs the seller's admin password: asks Apple for this Mac's
  # Automated Device Enrollment record. Only with --with-sudo.
  if [ "$WITH_SUDO" = 1 ]; then
    log "enrollment: asking for admin password to run 'profiles show -type enrollment'"
    capture enrollment.ade_record 60 sudo profiles show -type enrollment
  fi
}
