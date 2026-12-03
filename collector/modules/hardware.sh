# shellcheck shell=bash
# Hardware identity. SPSoftwareDataType is deliberately NOT collected:
# it contains the seller's user name and computer name.
module_hardware() {
  capture hw.sp_hardware 60 system_profiler -json SPHardwareDataType
  capture hw.sp_displays 60 system_profiler -json SPDisplaysDataType
  capture hw.sysctl      10 sysctl hw.memsize hw.model hw.ncpu \
                              hw.perflevel0.physicalcpu hw.perflevel1.physicalcpu \
                              machdep.cpu.brand_string
}
