# shellcheck shell=bash
# Memory facts only. memory_pressure is run with no arguments: its -l / -p
# options deliberately CREATE pressure and must never be used here.
module_memory() {
  capture memory.memsize   10 sysctl hw.memsize
  capture memory.swap      10 sysctl vm.swapusage
  capture memory.vm_stat   10 vm_stat
  capture memory.pressure  30 memory_pressure
}
