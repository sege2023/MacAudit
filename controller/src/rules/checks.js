// The rules engine: facts + expected profile + thresholds -> findings.
// Every finding states its result, how it was verified, what was expected,
// what was seen, and what to do. Missing data is UNKNOWN, never PASS.

import { DEFAULT_THRESHOLDS, MODELS } from './config.js';

const GiB = 1024 ** 3;

function finding(id, area, name, o) {
  return {
    id, area, name,
    result: o.result,
    critical: Boolean(o.critical),
    affects_verdict: o.affects_verdict !== false,
    method: o.method || 'AUTOMATED',
    parsed: o.parsed === undefined ? null : o.parsed,
    expected: o.expected === undefined ? null : o.expected,
    explanation: o.explanation || '',
    action: o.action || '',
    evidence: o.evidence || [],
    timestamp: o.timestamp || null,
  };
}

const unknown = (id, area, name, reason, extra = {}) =>
  finding(id, area, name, { result: 'UNKNOWN', explanation: `Could not establish: ${reason}.`, action: 'Check this manually or re-run the collector.', ...extra });

const fmtGB = (b) => (b === null ? null : `${Math.round((b / GiB) * 10) / 10} GB`);
const fmtTB = (b) => (b === null ? null : `${Math.round((b / 1e12) * 1000) / 1000} TB`);

// --- hardware / specification --------------------------------------------

function specChecks(f, expected, ts) {
  const hw = f.hardware;
  const out = [];
  const ev = hw.evidence;
  const area = 'Specification';
  const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

  const add = (id, name, seen, want, ok, why) => {
    if (seen === null || seen === undefined) {
      out.push(unknown(id, area, name, hw.reason || 'value not reported', { critical: true, expected: want, evidence: ev, timestamp: ts }));
    } else {
      out.push(finding(id, area, name, {
        result: ok ? 'PASS' : 'FAIL', critical: true, parsed: seen, expected: want, evidence: ev, timestamp: ts,
        explanation: ok ? 'Matches the expected configuration.' : `Does not match the expected configuration. ${why || ''}`.trim(),
        action: ok ? '' : 'Do not buy as advertised. The machine is not the configuration you are paying for.',
      }));
    }
  };

  const id = hw.model_identifier;
  const known = id ? MODELS[id] : null;
  add('spec.model_identifier', 'Model identifier', id ? `${id}${known ? ` (${known.name})` : ''}` : null,
    expected.model_identifiers.join(' or '), id ? expected.model_identifiers.includes(id) : false);
  add('spec.chip', 'Chip', hw.chip, expected.chip, hw.chip ? same(hw.chip, expected.chip) : false);
  add('spec.cpu_cores', 'CPU cores', hw.cpu_cores, expected.cpu_cores, hw.cpu_cores === expected.cpu_cores,
    'A lower core count usually means the cheaper binned chip.');
  add('spec.gpu_cores', 'GPU cores', hw.gpu_cores, expected.gpu_cores, hw.gpu_cores === expected.gpu_cores);
  const memBytes = hw.memory_bytes ?? f.memory.memory_bytes;
  add('spec.memory', 'Unified memory', fmtGB(memBytes), `${expected.memory_gb} GB`,
    memBytes === expected.memory_gb * GiB);
  return out;
}

function storageCapacityCheck(f, expected, t, ts) {
  const s = f.storage;
  const name = 'SSD capacity';
  const want = `${expected.storage_tb} TB`;
  if (s.size_bytes === null) return unknown('spec.storage', 'Specification', name, s.reason || 'size not reported', { critical: true, expected: want, evidence: s.evidence, timestamp: ts });
  // Example: 1 TB advertised = 1e12 bytes; Apple's "1 TB" SSD reports
  // ~1.0006e12 bytes, ratio 1.0006, inside the ±5% tolerance.
  const ratio = s.size_bytes / (expected.storage_tb * 1e12);
  const ok = Math.abs(ratio - 1) <= t.storage.capacity_tolerance;
  return finding('spec.storage', 'Specification', name, {
    result: ok ? 'PASS' : 'FAIL', critical: true, parsed: `${fmtTB(s.size_bytes)} (${s.media_name || s.device || 'internal disk'})`, expected: want,
    evidence: s.evidence, timestamp: ts,
    explanation: ok ? 'Internal SSD size matches the advertised capacity.' : 'Internal SSD size does not match the advertised capacity.',
    action: ok ? '' : 'Do not buy as advertised.',
  });
}

