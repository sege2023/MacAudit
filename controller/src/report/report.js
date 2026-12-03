// Report generation. Pure functions over a saved session: no browser APIs,
// no network, no running Mac needed. The HTML report is a single static
// file with no scripts, so it opens anywhere (iOS Files preview included)
// and prints to PDF from any browser.

import { evaluateSession, workflow, redactSerial, mergedBundle } from '../session/model.js';
import { counts } from '../rules/assess.js';

export const REPORT_SCHEMA = 'macaudit.report/1';

const RULES = [
  'Any critical FAIL → DO NOT PURCHASE',
  'Any critical UNKNOWN or NOT TESTED → REQUIRES FURTHER INSPECTION',
  'Any other FAIL → REQUIRES FURTHER INSPECTION',
  'Any WARNING, UNKNOWN or NOT TESTED left → GOOD CANDIDATE WITH WARNINGS',
  'Otherwise → GOOD CANDIDATE',
];

const AREA_ORDER = ['Automated checks', 'Specification', 'Battery', 'Storage', 'Management', 'Thermal', 'Stability',
  'Identity', 'Physical', 'Apple Diagnostics', 'Ownership'];

const LIMITATIONS = [
  'This is a screening report. Software checks cannot guarantee future hardware reliability.',
  'A serial number is an identifier, not proof of authenticity, ownership or an original logic board.',
  'A clean MDM result before erasure does not guarantee the Mac won\'t enrol automatically after erasure; only the post-erase setup check covers that.',
  'Activation Lock is never cleared by local inspection; only a clean setup after the seller signs out and erases proves it.',
  'Filesystem verification proves filesystem consistency, not SSD hardware health. macOS exposes no SSD wear figures without extra tools.',
  'Temperature sensors are not available through public macOS tools.',
  'Apple Diagnostics code ADP000 means Apple Diagnostics found no issues, not that the hardware is fault-free.',
  'Manual results reflect the operator\'s observations at the time of inspection.',
];

const pad = (n) => String(n).padStart(2, '0');
export function reportStamp(d = new Date()) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Replaces every occurrence of identifiers in free text.
function scrub(text, secrets) {
  let out = String(text ?? '');
  for (const [secret, replacement] of secrets) if (secret) out = out.split(secret).join(replacement);
  return out;
}

function gb(bytes) { return bytes == null ? null : `${Math.round(bytes / 1024 ** 3)} GB`; }
function tb(bytes) { return bytes == null ? null : `${(bytes / 1e12).toFixed(2)} TB`; }

// Builds the data both report formats share.
export function buildReport(session, { includeSerial = false, includeEvidence = false, now = new Date() } = {}) {
  const ev = evaluateSession(session);
  const facts = ev.facts;
  const hw = facts ? facts.hardware : null;
  const id = session.identity || {};
  const secrets = includeSerial ? [] : [
    [id.serial_number, redactSerial(id.serial_number)],
    [id.hardware_uuid, id.hardware_uuid ? redactSerial(id.hardware_uuid) : null],
  ];
  const find = (fid) => ev.findings.find((f) => f.id === fid);
  const res = (fid) => (find(fid) ? find(fid).result : 'NOT_TESTED');

  const summary = [
    ['Device model', hw ? [hw.machine_name, hw.model_identifier].filter(Boolean).join(' · ') || null : null, res('spec.model_identifier')],
    ['Chip', hw ? `${hw.chip || '?'} · ${hw.cpu_cores ?? '?'}-core CPU · ${hw.gpu_cores ?? '?'}-core GPU` : null, res('spec.chip')],
    ['Memory', hw ? gb(hw.memory_bytes) : null, res('spec.memory')],
    ['SSD', facts ? tb(facts.storage.size_bytes) : null, res('spec.storage')],
    ['Battery health', facts && facts.battery.maximum_capacity_pct != null ? `${facts.battery.maximum_capacity_pct}%` : null, res('battery.health')],
    ['Cycle count', facts ? facts.battery.cycle_count : null, res('battery.cycles')],
    ['MDM status', find('enrollment.current') ? find('enrollment.current').parsed : null, res('enrollment.current')],
    ['Apple Diagnostics', session.manual['diagnostics.apple'] ? session.manual['diagnostics.apple'].value || session.manual['diagnostics.apple'].result : null, res('diagnostics.apple')],
    ['Ownership (erase + setup)', session.manual['ownership.setup_clean'] ? session.manual['ownership.setup_clean'].result : null, res('ownership.setup_clean')],
  ].map(([label, value, result]) => ({ label, value: value == null ? 'Not available' : scrub(value, secrets), result }));

  const findings = ev.findings.map((f) => ({
    ...f,
    parsed: f.parsed == null ? null : scrub(f.parsed, secrets),
    explanation: scrub(f.explanation, secrets),
  }));

  const merged = mergedBundle(session);
  const collections = session.collections.map((c) => ({
    imported_at: c.imported_at,
    collected_at: c.bundle.collected_at,
    finished_at: c.bundle.finished_at,
    collector_version: c.bundle.collector_version,
    mode: c.bundle.mode,
    modules: c.bundle.modules,
    identity_check: c.identity_check,
    confirmed_by_operator: Boolean(c.confirmed_by_operator),
  }));

  let evidence = null;
  if (includeEvidence && merged) {
    evidence = Object.entries(merged.captures).sort(([a], [b]) => (a < b ? -1 : 1)).map(([cid, c]) => ({
      id: cid, command: c.command, status: c.status, exit_code: c.exit_code, started_at: c.started_at,
      stdout: scrub(c.stdout, secrets), stderr: scrub(c.stderr, secrets),
    }));
  }

  return {
    schema: REPORT_SCHEMA,
    generated_at: now.toISOString(),
    session_id: session.session_id,
    label: session.label || null,
    practice: Boolean(session.practice),
    expected: session.expected,
    identity: {
      serial_number: includeSerial ? id.serial_number || null : redactSerial(id.serial_number) || null,
      model_identifier: id.model_identifier || null,
      hardware_uuid: includeSerial ? id.hardware_uuid || null : (id.hardware_uuid ? redactSerial(id.hardware_uuid) : null),
      redacted: !includeSerial,
    },
    environment: facts ? { macos_version: facts.environment.macos_version, macos_build: facts.environment.macos_build, arch: facts.environment.arch } : null,
    assessment: ev.assessment,
    rules: RULES,
    workflow: workflow(session, ev),
    counts: counts(findings),
    summary,
    findings,
    collections,
    limitations: LIMITATIONS,
    evidence,
  };
}

