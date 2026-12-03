# shellcheck shell=bash
# Storage. Never assumes disk0: the internal physical disk is looked up.
module_storage() {
  capture storage.list_internal 30 diskutil list -plist internal physical
  local disk=""
  if [ -s "$RAW_DIR/storage.list_internal/stdout" ]; then
    disk=$(plutil -extract WholeDisks.0 raw -o - "$RAW_DIR/storage.list_internal/stdout" 2>/dev/null || true)
  fi
  if [ -n "$disk" ]; then
    record_value storage.internal_disk "$disk"
    capture storage.disk_info 30 diskutil info -plist "$disk"
  else
    warn "storage: could not identify the internal physical disk"
    record_value storage.internal_disk ""
  fi
  capture storage.root_info 30 diskutil info -plist /
  capture storage.sp_nvme   60 system_profiler -json SPNVMeDataType
  capture storage.df_root   10 df -k /
  if [ "$MODE" = full ]; then
    capture storage.apfs_list   30 diskutil apfs list -plist
    # Read-only check of the live volume via a snapshot. Proves filesystem
    # consistency only, NOT SSD hardware health.
    capture storage.verify_root 900 diskutil verifyVolume /
  fi
}
