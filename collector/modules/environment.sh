# shellcheck shell=bash
# Environment detection. Records what this Mac has; installs nothing.
module_environment() {
  capture env.sw_vers        10 sw_vers
  capture env.uname          10 uname -m
  record_value env.bash_version "$BASH_VERSION"
  # `command -v python3` / `git` find Apple's stub even when Command Line
  # Tools are absent (running the stub pops an installer dialog), so we
  # never run python3/git. xcode-select -p tells us whether CLT exist.
  capture env.xcode_select   10 xcode-select -p

  local tools="system_profiler diskutil profiles pmset sysctl vm_stat memory_pressure ioreg plutil osascript nc ipconfig shasum"
  local t found=""
  for t in $tools; do
    if command -v "$t" >/dev/null 2>&1; then
      found="${found}${t}=present"$'\n'
    else
      found="${found}${t}=missing"$'\n'
    fi
  done
  record_value env.tools "$found"
}