// --- battery --------------------------------------------------------------

function batteryChecks(f, t, ts) {
  const b = f.battery;
  const area = 'Battery';
  const ev = b.evidence;
  const out = [];
  if (!b.available) return [unknown('battery.health', area, 'Battery health', b.reason, { evidence: ev, timestamp: ts })];

  // Health: Apple's "Maximum Capacity" percentage is primary.
  const pct = b.maximum_capacity_pct ?? b.raw_health_pct;
  if (pct === null) {
    out.push(unknown('battery.health', area, 'Battery health', 'no capacity figure reported', { evidence: ev, timestamp: ts }));
  } else {
    const r = pct >= t.battery.pass_min_pct ? 'PASS' : pct >= t.battery.warn_min_pct ? 'WARNING' : 'FAIL';
    out.push(finding('battery.health', area, 'Battery health', {
      result: r, parsed: `${pct}%${b.maximum_capacity_pct === null ? ' (from raw gauge)' : ''}`,
      expected: `≥ ${t.battery.pass_min_pct}% PASS · ${t.battery.warn_min_pct}–${t.battery.pass_min_pct - 1}% WARNING · < ${t.battery.warn_min_pct}% FAIL`,
      evidence: ev, timestamp: ts,
      explanation: r === 'PASS' ? 'Battery holds most of its original capacity.'
        : r === 'WARNING' ? 'Noticeably reduced capacity; expect shorter runtime.'
        : 'Below 80% of original capacity, the point where Apple considers a battery worn.',
      action: r === 'PASS' ? '' : 'Factor a battery replacement into the price.',
    }));
  }

  // Condition reported by macOS.
  if (b.condition) {
    const c = b.condition.toLowerCase();
    const service = /service|replace|check/.test(c);
    out.push(finding('battery.condition', area, 'Battery condition (macOS)', {
      result: service ? 'FAIL' : 'PASS', critical: service && t.battery.service_is_blocking,
      parsed: b.condition, expected: 'Normal / Good', evidence: ev, timestamp: ts,
      explanation: service ? 'macOS recommends servicing the battery.' : 'macOS reports no battery service warning.',
      action: service ? 'Budget for a battery replacement or walk away.' : '',
    }));
  } else {
    out.push(unknown('battery.condition', area, 'Battery condition (macOS)', 'condition not reported', { evidence: ev, timestamp: ts }));
  }

  // Cycle count is reported on its own; it does not decide health.
  if (b.cycle_count === null) {
    out.push(unknown('battery.cycles', area, 'Cycle count', 'cycle count not reported', { evidence: ev, timestamp: ts }));
  } else {
    const high = b.cycle_count >= t.battery.cycle_warn;
    out.push(finding('battery.cycles', area, 'Cycle count', {
      result: high ? 'WARNING' : 'PASS', parsed: b.cycle_count,
      expected: `< ${t.battery.cycle_warn}${b.design_cycle_count ? ` (rated ${b.design_cycle_count})` : ''}`,
      evidence: ev, timestamp: ts,
      explanation: 'Usage indicator only; health is judged from capacity, not cycles.',
      action: high ? 'High usage. Weigh it alongside battery health.' : '',
    }));
  }

  // Do the macOS figure and the raw gauge agree?
  if (b.maximum_capacity_pct !== null && b.raw_health_pct !== null) {
    const gap = Math.abs(b.maximum_capacity_pct - b.raw_health_pct);
    const bad = gap > t.battery.raw_vs_reported_gap_pct;
    out.push(finding('battery.gauge', area, 'Gauge consistency', {
      result: bad ? 'WARNING' : 'PASS',
      parsed: `macOS ${b.maximum_capacity_pct}% · raw ${b.raw_health_pct}% (${b.raw_max_capacity_mah}/${b.design_capacity_mah} mAh)`,
      expected: `within ${t.battery.raw_vs_reported_gap_pct} points`, evidence: ev, timestamp: ts,
      explanation: bad ? 'The two capacity readings disagree; the battery may need recalibration or be non-original.' : 'Both capacity readings agree.',
      action: bad ? 'Ask about battery history; check Parts & Service if available.' : '',
    }));
  }
  return out;
}

