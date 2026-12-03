# shellcheck shell=bash
module_battery() {
  capture battery.sp_power 60 system_profiler -json SPPowerDataType
  # Raw gauge data (DesignCapacity, AppleRawMaxCapacity, CycleCount...) as
  # an XML plist; the controller converts it. More precise than the rounded
  # "Maximum Capacity" percentage.
  capture battery.ioreg    20 ioreg -rn AppleSmartBattery -a
  capture battery.pmset    10 pmset -g batt
}
