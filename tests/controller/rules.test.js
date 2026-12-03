import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBundle } from '../../controller/src/parsers/index.js';
import { evaluateAutomated } from '../../controller/src/rules/checks.js';
import { evaluateManual, classifyDiagnosticCode, MANUAL_CHECKS } from '../../controller/src/rules/manual.js';
import { assess } from '../../controller/src/rules/assess.js';
import { PROFILES, DEFAULT_THRESHOLDS } from '../../controller/src/rules/config.js';
import { goodBundle, variants } from '../fixtures/synthetic/make.mjs';

const expected = PROFILES['mbp14-m1pro-10c16g-32-1tb'];
const run = (bundle) => evaluateAutomated(parseBundle(bundle), expected, DEFAULT_THRESHOLDS);
const byId = (fs, id) => fs.find((f) => f.id === id);
const allManualPass = () => Object.fromEntries(MANUAL_CHECKS.map((c) => [c.id, { result: 'PASS', value: c.id === 'diagnostics.apple' ? 'ADP000' : '' }]));

test('good M1 Pro: every spec check passes', () => {
  const fs = run(goodBundle());
  for (const id of ['spec.model_identifier', 'spec.chip', 'spec.cpu_cores', 'spec.gpu_cores', 'spec.memory', 'spec.storage']) {
    assert.equal(byId(fs, id).result, 'PASS', id);
  }
});

test('binned chip (14-core GPU) fails the spec and blocks purchase', () => {
  const fs = run(goodBundle({ 'hw.sp_displays': variants.cap(variants.disp('14')) }));
  assert.equal(byId(fs, 'spec.gpu_cores').result, 'FAIL');
  assert.equal(assess([...fs, ...evaluateManual(allManualPass())]).verdict, 'DO NOT PURCHASE');
});

test('512 GB SSD fails a 1 TB expectation', () => {
  const fs = run(goodBundle({ 'storage.disk_info': variants.cap(variants.plistDict({ DeviceIdentifier: 'disk0', TotalSize: 500277790720, Internal: true, SolidState: true, SMARTStatus: 'Verified' })) }));
  assert.equal(byId(fs, 'spec.storage').result, 'FAIL');
});

test('battery thresholds: 91 PASS, 85 WARNING, 79 FAIL', () => {
  const at = (pct) => byId(run(goodBundle({ 'battery.sp_power': variants.cap(variants.power(`${pct}%`)), 'battery.ioreg': variants.cap('') })), 'battery.health').result;
  assert.equal(at(91), 'PASS');
  assert.equal(at(90), 'PASS');
  assert.equal(at(85), 'WARNING');
  assert.equal(at(80), 'WARNING');
  assert.equal(at(79), 'FAIL');
});

test('Service Recommended is FAIL but not blocking by default', () => {
  const f = byId(run(goodBundle({ 'battery.sp_power': variants.cap(variants.power('78%', 900, 'Service Recommended')) })), 'battery.condition');
  assert.equal(f.result, 'FAIL');
  assert.equal(f.critical, false);
});

test('cycle count is reported separately from health', () => {
  const fs = run(goodBundle({ 'battery.sp_power': variants.cap(variants.power('95%', 950)) }));
  assert.equal(byId(fs, 'battery.health').result, 'PASS');
  assert.equal(byId(fs, 'battery.cycles').result, 'WARNING');
});

test('missing data is UNKNOWN, never PASS', () => {
  const b = goodBundle();
  delete b.captures['hw.sp_hardware'];
  delete b.captures['hw.sysctl'];
  delete b.captures['memory.memsize'];
  b.captures['enrollment.status'] = variants.cap('', 'nonzero_exit', 1, 'permission denied');
  const fs = run(b);
  assert.equal(byId(fs, 'spec.chip').result, 'UNKNOWN');
  assert.equal(byId(fs, 'spec.memory').result, 'UNKNOWN');
  assert.equal(byId(fs, 'enrollment.current').result, 'UNKNOWN');
  assert.equal(fs.some((f) => f.result === 'PASS' && /chip|memory|enrollment/i.test(f.id)), false);
});