// --- storage --------------------------------------------------------------

function storageChecks(f, ts) {
  const s = f.storage;
  const area = 'Storage';
  const ev = s.evidence;
  const out = [];
  if (!s.available) return [unknown('storage.internal', area, 'Internal SSD', s.reason, { evidence: ev, timestamp: ts })];

  out.push(finding('storage.internal', area, 'Internal SSD detected', {
    result: s.internal === true && s.solid_state === true ? 'PASS' : s.internal === null ? 'UNKNOWN' : 'WARNING',
    parsed: `internal=${s.internal}, solid state=${s.solid_state}, ${s.protocol || 'protocol unknown'}`,
    expected: 'internal, solid state', evidence: ev, timestamp: ts,
    explanation: 'Identifies the built-in SSD.',
  }));

  out.push(finding('storage.boot', area, 'Booted from internal disk', {
    result: s.root_internal === true ? 'PASS' : s.root_internal === false ? 'FAIL' : 'UNKNOWN',
    critical: s.root_internal === false,
    parsed: s.root_internal === null ? null : s.root_internal ? 'internal' : 'external', expected: 'internal',
    evidence: ev, timestamp: ts,
    explanation: s.root_internal === false ? 'macOS is running from an external drive, so the internal SSD was not what you inspected.' : 'macOS is running from the internal SSD.',
    action: s.root_internal === false ? 'Restart from the internal disk and inspect again.' : '',
  }));

  out.push(finding('storage.smart', area, 'SMART status', {
    result: !s.smart_status ? 'UNKNOWN' : /verified/i.test(s.smart_status) ? 'PASS' : 'FAIL',
    parsed: s.smart_status, expected: 'Verified', evidence: ev, timestamp: ts,
    explanation: 'A pass/fail flag only. macOS exposes no wear figures (percentage used, data written) without extra tools.',
    action: s.smart_status && !/verified/i.test(s.smart_status) ? 'Treat the SSD as failing.' : '',
  }));

  if (!s.verify.ran && !s.verify.timed_out) {
    out.push(finding('storage.verify', area, 'Filesystem verification', {
      result: 'NOT_TESTED', critical: false, expected: 'volume appears to be OK', evidence: ev, timestamp: ts,
      explanation: 'Only runs in --full mode.', action: 'Run ./macaudit.sh --full --only storage.',
    }));
  } else {
    const r = s.verify.timed_out ? 'UNKNOWN' : s.verify.ok ? 'PASS' : 'FAIL';
    out.push(finding('storage.verify', area, 'Filesystem verification', {
      result: r, critical: r === 'FAIL', parsed: s.verify.summary, expected: 'volume appears to be OK', evidence: ev, timestamp: ts,
      explanation: 'Checks filesystem consistency only. A pass does NOT prove the SSD hardware is healthy.',
      action: r === 'FAIL' ? 'Unresolved storage errors: do not buy until explained and repaired.' : '',
    }));
  }
  return out;
}

// --- enrollment / ownership signals ---------------------------------------

function enrollmentChecks(f, ts) {
  const e = f.enrollment;
  const area = 'Management';
  const ev = e.evidence;
  const out = [];
  if (!e.available || e.dep === null || e.mdm === null) {
    out.push(unknown('enrollment.current', area, 'MDM enrollment (current)', e.reason || 'output incomplete', { critical: true, evidence: ev, timestamp: ts }));
  } else {
    const enrolled = e.dep || e.mdm;
    out.push(finding('enrollment.current', area, 'MDM enrollment (current)', {
      result: enrolled ? 'FAIL' : 'PASS', critical: true,
      parsed: enrolled ? `CURRENTLY ENROLLED (DEP: ${e.dep ? 'Yes' : 'No'}, ${e.mdm_detail})` : 'NOT ENROLLED',
      expected: 'NOT ENROLLED', evidence: ev, timestamp: ts,
      explanation: enrolled
        ? 'This Mac is managed by an organisation. It may be locked down or re-enrol after erasure.'
        : 'Not enrolled right now. This does NOT guarantee it won\'t enrol automatically after erasure; the ownership checkpoint covers that.',
      action: enrolled ? 'Do not buy unless the organisation releases it in writing and the post-erase setup is clean.' : '',
    }));
  }

  const lock = f.hardware.activation_lock;
  if (lock === 'enabled') {
    out.push(finding('ownership.activation_lock_local', area, 'Activation Lock (macOS reading)', {
      result: 'WARNING', parsed: 'Enabled', expected: 'Disabled before handover', evidence: f.hardware.evidence, timestamp: ts,
      explanation: 'Find My is still on. Expected while the seller owns it, but it must be off before you pay.',
      action: 'Seller signs out of their Apple Account and turns off Find My.',
    }));
  }
  return out;
}

