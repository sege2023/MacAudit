// Turns a collector bundle (macaudit.collector/1) into plain facts.
// Parsers never decide PASS/FAIL; they only extract values. A value that
// can't be read is null, and the reason is kept so the rules can say UNKNOWN.

import { parsePlist } from './plist.js';

// --- capture access -------------------------------------------------------

export function getCapture(bundle, id) {
  const c = bundle && bundle.captures ? bundle.captures[id] : undefined;
  if (!c) return { ok: false, reason: 'not collected', id };
  if (c.status === 'missing_command') return { ok: false, reason: 'command not available on this Mac', id };
  if (c.status === 'timed_out') return { ok: false, reason: 'command timed out', id };
  if (c.status !== 'ok') {
    const err = (c.stderr || '').trim().split('\n')[0];
    return { ok: false, reason: `command failed (exit ${c.exit_code})${err ? ': ' + err : ''}`, id, stdout: c.stdout || '' };
  }
  return { ok: true, id, stdout: c.stdout || '', started_at: c.started_at };
}

function json(cap) {
  if (!cap.ok) return null;
  try { return JSON.parse(cap.stdout); } catch { return null; }
}

function plist(cap) {
  if (!cap.ok) return null;
  try { return parsePlist(cap.stdout); } catch { return null; }
}

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : null;
};

// "TRUE"/"FALSE"/"Yes"/"No"/booleans -> boolean or null
const bool = (v) => {
  if (typeof v === 'boolean') return v;
  if (v === null || v === undefined) return null;
  const s = String(v).trim().toLowerCase();
  if (['true', 'yes', '1'].includes(s)) return true;
  if (['false', 'no', '0'].includes(s)) return false;
  return null;
};

function sysctlValue(stdout, key) {
  const m = new RegExp('^' + key.replace(/\./g, '\\.') + ':\\s*(.*)$', 'm').exec(stdout || '');
  return m ? m[1].trim() : null;
}

// --- environment ----------------------------------------------------------

export function parseEnvironment(bundle) {
  const sw = getCapture(bundle, 'env.sw_vers');
  const get = (k) => (sw.ok ? (new RegExp('^' + k + ':\\s*(.+)$', 'm').exec(sw.stdout) || [])[1] || null : null);
  const arch = getCapture(bundle, 'env.uname');
  const xs = bundle.captures && bundle.captures['env.xcode_select'];
  const tools = {};
  const t = getCapture(bundle, 'env.tools');
  if (t.ok) t.stdout.split('\n').forEach((l) => { const [k, v] = l.split('='); if (k && v) tools[k.trim()] = v.trim() === 'present'; });
  return {
    macos_version: get('ProductVersion'),
    macos_build: get('BuildVersion'),
    arch: arch.ok ? arch.stdout.trim() : null,
    bash_version: getCapture(bundle, 'env.bash_version').ok ? bundle.captures['env.bash_version'].stdout.trim() : null,
    command_line_tools: xs ? xs.status === 'ok' : null,
    tools,
    evidence: ['env.sw_vers', 'env.uname', 'env.xcode_select', 'env.tools'],
  };
}

// --- hardware -------------------------------------------------------------

export function parseHardware(bundle) {
  const hwCap = getCapture(bundle, 'hw.sp_hardware');
  const dispCap = getCapture(bundle, 'hw.sp_displays');
  const sysCap = getCapture(bundle, 'hw.sysctl');
  const hw = ((json(hwCap) || {}).SPHardwareDataType || [])[0] || null;
  const gpu = ((json(dispCap) || {}).SPDisplaysDataType || [])[0] || null;

  // number_processors looks like "proc 10:8:2" (total:performance:efficiency)
  let cpu = null, pCores = null, eCores = null;
  if (hw && typeof hw.number_processors === 'string') {
    const m = /(\d+)(?::(\d+):(\d+))?/.exec(hw.number_processors);
    if (m) { cpu = num(m[1]); pCores = num(m[2]); eCores = num(m[3]); }
  } else if (hw && typeof hw.number_processors === 'number') {
    cpu = hw.number_processors;
  }
  if (cpu === null && sysCap.ok) cpu = num(sysctlValue(sysCap.stdout, 'hw.ncpu'));

  let memBytes = sysCap.ok ? num(sysctlValue(sysCap.stdout, 'hw.memsize')) : null;
  if (memBytes === null && hw && hw.physical_memory) {
    const gb = num(hw.physical_memory);
    if (gb !== null) memBytes = gb * 1024 ** 3;
  }

  let activationLock = null;
  if (hw && hw.activation_lock_status) {
    const s = String(hw.activation_lock_status).toLowerCase();
    activationLock = s.includes('disabled') ? 'disabled' : s.includes('enabled') ? 'enabled' : null;
  }

  const builtIn = gpu && Array.isArray(gpu.spdisplays_ndrvs)
    ? gpu.spdisplays_ndrvs.find((d) => String(d.spdisplays_connection_type || d.spdisplays_display_type || '').includes('internal') || String(d.spdisplays_display_type || '').includes('built-in'))
    : null;

  return {
    available: Boolean(hw),
    reason: hw ? null : hwCap.reason || 'unreadable output',
    machine_name: hw ? hw.machine_name || null : null,
    model_identifier: hw ? hw.machine_model || null : null,
    model_number: hw ? hw.model_number || null : null,
    chip: hw ? hw.chip_type || null : null,
    cpu_cores: cpu,
    cpu_performance_cores: pCores,
    cpu_efficiency_cores: eCores,
    gpu_cores: gpu ? num(gpu.sppci_cores) : null,
    memory_bytes: memBytes,
    serial_number: hw ? hw.serial_number || null : null,
    hardware_uuid: hw ? hw.platform_UUID || null : null,
    firmware_version: hw ? hw.boot_rom_version || null : null,
    activation_lock: activationLock,
    built_in_display: builtIn ? builtIn._name || 'present' : null,
    evidence: ['hw.sp_hardware', 'hw.sp_displays', 'hw.sysctl'],
  };
}