test('current MDM enrollment is a critical FAIL', () => {
  const fs = run(goodBundle({ 'enrollment.status': variants.cap('Enrolled via DEP: Yes\nMDM enrollment: Yes\n') }));
  const f = byId(fs, 'enrollment.current');
  assert.equal(f.result, 'FAIL');
  assert.equal(f.critical, true);
});

test('Activation Lock is never PASS from a local reading', () => {
  const off = run(goodBundle());
  assert.equal(off.some((f) => f.id.startsWith('ownership') && f.result === 'PASS'), false);
  const on = run(goodBundle({ 'hw.sp_hardware': variants.cap(variants.hw({ activation_lock_status: 'activation_lock_enabled' })) }));
  assert.equal(byId(on, 'ownership.activation_lock_local').result, 'WARNING');
});

test('filesystem verification: not run, ok, failed', () => {
  assert.equal(byId(run(goodBundle()), 'storage.verify').result, 'NOT_TESTED');
  const ok = run(goodBundle({ 'storage.verify_root': variants.cap('Checking file system\nThe volume /dev/rdisk3s1s1 appears to be OK\n') }));
  assert.equal(byId(ok, 'storage.verify').result, 'PASS');
  const bad = run(goodBundle({ 'storage.verify_root': variants.cap('error: invalid inode\nStorage system check exit code is 8.\n', 'nonzero_exit', 1) }));
  assert.equal(byId(bad, 'storage.verify').result, 'FAIL');
  assert.equal(byId(bad, 'storage.verify').critical, true);
});

test('temperature is NOT AVAILABLE and does not move the verdict', () => {
  const f = byId(run(goodBundle()), 'thermal.temperatures');
  assert.equal(f.parsed, 'NOT AVAILABLE');
  assert.equal(f.affects_verdict, false);
});

test('panic thresholds', () => {
  const line = (i) => `2026-11-2${i}T09:00:00|/Library/Logs/DiagnosticReports/panic-full-${i}.ips`;
  const at = (n) => byId(run(goodBundle({ 'logs.diagnosticreports': variants.cap(Array.from({ length: n }, (_, i) => line(i)).join('\n')) })), 'logs.panics').result;
  assert.equal(at(0), 'PASS');
  assert.equal(at(1), 'WARNING');
  assert.equal(at(3), 'FAIL');
});

test('diagnostic codes', () => {
  assert.equal(classifyDiagnosticCode('adp000').result, 'PASS');
  assert.match(classifyDiagnosticCode('ADP000').explanation, /not proof/);
  assert.equal(classifyDiagnosticCode('PPT004').result, 'FAIL');
  assert.equal(classifyDiagnosticCode('hello').result, 'WARNING');
  assert.equal(classifyDiagnosticCode(''), null);
});

test('assessment: clean everything -> GOOD CANDIDATE (needs verify too)', () => {
  const fs = run(goodBundle({ 'storage.verify_root': variants.cap('The volume appears to be OK\n') }));
  assert.equal(assess([...fs, ...evaluateManual(allManualPass())]).verdict, 'GOOD CANDIDATE');
});

test('assessment: unverified ownership caps at REQUIRES FURTHER INSPECTION even with great hardware', () => {
  const manual = allManualPass();
  delete manual['ownership.setup_clean'];
  const fs = run(goodBundle({ 'storage.verify_root': variants.cap('The volume appears to be OK\n') }));
  const a = assess([...fs, ...evaluateManual(manual)]);
  assert.equal(a.verdict, 'REQUIRES FURTHER INSPECTION');
  assert.ok(a.because.some((b) => b.id === 'ownership.setup_clean'));
});

test('assessment: critical FAIL overrides everything else', () => {
  const manual = { ...allManualPass(), 'ownership.setup_clean': { result: 'FAIL' } };
  assert.equal(assess([...run(goodBundle()), ...evaluateManual(manual)]).verdict, 'DO NOT PURCHASE');
});

test('assessment: only warnings -> GOOD CANDIDATE WITH WARNINGS', () => {
  const fs = run(goodBundle({ 'battery.sp_power': variants.cap(variants.power('86%')), 'battery.ioreg': variants.cap(''), 'storage.verify_root': variants.cap('appears to be OK') }));
  assert.equal(assess([...fs, ...evaluateManual(allManualPass())]).verdict, 'GOOD CANDIDATE WITH WARNINGS');
});
