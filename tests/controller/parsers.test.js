import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlist } from '../../controller/src/parsers/plist.js';
import { parseBundle, parseHardware, getCapture } from '../../controller/src/parsers/index.js';
import { goodBundle, variants } from '../fixtures/synthetic/make.mjs';

test('plist: nested dict/array, booleans, entities', () => {
  const v = parsePlist(variants.ioreg());
  assert.equal(Array.isArray(v), true);
  assert.equal(v[0].DesignCapacity, 6075);
  assert.equal(v[0].ExternalConnected, true);
  assert.equal(v[0].BatteryData.Serial, 'F5D&XYZ');
});

test('plist: rejects non-plist input', () => {
  assert.throws(() => parsePlist('{"a":1}'));
});

test('hardware: M1 Pro identity and core counts', () => {
  const h = parseHardware(goodBundle());
  assert.equal(h.model_identifier, 'MacBookPro18,3');
  assert.equal(h.chip, 'Apple M1 Pro');
  assert.equal(h.cpu_cores, 10);
  assert.equal(h.cpu_performance_cores, 8);
  assert.equal(h.gpu_cores, 16);
  assert.equal(h.memory_bytes, 34359738368);
  assert.equal(h.activation_lock, 'disabled');
  assert.equal(h.serial_number, 'FAKE1234XY');
});

test('hardware: malformed JSON becomes unavailable, not a crash', () => {
  const b = goodBundle({ 'hw.sp_hardware': variants.cap('{not json') });
  const h = parseHardware(b);
  assert.equal(h.available, false);
  assert.equal(h.chip, null);
});

test('battery: raw gauge health computed from ioreg', () => {
  // 5530 / 6075 = 0.9103 -> 91.0%
  const f = parseBundle(goodBundle()).battery;
  assert.equal(f.maximum_capacity_pct, 91);
  assert.equal(f.raw_health_pct, 91);
  assert.equal(f.cycle_count, 212);
  assert.equal(f.condition, 'Normal');
});

test('storage: internal disk, size, SMART, boot volume', () => {
  const s = parseBundle(goodBundle()).storage;
  assert.equal(s.device, 'disk0');
  assert.equal(s.size_bytes, 1000555581440);
  assert.equal(s.internal, true);
  assert.equal(s.smart_status, 'Verified');
  assert.equal(s.root_internal, true);
  assert.equal(s.verify.ran, false);
});

test('missing command and timeout are reported with a reason', () => {
  const b = goodBundle({
    'enrollment.status': variants.cap('', 'missing_command', null),
    'thermal.pmset_therm': variants.cap('', 'timed_out', 143),
  });
  assert.match(getCapture(b, 'enrollment.status').reason, /not available/);
  assert.match(getCapture(b, 'thermal.pmset_therm').reason, /timed out/);
  assert.equal(getCapture(b, 'nope').reason, 'not collected');
});

test('enrollment and logs parsing', () => {
  const b = goodBundle({
    'enrollment.status': variants.cap('Enrolled via DEP: Yes\nMDM enrollment: Yes (User Approved)\n'),
    'logs.diagnosticreports': variants.cap('2026-11-30T09:00:00|/Library/Logs/DiagnosticReports/panic-full-2026-11-30-090000.0002.ips\n2026-11-29T09:00:00|/Library/Logs/DiagnosticReports/ResetCounter-2026-11-29.diag\n'),
  });
  const f = parseBundle(b);
  assert.equal(f.enrollment.dep, true);
  assert.equal(f.enrollment.mdm, true);
  assert.equal(f.logs.panic_count, 1);
  assert.equal(f.logs.entries.length, 2);
});

test('parseBundle rejects files that are not collector output', () => {
  assert.throws(() => parseBundle({ schema: 'something-else' }));
});