// --- thermal / logs -------------------------------------------------------

function thermalChecks(f, ts) {
  const th = f.thermal;
  const area = 'Thermal';
  const out = [];
  if (!th.available) {
    out.push(unknown('thermal.state', area, 'Thermal state', th.reason, { evidence: th.evidence, timestamp: ts }));
  } else {
    const throttled = th.cpu_speed_limit !== null && th.cpu_speed_limit < 100;
    const warn = throttled || th.thermal_warning_recorded || th.performance_warning_recorded;
    out.push(finding('thermal.state', area, 'Thermal state', {
      result: warn ? 'WARNING' : 'PASS',
      parsed: th.cpu_speed_limit !== null ? `CPU speed limit ${th.cpu_speed_limit}%` : warn ? 'warning level recorded' : 'no warnings recorded',
      expected: 'no thermal or performance warnings', evidence: th.evidence, timestamp: ts,
      explanation: warn ? 'macOS has recorded thermal or performance limiting.' : 'macOS reports no thermal limiting.',
      action: warn ? 'Check fans and vents; re-check after the Mac has been idle.' : '',
    }));
  }
  out.push(finding('thermal.temperatures', area, 'Temperature sensors', {
    result: 'UNKNOWN', affects_verdict: false, parsed: 'NOT AVAILABLE', evidence: th.evidence, timestamp: ts,
    explanation: 'macOS does not expose sensor temperatures through public command-line tools.',
  }));
  return out;
}

function logChecks(f, t, ts) {
  const l = f.logs;
  const area = 'Stability';
  if (!l.available) return [unknown('logs.panics', area, 'Kernel panics (30 days)', l.reason, { evidence: l.evidence, timestamp: ts })];
  const n = l.panic_count;
  const r = n >= t.logs.panic_fail ? 'FAIL' : n >= t.logs.panic_warn ? 'WARNING' : 'PASS';
  const recent = l.entries.filter((e) => e.kind === 'panic').slice(0, 5).map((e) => `${e.when} ${e.name}`);
  const other = l.entries.filter((e) => e.kind !== 'panic' && e.kind !== 'other').length;
  return [finding('logs.panics', area, 'Kernel panics (30 days)', {
    result: r, parsed: `${n} panic report(s)${other ? `, ${other} reset/sleep/low-battery report(s)` : ''}${recent.length ? ': ' + recent.join('; ') : ''}`,
    expected: `0 (WARNING at ${t.logs.panic_warn}, FAIL at ${t.logs.panic_fail})`, evidence: l.evidence, timestamp: ts,
    explanation: n ? 'Panics can come from software or hardware; repeated ones are a red flag.' : 'No panic reports in the last 30 days.',
    action: n ? 'Ask the seller what happened; run Apple Diagnostics.' : '',
  })];
}

// --- public API -----------------------------------------------------------

export function evaluateAutomated(facts, expected, thresholds = DEFAULT_THRESHOLDS, timestamp = null) {
  return [
    ...specChecks(facts, expected, timestamp),
    storageCapacityCheck(facts, expected, thresholds, timestamp),
    ...batteryChecks(facts, thresholds, timestamp),
    ...storageChecks(facts, timestamp),
    ...enrollmentChecks(facts, timestamp),
    ...thermalChecks(facts, timestamp),
    ...logChecks(facts, thresholds, timestamp),
  ];
}

// Placeholder findings when no collector file has been imported yet.
export function automatedNotRun() {
  return [finding('collector', 'Automated checks', 'Collector results', {
    result: 'NOT_TESTED', critical: true, explanation: 'No collector results imported yet.',
    action: 'Run collector/macaudit.sh on the Mac and import the file.',
  })];
}

export { finding };
