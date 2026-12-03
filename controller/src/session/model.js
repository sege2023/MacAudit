// Session model: pure functions, no browser APIs, so all of it is testable
// in Node. A session holds the expected profile, every imported collector
// bundle (raw evidence), and the operator's manual entries. Findings and the
// verdict are always recomputed from that data, never stored as truth.

import { parseBundle, parseHardware } from '../parsers/index.js';
import { evaluateAutomated, automatedNotRun } from '../rules/checks.js';
import { evaluateManual, MANUAL_CHECKS } from '../rules/manual.js';
import { assess } from '../rules/assess.js';
import { DEFAULT_THRESHOLDS, PROFILES } from '../rules/config.js';

export const SESSION_SCHEMA = 'macaudit.session/1';

const pad = (n) => String(n).padStart(2, '0');

export function newSessionId(now = new Date(), rand = Math.random) {
  const d = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const suffix = Math.floor(rand() * 36 ** 4).toString(36).toUpperCase().padStart(4, '0');
  return `MAC-${d}-${suffix}`;
}

export function createSession({ profileId, label = '', practice = false, now = new Date(), rand } = {}) {
  const profile = PROFILES[profileId];
  if (!profile) throw new Error(`unknown profile: ${profileId}`);
  const iso = now.toISOString();
  return {
    schema: SESSION_SCHEMA,
    session_id: newSessionId(now, rand),
    label,
    practice, // practice runs (e.g. a borrowed Mac) still follow every rule
    created_at: iso,
    updated_at: iso,
    revision: 1,
    last_exported_revision: 0,
    expected: { profile_id: profileId, ...profile },
    thresholds: DEFAULT_THRESHOLDS,
    identity: null, // set from the first imported bundle
    collections: [],
    manual: {},
  };
}

function touch(session, now = new Date()) {
  return { ...session, updated_at: now.toISOString(), revision: session.revision + 1 };
}

export function identityOf(bundle) {
  const hw = parseHardware(bundle);
  return {
    serial_number: hw.serial_number,
    model_identifier: hw.model_identifier,
    hardware_uuid: hw.hardware_uuid,
  };
}

// Compares a new bundle's identity with the session's. Fields missing on
// either side are not counted as matches.
export function compareIdentity(sessionId, incoming) {
  if (!sessionId) return { status: 'new', mismatches: [] };
  const mismatches = [];
  const checked = [];
  for (const k of ['serial_number', 'model_identifier', 'hardware_uuid']) {
    const a = sessionId[k], b = incoming[k];
    if (!a || !b) continue;
    checked.push(k);
    if (a !== b) mismatches.push({ field: k, session: a, incoming: b });
  }
  if (mismatches.length) return { status: 'mismatch', mismatches };
  if (!checked.length) return { status: 'unverifiable', mismatches };
  return { status: 'match', mismatches, checked };
}

function fingerprint(bundle) {
  return `${bundle.collected_at}|${bundle.finished_at}|${Object.keys(bundle.captures || {}).length}`;
}

// Returns { session, outcome } where outcome is one of:
//   added | duplicate | needs_confirmation (identity mismatch or unverifiable)
// Pass confirm=true to attach anyway after the operator agrees.
export function importBundle(session, bundle, { confirm = false, now = new Date() } = {}) {
  if (!bundle || bundle.schema !== 'macaudit.collector/1') throw new Error('This is not a MacAudit collector file.');
  const fp = fingerprint(bundle);
  if (session.collections.some((c) => c.fingerprint === fp)) return { session, outcome: 'duplicate' };

  const incoming = identityOf(bundle);
  const cmp = compareIdentity(session.identity, incoming);
  if ((cmp.status === 'mismatch' || (cmp.status === 'unverifiable' && session.identity)) && !confirm) {
    return { session, outcome: 'needs_confirmation', identity: cmp, incoming };
  }

  const next = touch({
    ...session,
    identity: session.identity || incoming,
    collections: [...session.collections, {
      imported_at: now.toISOString(),
      fingerprint: fp,
      identity_check: cmp.status,
      confirmed_by_operator: cmp.status === 'mismatch' || cmp.status === 'unverifiable' ? true : undefined,
      bundle,
    }],
  }, now);
  return { session: next, outcome: 'added', identity: cmp };
}

