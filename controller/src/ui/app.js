// MacAudit controller UI. Plain DOM, no framework. All text from the
// inspected Mac is inserted with textContent, never as HTML.

import {
  createSession, importBundle, recordManual, evaluateSession, workflow, validateSession,
  resolveImport, markExported, hasUnexportedChanges, redactSerial, exportFilename, mergedBundle,
} from '../session/model.js';
import { listSessions, getSession, putSession, deleteSession, requestPersistence } from '../session/store.js';
import { downloadJSON, downloadText, readJSONFile, pickFile } from '../session/files.js';
import { reportHTML, reportJSON, reportStamp } from '../report/report.js';
import { MANUAL_CHECKS } from '../rules/manual.js';
import { PROFILES } from '../rules/config.js';
import { counts } from '../rules/assess.js';

const app = document.getElementById('app');
let current = null;      // the open session
let showSerial = false;

// --- tiny DOM helper -------------------------------------------------------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const chip = (result) => h('span', { class: `chip r-${result}`, text: result.replace('_', ' ') });
const verdictClass = (v) => 'v-' + v.toLowerCase().replace(/[^a-z]+/g, '-');

function toast(msg, kind = 'info') {
  const t = h('div', { class: `toast ${kind}`, role: 'status', text: msg });
  document.body.append(t);
  setTimeout(() => t.remove(), 4000);
}

async function save(session) {
  current = session;
  await putSession(session);
}

// --- home -------------------------------------------------------------------
async function renderHome() {
  current = null;
  const sessions = (await listSessions()).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));

  const profileSel = h('select', { id: 'profile' },
    Object.entries(PROFILES).map(([id, p]) => h('option', { value: id, text: p.label })));
  const label = h('input', { id: 'label', placeholder: 'Label, e.g. seller name or listing', maxlength: 80 });
  const practice = h('input', { type: 'checkbox', id: 'practice' });

  app.replaceChildren(
    h('header', { class: 'top' }, h('h1', { text: 'MacAudit' }), h('p', { class: 'muted', text: 'Used MacBook inspection' })),
    h('section', { class: 'card' },
      h('h2', { text: 'New inspection' }),
      h('label', { for: 'profile', text: 'Expected configuration' }), profileSel,
      h('label', { for: 'label', text: 'Label (optional)' }), label,
      h('label', { class: 'inline' }, practice, ' Practice run (e.g. a borrowed Mac)'),
      h('button', { class: 'primary', onclick: async () => {
        const s = createSession({ profileId: profileSel.value, label: label.value.trim(), practice: practice.checked });
        await save(s);
        requestPersistence();
        renderSession();
      } }, 'Start inspection'),
    ),
    h('section', { class: 'card' },
      h('h2', { text: 'Resume' }),
      sessions.length ? h('ul', { class: 'list' }, sessions.map((s) => {
        const { assessment } = evaluateSession(s);
        return h('li', {},
          h('button', { class: 'row', onclick: async () => { current = await getSession(s.session_id); renderSession(); } },
            h('div', {}, h('strong', { text: s.label || s.session_id }), h('div', { class: 'muted small', text: `${s.session_id} · ${new Date(s.updated_at).toLocaleString()}` })),
            h('div', { class: 'right' },
              h('span', { class: `badge ${verdictClass(assessment.verdict)}`, text: assessment.verdict }),
              hasUnexportedChanges(s) ? h('div', { class: 'warn small', text: 'not backed up' }) : null)));
      })) : h('p', { class: 'muted', text: 'No inspections on this device yet.' }),
      h('button', { onclick: restoreBackup }, 'Restore from backup file'),
    ),
    h('p', { class: 'muted small', text: 'Data stays on this device. Browsers can clear storage, so export a backup after every step.' }),
  );
}

