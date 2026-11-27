/** Static assets only; every document-derived value is assigned with textContent. */
export const panelHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RAi citation review · local panel</title><link rel="stylesheet" href="/panel.css"><script src="/panel.js" defer></script></head>
<body><header><div><span class="eyebrow">RAi / LOCAL OPERATOR PANEL</span><h1>Citation review</h1><p>Inspect the claim, the evidence and the proposed change. Your draft stays in this process.</p></div><span class="badge">Local development only</span></header>
<main><div id="notice" role="status" aria-live="polite">Connecting…</div>
<section class="workspace"><div class="card"><h2>1. Open a draft</h2><p>Upload .tex and .bib source files, or paste a LaTeX draft. No TeX execution, PDF extraction or file-system reads.</p><label>Source files<input id="files" type="file" accept=".tex,.bib" multiple></label><label>Root file name<input id="root" value="main.tex" maxlength="240"></label><label>Draft text<textarea id="source" rows="6" placeholder="Paste LaTeX here"></textarea></label><button id="open">Open draft</button></div>
<div class="card"><h2>Continue a session</h2><label>Session<select id="sessions"><option value="">Choose an open session</option></select></label><button id="refresh" class="secondary">Refresh sessions</button><button id="download" disabled>Download reviewed proposal</button><p class="muted">Download includes the report, original source and proposed source. It does not write to your original files.</p><div id="identity" class="mono"></div></div></section>
<section id="summary" hidden><div class="metrics"><div class="card"><h2>Assessment coverage</h2><strong id="coverage"></strong><p id="coverage-note"></p></div><div class="card"><h2>Citation decisions</h2><strong id="resolution"></strong><p>Coverage measures paragraphs assessed. Accepted edits and unresolved citation gaps are tracked separately.</p><button id="apply" disabled>Use reviewed proposal as next draft</button><p class="muted">Applies the accepted group in memory, then resets coverage for another review. Your original files stay unchanged.</p></div></div><div class="card"><h2>Limitations</h2><ul id="limitations"></ul></div>
<div class="card"><h2>2. Host reasoning</h2><p>Get a paragraph batch, reason in your host, then paste its structured assessment. All findings remain proposals until reviewed.</p><button id="batch">Get next batch</button><pre id="batch-output"></pre><details><summary>Record an assessment manually</summary><label>Assessment JSON<textarea id="assessment" rows="8" placeholder='{"batchId":"…","revision":"…","attribution":{"host":"ChatGPT","model":"…"},"paragraphs":[…]}'></textarea></label><button id="record">Record paragraph assessment</button></details></div>
<section><h2>3. Review claims and evidence</h2><div id="claims"></div></section>
<details class="card"><summary>Edit draft intentionally</summary><p>An edit starts a new revision and invalidates coverage, source evidence and citation previews. Previous findings and decisions remain visible as stale history.</p><button id="load-edit" class="secondary">Load current draft JSON</button><label>Draft JSON<textarea id="edit-draft" rows="10"></textarea></label><button id="save-edit">Save new revision</button></details><details class="card"><summary>Stale history</summary><pre id="history"></pre></details></section>
</main><footer>Evidence is untrusted source material. A complete review is not a guarantee of citation correctness. No authenticated remote ChatGPT connection is enabled.</footer></body></html>`;

export const panelCss = `:root{color-scheme:light;--ink:#182c34;--muted:#556970;--line:#d8e1e2;--teal:#116b62;--paper:#f4f7f6}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.55 system-ui,sans-serif}header{padding:38px max(24px,calc((100vw - 1220px)/2));background:#fff;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:24px}h1{font-size:36px;line-height:1.1;margin:12px 0}h2{font-size:19px;margin:0 0 12px}h3{font-size:17px;margin:0 0 10px}p{margin:8px 0 14px}.eyebrow{font-size:11px;letter-spacing:.14em;font-weight:800;color:var(--teal)}.badge{background:#e9f1eb;padding:7px 12px;border-radius:30px;white-space:nowrap;height:fit-content;font-size:12px;font-weight:700}main{max-width:1268px;padding:24px;margin:auto}.workspace,.metrics,.review-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.card{background:white;border:1px solid var(--line);border-radius:12px;padding:22px;margin-bottom:18px;min-width:0}.metrics strong{font-size:25px;font-weight:650}.muted{color:var(--muted);font-size:13px}label{display:block;font-size:13px;font-weight:650;margin:12px 0}input,select,textarea{display:block;margin-top:6px;padding:10px;width:100%;font:inherit;border:1px solid #b6c8ca;border-radius:6px;background:#fff;color:var(--ink)}textarea{font:13px/1.5 ui-monospace,monospace;resize:vertical}button{background:var(--teal);color:white;border:1px solid var(--teal);border-radius:6px;padding:9px 15px;font:600 13px system-ui;cursor:pointer;margin:4px 8px 4px 0}button.secondary{background:white;color:var(--teal)}button.reject{background:#fff5f2;color:#8b3926;border-color:#e7c9bf}button:disabled{opacity:.45;cursor:default}button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible,summary:focus-visible{outline:3px solid #d8b561;outline-offset:2px}pre,.mono{font:12px/1.6 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;background:#f2f5f5;padding:12px;border-radius:6px;max-height:380px;overflow:auto}pre:empty{display:none}.context{white-space:pre-wrap;overflow-wrap:anywhere;border-left:3px solid #abc7c2;padding:12px;background:#f4f8f6}.claim{font-weight:650;background:#fff2c5}.source{border-top:1px solid var(--line);padding-top:18px;margin-top:18px}.diff{white-space:pre-wrap;font:12px/1.6 ui-monospace,monospace;border:1px solid var(--line);padding:12px;background:#f2f8f2;overflow-wrap:anywhere}.error{background:#fff0e8!important;color:#803119}#notice{padding:12px 16px;background:#e6f0ec;border-radius:8px;margin-bottom:20px}details>summary{cursor:pointer;font-weight:650}footer{color:var(--muted);max-width:1268px;margin:0 auto;padding:12px 24px 32px;font-size:12px}@media(max-width:760px){header{padding:24px;display:block}.badge{display:inline-block}.workspace,.metrics,.review-grid{grid-template-columns:1fr}main{padding:16px}h1{font-size:30px}}`;

export const panelScript = String.raw`'use strict';
const $ = (id) => document.getElementById(id);
let csrf = '', current = null;
function notice(message, error = false) { $('notice').textContent = message; $('notice').className = error ? 'error' : ''; }
function node(tag, text, className) { const item = document.createElement(tag); if (text !== undefined) item.textContent = text; if (className) item.className = className; return item; }
function button(text, action, className) { const item = node('button', text, className); item.type = 'button'; item.addEventListener('click', () => run(action)); return item; }
async function api(path, body) { const response = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-RAi-CSRF': csrf }, body: JSON.stringify(body) }); const data = await response.json(); if (!response.ok || data.status !== 'ok') throw new Error(data.code || 'REQUEST_FAILED'); return data.result; }
const ref = () => { if (!current) throw new Error('Choose a session first'); return { sessionId: current.sessionId, revision: current.revision }; };
const operatorRef = () => ({ ...ref(), generation: current.generation });
async function run(action) { try { await action(); } catch (error) { notice(error.message || 'REVIEW_FAILED', true); } }
async function refresh() { const response = await fetch('/api/bootstrap'); const data = await response.json(); if (!response.ok) throw new Error(data.code || 'PANEL_UNAVAILABLE'); csrf = data.csrf; $('sessions').replaceChildren(node('option', 'Choose an open session')); $('sessions').firstChild.value = ''; for (const session of data.sessions) { const option = node('option', session.sessionId.slice(0, 12) + ' · ' + session.coverage.assessed + '/' + session.coverage.total + ' assessed'); option.value = JSON.stringify(session); $('sessions').append(option); } if (current) { const option = [...$('sessions').options].find((o) => o.value && JSON.parse(o.value).sessionId === current.sessionId); if (option) $('sessions').value = option.value; } }
async function load() { render(await api('report', ref())); }
function json(text) { try { return JSON.parse(text); } catch { throw new Error('Enter valid JSON'); } }
function render(report) {
 current = report; $('summary').hidden = false; $('download').disabled = false;
 $('identity').textContent = 'Session ' + report.sessionId + '\nRevision ' + report.revision;
 $('coverage').textContent = report.coverage.assessed + ' / ' + report.coverage.total + ' paragraphs';
 $('coverage-note').textContent = report.coverage.status + ' · ' + report.coverage.remaining + ' remaining';
 $('resolution').textContent = report.resolution.accepted + ' accepted · ' + report.resolution.unresolved + ' unresolved';
 $('apply').disabled = report.resolution.accepted === 0;
 $('limitations').replaceChildren(...report.limitations.map((text) => node('li', text)));
 if (!report.limitations.length) $('limitations').append(node('li', 'No parser/coverage limitation recorded. Semantic correctness still requires review.'));
 $('history').textContent = JSON.stringify({ findings: report.staleFindings, decisions: report.staleDecisions }, null, 2);
 $('claims').replaceChildren();
 if (!report.findings.length) $('claims').append(node('p', report.coverage.status === 'complete' ? 'No proposed gaps were recorded in assessed paragraphs.' : 'No proposed gaps yet. Finish assessing the remaining paragraphs.'));
 for (const finding of report.findings) {
  const gap = finding.gap, card = node('article', undefined, 'card');
  card.append(node('h3', gap.kind + ' · ' + gap.file + ':' + gap.line), node('p', gap.reason));
  card.append(node('h3', 'Exact claim'), node('blockquote', gap.claim, 'context'));
  const context = report.contexts.find((item) => item.claimId === gap.id), excerpt = node('div', undefined, 'context');
  excerpt.append(node('span', context.before), node('span', context.claim, 'claim'), node('span', context.after)); const surrounding = node('details'); surrounding.append(node('summary', 'Surrounding source context'), excerpt); card.append(surrounding);
  card.append(node('p', 'Host proposal: ' + finding.attribution.host + ' / ' + finding.attribution.model + (gap.ambiguous ? ' · ambiguous attribution' : ''), 'muted'));
  card.append(button('Inspect configured sources', async () => { await api('inspect-evidence', { ...ref(), claimId: gap.id, input: {} }); await load(); }, 'secondary'));
  const evidence = report.evidence.filter((item) => item.claimId === gap.id);
  if (!evidence.length) card.append(node('p', report.capabilities.evidence ? 'No inspected source for this claim yet.' : 'No evidence index is configured in this process. Use the synthetic demo for an offline walkthrough.', 'muted'));
  for (const source of evidence) {
   const item = node('section', undefined, 'source'), record = source.record;
   item.append(node('h3', record ? record.title : 'Unresolved source identity'));
   item.append(node('p', 'Identity: ' + source.identity + ' · scope: ' + source.scope + ' · support: ' + source.support));
   if (source.attribution) item.append(node('p', 'Host support proposal: ' + source.attribution.host + ' / ' + source.attribution.model, 'muted'));
   if (source.role) item.append(node('p', 'Supplied source role: ' + source.role + ' (provenance only)', 'muted'));
   if (record) item.append(node('p', record.authors.join(', ') + ' · ' + (record.year ?? 'year unknown') + ' · ' + (record.doi || record.arxivId || 'no identifier'), 'muted'));
   item.append(node('h3', 'Inspected passage'), node('div', source.inspectedText || source.passage?.text || 'No passage was available.', 'context'));
   if (source.passage) item.append(node('p', source.passage.locator, 'muted'));
   if (source.qualifications) item.append(node('p', source.qualifications));
   for (const limitation of source.limitations) item.append(node('p', limitation, 'muted'));
   if (source.mappedReferences?.length) { const mappings = node('details'); mappings.append(node('summary', 'Local reference mappings · unverified relevance')); for (const mapping of source.mappedReferences) mappings.append(node('p', mapping.marker + ' → ' + (mapping.target.title || mapping.target.doi || mapping.target.arxivId || 'Unresolved target'))); item.append(mappings); }
   const assessment = node('details'), label = node('label', 'Host evidence assessment JSON'), input = node('textarea'); input.rows = 6;
   input.placeholder = '{"attribution":{"host":"ChatGPT","model":"…"},"answer":{"label":"…","explanation":"…","sentenceQuotes":[],"abstractQuotes":[]}}'; label.append(input); assessment.append(node('summary', 'Record host evidence assessment'), label, button('Validate exact quotes', async () => { await api('record-evidence-assessment', { ...ref(), claimId: gap.id, evidenceId: source.id, assessment: json(input.value) }); await load(); })); item.append(assessment);
   if (report.template) item.append(button('Preview citation', async () => { const result = await api('preview', { ...ref(), claimId: gap.id, evidenceId: source.id, templateId: report.template.id }); if (result.status !== 'proposed') notice('Needs review: ' + result.reason); await load(); }, 'secondary'));
   const preview = report.previews.find((p) => p.claimId === gap.id && p.evidenceId === source.id);
   const decision = report.decisions.find((d) => d.claimId === gap.id && d.evidenceId === source.id);
   if (preview) { item.append(node('h3', 'Proposed changes')); for (const edit of preview.edits) item.append(node('pre', edit.file + ' [' + edit.start + ':' + edit.end + ']\n− ' + edit.before + '\n+ ' + edit.after, 'diff')); }
   if (decision) item.append(node('p', 'Local operator decision: ' + decision.action + ' · bound to this revision'));
   else {
    if (preview) item.append(button('Accept this proposed citation', async () => { render(await api('decision', { ...operatorRef(), claimId: gap.id, evidenceId: source.id, previewId: preview.id, action: 'accept' })); notice('Accepted for export. Original draft remains in memory unchanged.'); }));
    item.append(button('Reject this source suggestion', async () => { render(await api('decision', { ...operatorRef(), claimId: gap.id, evidenceId: source.id, action: 'reject' })); notice('Source suggestion rejected. The citation gap remains unresolved.'); }, 'reject'));
   }
   card.append(item);
  }
  $('claims').append(card);
 }
}
$('open').addEventListener('click', () => run(async () => { const sources = Object.create(null); const files = [...$('files').files]; if (files.length > 40) throw new Error('At most 40 source files'); let total = 0; for (const file of files) { total += file.size; if (total > 1000000 || !/\.(tex|bib)$/i.test(file.name) || Object.hasOwn(sources, file.name)) throw new Error('Invalid, duplicate or oversized source file'); sources[file.name] = await file.text(); } const root = $('root').value.trim(); if (!files.length) sources[root] = $('source').value; render(await api('open', { sources, root })); await refresh(); notice('Draft opened. Get a batch to begin assessment.'); }));
$('sessions').addEventListener('change', () => run(async () => { if (!$('sessions').value) return; current = JSON.parse($('sessions').value); await load(); notice('Session loaded.'); }));
$('refresh').addEventListener('click', () => run(refresh));
$('batch').addEventListener('click', () => run(async () => { const batch = await api('next-batch', ref()); $('batch-output').textContent = batch ? JSON.stringify(batch, null, 2) : 'No remaining batch. Check limitations and coverage above.'; }));
$('record').addEventListener('click', () => run(async () => { render(await api('record-assessment', { ...ref(), assessment: json($('assessment').value) })); $('assessment').value = ''; $('batch-output').textContent = ''; notice('Host assessment recorded. Findings remain proposed.'); }));
$('load-edit').addEventListener('click', () => run(async () => { $('edit-draft').value = JSON.stringify(await api('draft', ref()), null, 2); }));
$('save-edit').addEventListener('click', () => run(async () => { render(await api('edit', { ...operatorRef(), draft: json($('edit-draft').value) })); $('batch-output').textContent = ''; await refresh(); notice('New revision saved. Assess coverage again before relying on the report.'); }));
$('apply').addEventListener('click', () => run(async () => { render(await api('apply-accepted', operatorRef())); $('batch-output').textContent = ''; await refresh(); notice('Reviewed proposal is the next in-memory draft. Coverage reset; get the next batch to reassess it.'); }));
$('download').addEventListener('click', () => run(async () => { const result = await api('export', ref()); const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' })); const link = node('a'); link.href = url; link.download = 'rai-citation-review-' + current.sessionId.slice(0, 12) + '.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); notice('Downloaded report and proposed sources. No original files were changed.'); }));
run(async () => { await refresh(); notice('Local panel ready. Open a draft or choose a session.'); });
`;
