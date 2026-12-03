// Builds SYNTHETIC collector bundles shaped like real macOS output.
// Replace/extend with real captures from a Mac (see tests/fixtures/README.md).
import { writeFileSync } from 'node:fs';

const cap = (stdout, status = 'ok', exit_code = 0, stderr = '') =>
  ({ command: '(synthetic)', status, exit_code, started_at: '2026-12-05T10:00:00Z', duration_s: 1, stdout, stderr });

const hw = (o = {}) => JSON.stringify({ SPHardwareDataType: [{
  _name: 'hardware_overview', activation_lock_status: 'activation_lock_disabled', boot_rom_version: '11881.41.5',
  chip_type: 'Apple M1 Pro', machine_model: 'MacBookPro18,3', machine_name: 'MacBook Pro', model_number: 'Z15H0016ZLL/A',
  number_processors: 'proc 10:8:2', physical_memory: '32 GB', platform_UUID: 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE',
  serial_number: 'FAKE1234XY', ...o }] });

const disp = (cores = '16') => JSON.stringify({ SPDisplaysDataType: [{ _name: 'Apple M1 Pro', sppci_cores: cores, sppci_model: 'Apple M1 Pro',
  spdisplays_ndrvs: [{ _name: 'Color LCD', spdisplays_connection_type: 'spdisplays_internal', spdisplays_display_type: 'spdisplays_built-in-liquid-retina-xdr' }] }] });

const power = (pct = '91%', cycles = 212, health = 'Normal') => JSON.stringify({ SPPowerDataType: [
  { _name: 'spbattery_information',
    sppower_battery_charge_info: { sppower_battery_at_warn_level: 'FALSE', sppower_battery_fully_charged: 'FALSE', sppower_battery_is_charging: 'TRUE', sppower_battery_state_of_charge: 78 },
    sppower_battery_health_info: { sppower_battery_cycle_count: cycles, sppower_battery_health: health, sppower_battery_health_maximum_capacity: pct } },
  { _name: 'sppower_ac_charger_information', sppower_battery_charger_connected: 'TRUE', sppower_ac_charger_watts: '96' } ] });

const ioreg = (design = 6075, rawMax = 5530) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<array>
	<dict>
		<key>AppleRawMaxCapacity</key>
		<integer>${rawMax}</integer>
		<key>CycleCount</key>
		<integer>212</integer>
		<key>DesignCapacity</key>
		<integer>${design}</integer>
		<key>DesignCycleCount9C</key>
		<integer>1000</integer>
		<key>NominalChargeCapacity</key>
		<integer>${rawMax + 40}</integer>
		<key>ExternalConnected</key>
		<true/>
		<key>BatteryData</key>
		<dict><key>Serial</key><string>F5D&amp;XYZ</string></dict>
	</dict>
</array>
</plist>`;

const plistDict = (entries) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
${Object.entries(entries).map(([k, v]) => `<key>${k}</key>${typeof v === 'boolean' ? `<${v}/>` : typeof v === 'number' ? `<integer>${v}</integer>` : `<string>${v}</string>`}`).join('\n')}
</dict></plist>`;

const listInternal = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>AllDisks</key><array><string>disk0</string><string>disk0s1</string></array>
<key>WholeDisks</key><array><string>disk0</string></array></dict></plist>`;

export function goodBundle(over = {}) {
  return {
    schema: 'macaudit.collector/1', collector_version: '0.1.0', mode: 'quick',
    modules: ['environment', 'hardware', 'battery', 'storage', 'memory', 'enrollment', 'thermal', 'logs'],
    collected_at: '2026-12-05T10:00:00Z', finished_at: '2026-12-05T10:02:10Z',
    captures: {
      'env.sw_vers': cap('ProductName:\t\tmacOS\nProductVersion:\t\t15.5\nBuildVersion:\t\t24F74\n'),
      'env.uname': cap('arm64\n'),
      'env.bash_version': cap('3.2.57(1)-release\n'),
      'env.xcode_select': cap('', 'nonzero_exit', 2, 'xcode-select: error: unable to get active developer directory'),
      'env.tools': cap('system_profiler=present\ndiskutil=present\nprofiles=present\n'),
      'hw.sp_hardware': cap(hw()),
      'hw.sp_displays': cap(disp()),
      'hw.sysctl': cap('hw.memsize: 34359738368\nhw.model: MacBookPro18,3\nhw.ncpu: 10\n'),
      'battery.sp_power': cap(power()),
      'battery.ioreg': cap(ioreg()),
      'battery.pmset': cap("Now drawing from 'AC Power'\n"),
      'storage.list_internal': cap(listInternal),
      'storage.internal_disk': cap('disk0\n'),
      'storage.disk_info': cap(plistDict({ DeviceIdentifier: 'disk0', MediaName: 'APPLE SSD AP1024R', TotalSize: 1000555581440, Size: 1000555581440, Internal: true, SolidState: true, BusProtocol: 'Apple Fabric', SMARTStatus: 'Verified' })),
      'storage.root_info': cap(plistDict({ DeviceIdentifier: 'disk3s1s1', Internal: true, FilesystemType: 'apfs', APFSContainerFree: 712000000000 })),
      'storage.sp_nvme': cap(JSON.stringify({ SPNVMeDataType: [{ _name: 'Apple SSD Controller', _items: [{ _name: 'APPLE SSD AP1024R', smart_status: 'Verified' }] }] })),
      'storage.df_root': cap('Filesystem 1024-blocks Used Available Capacity\n'),
      'memory.memsize': cap('hw.memsize: 34359738368\n'),
      'memory.swap': cap('vm.swapusage: total = 0.00M  used = 0.00M  free = 0.00M  (encrypted)\n'),
      'memory.vm_stat': cap('Mach Virtual Memory Statistics: (page size of 16384 bytes)\n'),
      'memory.pressure': cap('The system has 34359738368 (2097152 pages with a page size of 16384).\nSystem-wide memory free percentage: 71%\n'),
      'enrollment.status': cap('Enrolled via DEP: No\nMDM enrollment: No\n'),
      'thermal.pmset_therm': cap('Note: No thermal warning level has been recorded\nNote: No performance warning level has been recorded\nNote: No CPU power status has been recorded\n'),
      'logs.diagnosticreports': cap(''),
      ...over,
    },
  };
}

export const variants = { cap, hw, disp, power, ioreg, plistDict };

if ((process.argv[1] || '').endsWith('make.mjs')) {
  writeFileSync(new URL('./m1pro-good.collect.json', import.meta.url), JSON.stringify(goodBundle(), null, 1));
  console.log('wrote m1pro-good.collect.json');
}