async function restoreBackup() {
  const file = await pickFile();
  if (!file) return;
  try {
    const obj = await readJSONFile(file);
    if (obj && obj.schema === 'macaudit.collector/1') {
      toast('That is a collector results file. Open or start an inspection, then import it there.', 'warn');
      return;
    }
    const errs = validateSession(obj);
    if (errs.length) throw new Error('Not a MacAudit session backup: ' + errs.join(', '));
    const existing = await getSession(obj.session_id);
    const action = resolveImport(existing, obj);
    if (action === 'incoming_is_older' && !confirm('This backup is OLDER than the copy on this device. Replace the newer copy with it?')) return;
    if (action !== 'identical') await putSession({ ...obj, last_exported_revision: obj.revision });
    current = await getSession(obj.session_id);
    toast(action === 'identical' ? 'Already up to date.' : 'Inspection restored.');
    renderSession();
  } catch (e) {
    toast(e.message, 'error');
  }
}

// --- session ---------------------------------------------------------------
function exportBackup() {
  const s = markExported(current);
  downloadJSON(exportFilename(s), s);
  save(s).then(renderSession);
  toast('Backup downloaded. Keep it in Files/Downloads.');
}

async function importCollector() {
  const file = await pickFile();
  if (!file) return;
  let bundle;
  try { bundle = await readJSONFile(file); } catch (e) { toast(e.message, 'error'); return; }
  if (bundle && bundle.schema === 'macaudit.session/1') { toast('That is a session backup. Use "Restore from backup file" on the home screen.', 'warn'); return; }
  try {
    let r = importBundle(current, bundle);
    if (r.outcome === 'needs_confirmation') {
      const lines = r.identity.mismatches.length
        ? r.identity.mismatches.map((m) => `${m.field}: session ${redactSerial(m.session)} vs file ${redactSerial(m.incoming)}`).join('\n')
        : 'The file has no serial, model or UUID to compare.';
      if (!confirm(`This file may come from a DIFFERENT Mac.\n\n${lines}\n\nAttach it to this inspection anyway?`)) return;
      r = importBundle(current, bundle, { confirm: true });
    }
    if (r.outcome === 'duplicate') { toast('Already imported.'); return; }
    await save(r.session);
    toast('Collector results imported. Export a backup now.');
    renderSession();
  } catch (e) {
    toast(e.message, 'error');
  }
}

function findingRow(f) {
  const details = h('details', { class: 'finding' },
    h('summary', {}, chip(f.result), h('span', { class: 'fname', text: f.name }), f.critical ? h('span', { class: 'crit', text: 'critical' }) : null),
    h('dl', {},
      f.parsed !== null ? [h('dt', { text: 'Seen' }), h('dd', { text: String(f.parsed) })] : null,
      f.expected !== null ? [h('dt', { text: 'Expected' }), h('dd', { text: String(f.expected) })] : null,
      f.explanation ? [h('dt', { text: 'Meaning' }), h('dd', { text: f.explanation })] : null,
      f.action ? [h('dt', { text: 'Action' }), h('dd', { text: f.action })] : null,
      h('dt', { text: 'Method' }), h('dd', { text: f.method + (f.timestamp ? ` · ${new Date(f.timestamp).toLocaleString()}` : '') }),
    ),
    f.evidence.length ? h('button', { class: 'small', onclick: () => showEvidence(f) }, 'Show raw evidence') : null,
  );
  return details;
}

