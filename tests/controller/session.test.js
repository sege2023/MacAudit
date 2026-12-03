import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSession, importBundle, recordManual, evaluateSession, workflow, validateSession,
  resolveImport, markExported, hasUnexportedChanges, redactSerial, mergedBundle, exportFilename,
} from '../../controller/src/session/model.js';
import { goodBundle, variants } from '../fixtures/synthetic/make.mjs';

const now = new Date('2026-12-05T10:00:00Z');
const fresh = () => createSession({ profileId: 'mbp14-m1pro-10c16g-32-1tb', now, rand: () => 0.5 });

test('session creation: id format and empty state', () => {
  const s = fresh();
  assert.match(s.session_id, /^MAC-20261205-[0-9A-Z]{4}$/);
  assert.deepEqual(validateSession(s), []);
  assert.equal(evaluateSession(s).assessment.verdict, 'REQUIRES FURTHER INSPECTION');
  assert.equal(workflow(s).automated_tests, 'PENDING');
});

test('import sets identity; duplicate import is ignored', () => {
  let { session, outcome } = importBundle(fresh(), goodBundle());
  assert.equal(outcome, 'added');
  assert.equal(session.identity.serial_number, 'FAKE1234XY');
  const again = importBundle(session, goodBundle());
  assert.equal(again.outcome, 'duplicate');
  assert.equal(again.session.collections.length, 1);
});

test('a different Mac needs explicit confirmation', () => {
  const { session } = importBundle(fresh(), goodBundle());
  const other = goodBundle({ 'hw.sp_hardware': variants.cap(variants.hw({ serial_number: 'OTHER9999' })) });
  other.finished_at = '2026-12-05T11:00:00Z';
  const r = importBundle(session, other);
  assert.equal(r.outcome, 'needs_confirmation');
  assert.equal(r.identity.mismatches[0].field, 'serial_number');
  assert.equal(r.session.collections.length, 1, 'nothing attached silently');
  const forced = importBundle(session, other, { confirm: true });
  assert.equal(forced.outcome, 'added');
  assert.equal(forced.session.collections[1].confirmed_by_operator, true);
});

test('later partial run overrides earlier captures (quick then --full storage)', () => {
  let { session } = importBundle(fresh(), goodBundle());
  const storageOnly = goodBundle();
  storageOnly.finished_at = '2026-12-05T10:30:00Z';
  storageOnly.captures = {
    'hw.sp_hardware': storageOnly.captures['hw.sp_hardware'],
    'storage.verify_root': variants.cap('The volume appears to be OK\n'),
  };
  session = importBundle(session, storageOnly).session;
  const merged = mergedBundle(session);
  assert.ok(merged.captures['battery.sp_power'], 'earlier captures kept');
  const f = evaluateSession(session).findings.find((x) => x.id === 'storage.verify');
  assert.equal(f.result, 'PASS');
});

test('manual entries, interrupted workflow and resume via export/import', () => {
  let s = importBundle(fresh(), goodBundle()).session;
  s = recordManual(s, 'physical.display', { result: 'PASS', notes: 'no dead pixels' });
  // Simulate: export before Apple Diagnostics, Mac shuts down, app reloads from file.
  s = markExported(s);
  const file = JSON.stringify(s);
  const restored = JSON.parse(file);
  assert.deepEqual(validateSession(restored), []);
  assert.equal(hasUnexportedChanges(restored), false);
  const after = recordManual(restored, 'diagnostics.apple', { result: 'PASS', value: 'ADP000' });
  assert.equal(hasUnexportedChanges(after), true);
  assert.equal(workflow(after).apple_diagnostics, 'COMPLETED');
  assert.equal(workflow(after).ownership_verification, 'PENDING');
  assert.throws(() => recordManual(after, 'nope', { result: 'PASS' }));
  assert.throws(() => recordManual(after, 'physical.display', { result: 'GREAT' }));
});

test('backup import conflict resolution', () => {
  const s = fresh();
  const newer = { ...s, revision: s.revision + 3, updated_at: '2026-12-05T12:00:00Z' };
  assert.equal(resolveImport(null, s), 'create');
  assert.equal(resolveImport(s, newer), 'replace_older_local');
  assert.equal(resolveImport(newer, s), 'incoming_is_older');
  assert.equal(resolveImport(s, { ...s }), 'identical');
});

test('validation catches broken files', () => {
  assert.ok(validateSession({}).length > 0);
  assert.ok(validateSession({ ...fresh(), session_id: 'x' }).includes('bad session_id'));
});

test('helpers', () => {
  assert.equal(redactSerial('FAKE1234XY'), '••••••34XY');
  assert.match(exportFilename(fresh(), new Date(2026, 11, 5, 9, 8, 7)), /^macaudit-session-MAC-20261205-.{4}-20261205-090807\.json$/);
});