// --- battery --------------------------------------------------------------

export function parseBattery(bundle) {
  const spCap = getCapture(bundle, 'battery.sp_power');
  const ioCap = getCapture(bundle, 'battery.ioreg');
  const items = (json(spCap) || {}).SPPowerDataType || [];
  const batt = items.find((x) => x && (x.sppower_battery_health_info || x._name === 'spbattery_information')) || null;
  const charger = items.find((x) => x && x._name === 'sppower_ac_charger_information') || null;
  const health = batt ? batt.sppower_battery_health_info || {} : {};
  const charge = batt ? batt.sppower_battery_charge_info || {} : {};

  const io = plist(ioCap);
  const g = Array.isArray(io) ? io[0] || null : io;
  const design = g ? num(g.DesignCapacity) : null;
  const rawMax = g ? num(g.AppleRawMaxCapacity) : null;
  const nominal = g ? num(g.NominalChargeCapacity) : null;

  return {
    available: Boolean(batt) || Boolean(g),
    reason: batt || g ? null : spCap.reason || 'no battery information',
    // Apple's own figure (System Settings > Battery > Battery Health).
    maximum_capacity_pct: num(health.sppower_battery_health_maximum_capacity),
    condition: health.sppower_battery_health || null,
    cycle_count: num(health.sppower_battery_cycle_count) ?? (g ? num(g.CycleCount) : null),
    state_of_charge_pct: num(charge.sppower_battery_state_of_charge),
    is_charging: bool(charge.sppower_battery_is_charging),
    fully_charged: bool(charge.sppower_battery_fully_charged),
    charger_connected: charger ? bool(charger.sppower_battery_charger_connected) : null,
    charger_watts: charger ? num(charger.sppower_ac_charger_watts) : null,
    // Raw gauge values (mAh) from ioreg.
    design_capacity_mah: design,
    raw_max_capacity_mah: rawMax,
    nominal_capacity_mah: nominal,
    raw_health_pct: design && rawMax ? Math.round((rawMax / design) * 1000) / 10 : null,
    design_cycle_count: g ? num(g.DesignCycleCount9C) : null,
    evidence: ['battery.sp_power', 'battery.ioreg', 'battery.pmset'],
  };
}

// --- storage --------------------------------------------------------------

export function parseStorage(bundle) {
  const diskCap = getCapture(bundle, 'storage.disk_info');
  const rootCap = getCapture(bundle, 'storage.root_info');
  const nvmeCap = getCapture(bundle, 'storage.sp_nvme');
  const verifyRaw = bundle.captures ? bundle.captures['storage.verify_root'] : undefined;
  const disk = plist(diskCap);
  const root = plist(rootCap);

  let nvmeSmart = null;
  const nv = json(nvmeCap);
  if (nv && Array.isArray(nv.SPNVMeDataType)) {
    for (const ctrl of nv.SPNVMeDataType) {
      for (const item of ctrl._items || []) if (item.smart_status) nvmeSmart = item.smart_status;
    }
  }

  let verify = { ran: false, ok: null, summary: null };
  if (verifyRaw) {
    const out = `${verifyRaw.stdout || ''}\n${verifyRaw.stderr || ''}`;
    const okLine = /appears to be OK/i.test(out);
    verify = {
      ran: verifyRaw.status === 'ok' || verifyRaw.status === 'nonzero_exit',
      ok: verifyRaw.status === 'ok' ? true : verifyRaw.status === 'nonzero_exit' ? false : null,
      timed_out: verifyRaw.status === 'timed_out',
      summary: (out.trim().split('\n').filter(Boolean).pop() || '').slice(0, 300),
      ok_message_seen: okLine,
    };
  }

  return {
    available: Boolean(disk),
    reason: disk ? null : diskCap.reason || 'internal disk not identified',
    device: disk ? disk.DeviceIdentifier || null : null,
    media_name: disk ? disk.MediaName || null : null,
    size_bytes: disk ? num(disk.TotalSize ?? disk.Size) : null,
    internal: disk ? bool(disk.Internal) : null,
    solid_state: disk ? bool(disk.SolidState) : null,
    protocol: disk ? disk.BusProtocol || null : null,
    smart_status: (disk && disk.SMARTStatus) || nvmeSmart || null,
    root_internal: root ? bool(root.Internal) : null,
    root_filesystem: root ? root.FilesystemType || root.FilesystemName || null : null,
    root_free_bytes: root ? num(root.APFSContainerFree ?? root.FreeSpace) : null,
    verify,
    evidence: ['storage.list_internal', 'storage.disk_info', 'storage.root_info', 'storage.sp_nvme', 'storage.verify_root'],
  };
}