function showEvidence(f) {
  const merged = (mergedBundle(current) || {}).captures || {};
  const dlg = h('dialog', { class: 'evidence' },
    h('h3', { text: f.name }),
    f.evidence.map((id) => {
      const c = merged[id];
      if (!c) return h('section', {}, h('h4', { text: id }), h('p', { class: 'muted', text: 'Not collected.' }));
      let out = c.stdout || '';
      if (!showSerial && current.identity && current.identity.serial_number) out = out.split(current.identity.serial_number).join(redactSerial(current.identity.serial_number));
      return h('section', {}, h('h4', { text: `${id} · ${c.status}${c.exit_code !== null ? ` (exit ${c.exit_code})` : ''}` }),
        h('code', { class: 'cmd', text: c.command }),
        h('pre', { text: out.length > 20000 ? out.slice(0, 20000) + '\n… (truncated)' : out || '(no output)' }),
        c.stderr ? h('pre', { class: 'stderr', text: c.stderr }) : null);
    }),
    h('form', { method: 'dialog' }, h('button', { class: 'primary' }, 'Close')),
  );
  document.body.append(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
}

function manualRow(check, f) {
  const entry = current.manual[check.id] || {};
  const value = check.value_label ? h('input', { placeholder: check.value_label, value: entry.value || '', autocapitalize: 'characters' }) : null;
  const notes = h('textarea', { placeholder: 'Notes (optional)', rows: 2 }, entry.notes || '');
  const choose = async (result) => {
    const s = recordManual(current, check.id, { result, value: value ? value.value : '', notes: notes.value });
    await save(s);
    renderSession(check.id);
  };
  return h('details', { class: 'finding', id: `m-${check.id}` },
    h('summary', {}, chip(f.result), h('span', { class: 'fname', text: check.name }), check.critical ? h('span', { class: 'crit', text: 'critical' }) : null),
    h('p', { class: 'help', text: check.help }),
    check.link ? h('p', {}, h('a', { href: check.link, target: '_blank', rel: 'noopener' }, check.link_label || 'Open ' + new URL(check.link, location.href).host)) : null,
    check.link === './tests/' ? h('p', { class: 'small muted', text: 'Open these on the Mac being inspected (or run ./macaudit.sh --tests there), not on this device.' }) : null,
    value, notes,
    h('div', { class: 'seg' }, ['PASS', 'WARNING', 'FAIL', 'NOT_TESTED'].map((r) =>
      h('button', { class: `r-${r}${entry.result === r ? ' on' : ''}`, onclick: () => choose(r) }, r.replace('_', ' ')))),
    f.result !== 'NOT_TESTED' ? h('p', { class: 'muted small', text: f.explanation }) : null,
  );
}

function reportCard(s) {
  const serial = h('input', { type: 'checkbox' });
  const evidence = h('input', { type: 'checkbox' });
  const opts = () => ({ includeSerial: serial.checked, includeEvidence: evidence.checked });
  return h('section', { class: 'card' },
    h('h2', { text: 'Report' }),
    h('p', { class: 'small muted', text: 'Built from this saved inspection only, so it works after the Mac is erased. Open the HTML file and use Print → Save as PDF for a PDF.' }),
    h('label', { class: 'inline' }, serial, ' Include serial number and hardware UUID'),
    h('label', { class: 'inline' }, evidence, ' Include raw command output'),
    h('button', { class: 'primary', onclick: () => {
      downloadText(`macaudit-report-${reportStamp()}.html`, reportHTML(s, opts()), 'text/html');
      toast('Report downloaded.');
    } }, 'Download HTML report'),
    h('button', { onclick: () => {
      downloadText(`macaudit-report-${reportStamp()}.json`, JSON.stringify(reportJSON(s, opts()), null, 1), 'application/json');
      toast('JSON report downloaded.');
    } }, 'Download JSON report'),
  );
}

function group(title, items, rowFor) {
  if (!items.length) return null;
  const c = counts(items);
  const open = c.UNKNOWN + c.NOT_TESTED;
  return h('section', { class: 'card' },
    h('h2', {}, title, h('span', { class: 'muted small counts', text: ` ${c.PASS}✓${c.WARNING ? ` ${c.WARNING}⚠` : ''}${c.FAIL ? ` ${c.FAIL}✗` : ''}${open ? ` ${open}?` : ''}` })),
    items.map(rowFor));
}

function renderSession(openId) {
  const s = current;
  const ev = evaluateSession(s);
  const wf = workflow(s, ev);
  const { assessment, facts, findings } = ev;
  const byArea = (areas) => findings.filter((f) => areas.includes(f.area));
  const manualById = Object.fromEntries(MANUAL_CHECKS.map((c) => [c.id, c]));
  const rowFor = (f) => (manualById[f.id] ? manualRow(manualById[f.id], f) : findingRow(f));

  const serial = s.identity && s.identity.serial_number;
  const env = facts ? facts.environment : null;

  app.replaceChildren(
    h('header', { class: 'top' },
      h('button', { class: 'link', onclick: renderHome }, '‹ All inspections'),
      h('h1', { text: s.label || s.session_id }),
      h('p', { class: 'muted small' }, `${s.session_id} · ${s.expected.label}`, s.practice ? h('span', { class: 'badge', text: 'practice' }) : null),
      serial ? h('p', { class: 'small' }, 'Serial: ', h('code', { text: showSerial ? serial : redactSerial(serial) }), ' ',
        h('button', { class: 'link small', onclick: () => { showSerial = !showSerial; renderSession(); } }, showSerial ? 'hide' : 'show')) : null,
      env ? h('p', { class: 'muted small', text: `macOS ${env.macos_version || '?'} (${env.macos_build || '?'}) · ${env.arch || '?'}` }) : null,
    ),
    h('section', { class: `card verdict ${verdictClass(assessment.verdict)}` },
      h('div', { class: 'vtitle', text: assessment.verdict }),
      assessment.because.length ? h('ul', { class: 'small' }, assessment.because.slice(0, 8).map((b) => h('li', {}, chip(b.result), ' ', b.name))) : null,
      assessment.because.length > 8 ? h('p', { class: 'small muted', text: `…and ${assessment.because.length - 8} more` }) : null,
    ),
    h('section', { class: `card backup ${hasUnexportedChanges(s) ? 'dirty' : ''}` },
      h('p', { text: hasUnexportedChanges(s) ? 'Changes not backed up yet. Export before restarting or erasing the Mac.' : 'Backup is up to date.' }),
      h('button', { class: hasUnexportedChanges(s) ? 'primary' : '', onclick: exportBackup }, 'Export backup'),
    ),
    h('section', { class: 'card steps' },
      h('ol', {},
        h('li', { class: wf.automated_tests }, 'Automated checks'),
        h('li', { class: wf.physical_inspection }, 'Physical inspection'),
        h('li', { class: wf.apple_diagnostics }, 'Apple Diagnostics'),
        h('li', { class: wf.ownership_verification }, 'Ownership (erase + setup)')),
    ),
    h('section', { class: 'card' },
      h('h2', { text: '1 · Automated checks' }),
      h('p', { class: 'small', text: 'On the Mac: run collector/macaudit.sh, open the address it prints on this device, then import the downloaded file.' }),
      h('button', { class: 'primary', onclick: importCollector }, s.collections.length ? 'Import another collector file' : 'Import collector file'),
      s.collections.length ? h('p', { class: 'muted small', text: `${s.collections.length} file(s) imported; newest results win.` }) : null,
    ),
    group('Specification', byArea(['Specification', 'Automated checks']), rowFor),
    group('Battery', byArea(['Battery']), rowFor),
    group('Storage', byArea(['Storage']), rowFor),
    group('Management', byArea(['Management']), rowFor),
    group('Thermal and stability', byArea(['Thermal', 'Stability']), rowFor),
    group('2 · Identity', byArea(['Identity']), rowFor),
    group('3 · Physical inspection', byArea(['Physical']), rowFor),
    group('4 · Apple Diagnostics', byArea(['Apple Diagnostics']), rowFor),
    group('5 · Ownership', byArea(['Ownership']), rowFor),
    reportCard(s),
    h('section', { class: 'card danger' },
      h('button', { class: 'small', onclick: async () => {
        if (!confirm('Delete this inspection from this device? Exported backups are not affected.')) return;
        await deleteSession(s.session_id);
        renderHome();
      } }, 'Delete from this device')),
  );

  if (openId) {
    const el = document.getElementById(`m-${openId}`);
    if (el) { el.open = true; el.scrollIntoView({ block: 'center' }); }
  }
}

// --- boot --------------------------------------------------------------------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
renderHome().catch((e) => { app.textContent = 'Could not open storage: ' + e.message; });
