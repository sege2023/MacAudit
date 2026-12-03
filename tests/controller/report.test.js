import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession, importBundle, recordManual } from '../../controller/src/session/model.js';
import { buildReport, reportHTML, escapeHtml, reportStamp } from '../../controller/src/report/report.js';
import { MANUAL_CHECKS } from '../../controller/src/rules/manual.js';
import { goodBundle, variants } from '../fixtures/synthetic/make.mjs';

const now = new Date('2026-12-05T10:00:00Z');
function inspected(over = {}) {
  let s = createSession({ profileId: 'mbp14-m1pro-10c16g-32-1tb', label: 'Test <seller>', now, rand: () => 0.1 });
  s = importBundle(s, goodBundle(over)).session;
  return s;
}

test('report works from the saved session alone (JSON round trip, no Mac)', () => {
  const restored = JSON.parse(JSON.stringify(inspected()));
  const r = buildReport(restored, { now });
  assert.equal(r.schema, 'macaudit.report/1');
  assert.equal(r.assessment.verdict, 'REQUIRES FURTHER INSPECTION');
  assert.ok(r.findings.length > 20);
  assert.equal(r.summary.find((x) => x.label === 'Memory').value, '32 GB');
});

test('serial and UUID are redacted everywhere by default', () => {
  const s = inspected();
  const html = reportHTML(s, { includeEvidence: true, now });
  const json = JSON.stringify(buildReport(s, { includeEvidence: true, now }));
  for (const out of [html, json]) {
    assert.equal(out.includes('FAKE1234XY'), false);
    assert.equal(out.includes('AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE'), false);
  }
  assert.ok(html.includes('34XY'));
});

test('serial included only when asked', () => {
  const html = reportHTML(inspected(), { includeSerial: true, now });
  assert.ok(html.includes('FAKE1234XY'));
});

test('raw evidence only when asked', () => {
  assert.equal(reportHTML(inspected(), { now }).includes('Raw evidence'), false);
  assert.equal(reportHTML(inspected(), { includeEvidence: true, now }).includes('Raw evidence'), true);
});

test('output from the inspected Mac cannot inject HTML', () => {
  const evil = '<script>alert(1)</script>';
  const s = inspected({ 'enrollment.status': variants.cap(`Enrolled via DEP: Yes\nMDM enrollment: Yes ${evil}\n`) });
  const html = reportHTML(s, { includeEvidence: true, now });
  assert.equal(html.includes('<script>'), false);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('Test &lt;seller&gt;'));
});

test('UNKNOWN and NOT TESTED are shown as such, and verdict follows rules', () => {
  let s = inspected({ 'storage.verify_root': variants.cap('appears to be OK') });
  for (const c of MANUAL_CHECKS) s = recordManual(s, c.id, { result: 'PASS', value: c.id === 'diagnostics.apple' ? 'ADP000' : '' }, now);
  const r = buildReport(s, { now });
  assert.equal(r.assessment.verdict, 'GOOD CANDIDATE');
  assert.equal(r.summary.find((x) => x.label === 'Apple Diagnostics').value, 'ADP000');
  const html = reportHTML(createSession({ profileId: 'mbp14-m1pro-10c16g-32-1tb', now }), { now });
  assert.ok(html.includes('NOT TESTED'));
  assert.ok(html.includes('No collector results imported'));
});

test('helpers', () => {
  assert.equal(escapeHtml(`a<b>"c"&'d'`), 'a&lt;b&gt;&quot;c&quot;&amp;&#39;d&#39;');
  assert.equal(reportStamp(new Date(2026, 11, 5, 9, 8, 7)), '20261205-090807');
});