export function reportJSON(session, opts) {
  return buildReport(session, opts);
}

// --- HTML -----------------------------------------------------------------

const CSS = `
:root{--pass:#138a55;--warn:#a76a00;--fail:#c62828;--unk:#4f6478;--nt:#7a838c;--line:#dde1e6;--muted:#5d6670}
*{box-sizing:border-box}body{font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#15191e;background:#fff;margin:0}
main{max-width:900px;margin:0 auto;padding:20px 16px 48px}h1{font-size:1.5rem;margin:0 0 4px}h2{font-size:1.15rem;margin:28px 0 8px;border-bottom:1px solid var(--line);padding-bottom:4px}
h3{font-size:1rem;margin:18px 0 6px}.muted{color:var(--muted)}.small{font-size:.85rem}
.verdict{border:2px solid;border-radius:12px;padding:12px 14px;margin:16px 0}.verdict .v{font-size:1.3rem;font-weight:800}
.v-good-candidate{color:var(--pass)}.v-good-candidate-with-warnings{color:var(--warn)}.v-requires-further-inspection{color:var(--unk)}.v-do-not-purchase{color:var(--fail)}
.verdict ul{color:#15191e;margin:8px 0 0;padding-left:18px}
table{width:100%;border-collapse:collapse;margin:6px 0}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid var(--line);font-size:.88rem}
th{color:var(--muted);font-weight:600}td.r{white-space:nowrap}
.chip{display:inline-block;font-size:.7rem;font-weight:700;padding:2px 6px;border-radius:5px;border:1px solid currentColor;white-space:nowrap}
.PASS{color:var(--pass)}.WARNING{color:var(--warn)}.FAIL{color:var(--fail)}.UNKNOWN{color:var(--unk)}.NOT_TESTED{color:var(--nt)}
.crit{font-size:.7rem;color:var(--muted);border:1px dashed var(--line);padding:0 5px;border-radius:5px;margin-left:4px}
.counts span{margin-right:12px}.practice{background:#fff3cd;border:1px solid #e0c36a;border-radius:8px;padding:8px 10px;margin:10px 0}
pre{white-space:pre-wrap;word-break:break-word;background:#f6f7f9;border:1px solid var(--line);border-radius:6px;padding:8px;font-size:.72rem}
details{margin:6px 0}summary{cursor:pointer}
@media (max-width:640px){table.f,table.f tbody,table.f tr,table.f td{display:block;width:100%}table.f tr:first-child{display:none}
table.f tr{border-bottom:1px solid var(--line);padding:8px 0}table.f td{border:0;padding:2px 0}
table.f td[data-label]::before{content:attr(data-label) ": ";color:var(--muted);font-size:.8rem}}
@media print{main{max-width:none;padding:0}details{display:block}h2{break-after:avoid}tr{break-inside:avoid}}
`;

