# shellcheck shell=bash
# Whatever thermal state macOS exposes publicly. Temperatures are usually
# NOT exposed; the controller reports that as NOT AVAILABLE, never PASS.
module_thermal() {
  capture thermal.pmset_therm 10 pmset -g therm
}