export function recordManual(session, checkId, { result, value = '', notes = '' }, now = new Date()) {
  if (!MANUAL_CHECKS.some((c) => c.id === checkId)) throw new Error(`unknown manual check: ${checkId}`);
  if (!['PASS', 'WARNING', 'FAIL', 'NOT_TESTED'].includes(result)) throw new Error(`invalid result: ${result}`);
  return touch({
    ...session,
    manual: { ...session.manual, [checkId]: { result, value: String(value).trim(), notes: String(notes).trim(), recorded_at: now.toISOString() } },
  }, now);
}

// Later collections override earlier ones capture by capture, so a quick run
// followed by `--only storage --full` combines into one view.
export function mergedBundle(session) {
  if (!session.collections.length) return null;
  const captures = {};
  let latest = null;
  for (const c of session.collections) {
    Object.assign(captures, c.bundle.captures || {});
    if (!latest || c.bundle.finished_at > latest.finished_at) latest = c.bundle;
  }
  return { ...latest, captures };
}

export function evaluateSession(session) {
  const merged = mergedBundle(session);
  let facts = null;
  let automated;
  if (merged) {
    facts = parseBundle(merged);
    automated = evaluateAutomated(facts, session.expected, session.thresholds || DEFAULT_THRESHOLDS, merged.finished_at);
  } else {
    automated = automatedNotRun();
  }
  const manual = evaluateManual(session.manual || {});
  const findings = [...automated, ...manual];
  return { facts, findings, assessment: assess(findings) };
}

export function workflow(session, evaluation = evaluateSession(session)) {
  const by = (pred) => evaluation.findings.filter(pred);
  const done = (list) => list.length > 0 && list.every((f) => f.result !== 'NOT_TESTED');
  return {
    automated_tests: session.collections.length ? 'COMPLETED' : 'PENDING',
    physical_inspection: done(by((f) => f.id.startsWith('physical.'))) ? 'COMPLETED' : 'PENDING',
    apple_diagnostics: done(by((f) => f.id === 'diagnostics.apple')) ? 'COMPLETED' : 'PENDING',
    ownership_verification: done(by((f) => f.id.startsWith('ownership.setup'))) ? 'COMPLETED' : 'PENDING',
  };
}

export function markExported(session) {
  return { ...session, last_exported_revision: session.revision };
}

export const hasUnexportedChanges = (s) => s.revision !== s.last_exported_revision;

// --- serialisation --------------------------------------------------------

export function validateSession(obj) {
  const errs = [];
  if (!obj || typeof obj !== 'object') return ['not an object'];
  if (obj.schema !== SESSION_SCHEMA) errs.push('wrong or missing schema');
  if (!/^MAC-\d{8}-[0-9A-Z]{3,}$/.test(obj.session_id || '')) errs.push('bad session_id');
  if (!obj.expected || !Array.isArray(obj.expected.model_identifiers)) errs.push('missing expected profile');
  if (!Array.isArray(obj.collections)) errs.push('collections must be an array');
  if (typeof obj.manual !== 'object' || obj.manual === null) errs.push('manual must be an object');
  if (typeof obj.revision !== 'number') errs.push('missing revision');
  return errs;
}

export function exportFilename(session, now = new Date()) {
  const d = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `macaudit-session-${session.session_id}-${d}.json`;
}

// Decides what to do when a backup file is imported while a copy of the
// same session already exists on this device.
export function resolveImport(existing, incoming) {
  if (!existing) return 'create';
  if (incoming.revision > existing.revision) return 'replace_older_local';
  if (incoming.revision === existing.revision && incoming.updated_at === existing.updated_at) return 'identical';
  return 'incoming_is_older';
}

export function redactSerial(serial) {
  if (!serial) return serial;
  const s = String(serial);
  return s.length <= 4 ? '••••' : '•'.repeat(s.length - 4) + s.slice(-4);
}