// --- memory ---------------------------------------------------------------

export function parseMemory(bundle) {
  const memCap = getCapture(bundle, 'memory.memsize');
  const swapCap = getCapture(bundle, 'memory.swap');
  const pCap = getCapture(bundle, 'memory.pressure');
  const swap = swapCap.ok ? /used\s*=\s*([\d.]+)M/.exec(swapCap.stdout) : null;
  const free = pCap.ok ? /free percentage:\s*(\d+)%/i.exec(pCap.stdout) : null;
  return {
    memory_bytes: memCap.ok ? num(sysctlValue(memCap.stdout, 'hw.memsize')) : null,
    swap_used_mb: swap ? num(swap[1]) : null,
    free_pct: free ? num(free[1]) : null,
    evidence: ['memory.memsize', 'memory.swap', 'memory.vm_stat', 'memory.pressure'],
  };
}

// --- enrollment -----------------------------------------------------------

export function parseEnrollment(bundle) {
  const cap = getCapture(bundle, 'enrollment.status');
  if (!cap.ok) return { available: false, reason: cap.reason, dep: null, mdm: null, evidence: ['enrollment.status'] };
  const dep = /Enrolled via DEP:\s*(\w+)/i.exec(cap.stdout);
  const mdm = /MDM enrollment:\s*(\w+)/i.exec(cap.stdout);
  const ade = bundle.captures ? bundle.captures['enrollment.ade_record'] : undefined;
  return {
    available: Boolean(dep || mdm),
    reason: dep || mdm ? null : 'unrecognised output',
    dep: dep ? bool(dep[1]) : null,
    mdm: mdm ? bool(mdm[1]) : null,
    mdm_detail: mdm ? cap.stdout.split('\n').find((l) => /MDM enrollment/i.test(l)).trim() : null,
    ade_record_raw: ade && ade.status === 'ok' ? (ade.stdout || '').trim() : null,
    evidence: ['enrollment.status', 'enrollment.ade_record'],
  };
}

// --- thermal --------------------------------------------------------------

export function parseThermal(bundle) {
  const cap = getCapture(bundle, 'thermal.pmset_therm');
  if (!cap.ok) return { available: false, reason: cap.reason, evidence: ['thermal.pmset_therm'] };
  const limit = /CPU_Speed_Limit\s*=\s*(\d+)/i.exec(cap.stdout);
  const thermalWarn = /thermal warning level/i.test(cap.stdout) && !/No thermal warning level has been recorded/i.test(cap.stdout);
  const perfWarn = /performance warning level/i.test(cap.stdout) && !/No performance warning level has been recorded/i.test(cap.stdout);
  return {
    available: true,
    cpu_speed_limit: limit ? num(limit[1]) : null,
    thermal_warning_recorded: thermalWarn,
    performance_warning_recorded: perfWarn,
    temperatures_available: false,
    evidence: ['thermal.pmset_therm'],
  };
}

// --- logs -----------------------------------------------------------------

export function parseLogs(bundle) {
  const ids = ['logs.diagnosticreports', 'logs.retired'];
  const entries = [];
  let anyRead = false, reason = null;
  for (const id of ids) {
    const raw = bundle.captures ? bundle.captures[id] : undefined;
    if (!raw) continue;
    // find exits non-zero if some files were unreadable but still lists the rest.
    if (raw.status === 'ok' || raw.status === 'nonzero_exit') anyRead = true;
    else reason = getCapture(bundle, id).reason;
    for (const line of (raw.stdout || '').split('\n')) {
      const [when, path] = line.split('|');
      if (!when || !path) continue;
      const name = path.split('/').pop();
      const kind = /panic/i.test(name) ? 'panic'
        : /ResetCounter/i.test(name) ? 'reset'
        : /Sleep Wake Failure/i.test(name) ? 'sleep_wake'
        : /LowBattery/i.test(name) ? 'low_battery' : 'other';
      entries.push({ when, name, kind });
    }
  }
  entries.sort((a, b) => (a.when < b.when ? 1 : -1));
  return {
    available: anyRead,
    reason: anyRead ? null : reason || 'not collected',
    entries,
    panic_count: entries.filter((e) => e.kind === 'panic').length,
    evidence: ids,
  };
}

export function parseBundle(bundle) {
  if (!bundle || bundle.schema !== 'macaudit.collector/1') throw new Error('not a MacAudit collector file');
  return {
    environment: parseEnvironment(bundle),
    hardware: parseHardware(bundle),
    battery: parseBattery(bundle),
    storage: parseStorage(bundle),
    memory: parseMemory(bundle),
    enrollment: parseEnrollment(bundle),
    thermal: parseThermal(bundle),
    logs: parseLogs(bundle),
  };
}