const chip = (r) => `<span class="chip ${r}">${escapeHtml(r.replace('_', ' '))}</span>`;
const vclass = (v) => 'v-' + v.toLowerCase().replace(/[^a-z]+/g, '-');
const dt = (iso) => (iso ? escapeHtml(new Date(iso).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')) : '');

export function reportHTML(session, opts = {}) {
  const r = buildReport(session, opts);
  const a = r.assessment;
  const areas = [...new Set([...AREA_ORDER, ...r.findings.map((f) => f.area)])].filter((x) => r.findings.some((f) => f.area === x));

  const findingRows = (list) => list.map((f) => `<tr>
<td><strong>${escapeHtml(f.name)}</strong>${f.critical ? '<span class="crit">critical</span>' : ''}</td>
<td class="r">${chip(f.result)}</td>
<td data-label="Seen">${f.parsed == null ? '<span class="muted">—</span>' : escapeHtml(f.parsed)}</td>
<td data-label="Expected">${f.expected == null ? '<span class="muted">—</span>' : escapeHtml(f.expected)}</td>
<td data-label="Meaning">${escapeHtml(f.explanation)}${f.action ? `<br><strong>Action:</strong> ${escapeHtml(f.action)}` : ''}</td>
<td class="small" data-label="Method">${escapeHtml(f.method)}${f.timestamp ? `<br>${dt(f.timestamp)}` : ''}${f.evidence && f.evidence.length ? `<br><span class="muted">${escapeHtml(f.evidence.join(', '))}</span>` : ''}</td>
</tr>`).join('\n');

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>MacAudit report ${escapeHtml(r.session_id)}</title><style>${CSS}</style></head>
<body><main>
<h1>MacAudit inspection report</h1>
<div class="muted small">${escapeHtml(r.session_id)}${r.label ? ' · ' + escapeHtml(r.label) : ''} · generated ${dt(r.generated_at)}</div>
${r.practice ? '<div class="practice small"><strong>Practice run.</strong> Not an inspection of a Mac being bought.</div>' : ''}

<div class="verdict ${vclass(a.verdict)}"><div class="v">${escapeHtml(a.verdict)}</div>
${a.because.length ? `<ul>${a.because.map((b) => `<li>${chip(b.result)} ${escapeHtml(b.name)}</li>`).join('')}</ul>` : '<div class="small" style="color:#15191e">No open or failed checks.</div>'}
<div class="small muted" style="margin-top:8px">Decided by rule ${a.rule}: ${escapeHtml(RULES[a.rule - 1])}</div></div>

<h2>Executive summary</h2>
<table><tr><th>Item</th><th>Value</th><th>Result</th></tr>
${r.summary.map((s) => `<tr><td>${escapeHtml(s.label)}</td><td>${escapeHtml(s.value)}</td><td class="r">${chip(s.result)}</td></tr>`).join('\n')}
</table>
<p class="counts small">${Object.entries(r.counts).map(([k, v]) => `<span class="${k}">${escapeHtml(k.replace('_', ' '))}: ${v}</span>`).join('')}</p>

<h2>Device</h2>
<table>
<tr><th>Expected</th><td>${escapeHtml(r.expected.label || '')}</td></tr>
<tr><th>Model identifier</th><td>${escapeHtml(r.identity.model_identifier || 'Not available')}</td></tr>
<tr><th>Serial number</th><td>${escapeHtml(r.identity.serial_number || 'Not available')}${r.identity.redacted ? ' <span class="muted small">(redacted)</span>' : ''}</td></tr>
<tr><th>macOS</th><td>${r.environment ? escapeHtml(`${r.environment.macos_version || '?'} (${r.environment.macos_build || '?'}) · ${r.environment.arch || '?'}`) : 'Not available'}</td></tr>
</table>

<h2>Workflow</h2>
<table>${Object.entries(r.workflow).map(([k, v]) => `<tr><th>${escapeHtml(k.replace(/_/g, ' '))}</th><td>${escapeHtml(v)}</td></tr>`).join('')}</table>

<h2>Findings</h2>
${areas.map((area) => `<h3>${escapeHtml(area)}</h3>
<table class="f"><tr><th>Check</th><th>Result</th><th>Seen</th><th>Expected</th><th>Meaning</th><th>Method</th></tr>
${findingRows(r.findings.filter((f) => f.area === area))}
</table>`).join('\n')}

<h2>Collector runs</h2>
${r.collections.length ? `<table><tr><th>Collected</th><th>Mode</th><th>Modules</th><th>Identity check</th></tr>
${r.collections.map((c) => `<tr><td>${dt(c.collected_at)}</td><td>${escapeHtml(c.mode)} · v${escapeHtml(c.collector_version)}</td><td>${escapeHtml((c.modules || []).join(', '))}</td><td>${escapeHtml(c.identity_check)}${c.confirmed_by_operator ? ' (attached by operator)' : ''}</td></tr>`).join('\n')}
</table>` : '<p class="muted">No collector results imported.</p>'}

<h2>Assessment rules</h2>
<ol class="small">${RULES.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ol>

<h2>Limitations</h2>
<ul class="small">${LIMITATIONS.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>

${r.evidence ? `<h2>Raw evidence</h2>
${r.evidence.map((e) => `<details><summary><code>${escapeHtml(e.id)}</code> · ${escapeHtml(e.status)}${e.exit_code != null ? ` (exit ${escapeHtml(e.exit_code)})` : ''}</summary>
<div class="small muted"><code>${escapeHtml(e.command)}</code> · ${dt(e.started_at)}</div>
<pre>${escapeHtml(e.stdout || '(no output)')}</pre>${e.stderr ? `<pre>${escapeHtml(e.stderr)}</pre>` : ''}</details>`).join('\n')}` : ''}
</main></body></html>
`;
  return html;
}
