import {
  legacyReviewPath,
  portalNativePdfSummary,
  reviewOutputCopy,
} from './review-output-copy.js';

export function escapePortalText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const portalPdfGuidance =
  portalNativePdfSummary + ' ' + reviewOutputCopy.manuscriptPdf.preserved;
const portalSourceGuidance =
  'Upload a LaTeX/BibTeX source ZIP for the legacy source review. From Overleaf, download the project’s source ZIP. Add supporting-paper PDFs on the project’s citation review page.';

/** Static external assets: private values are rendered only with textContent. */
export const projectPageHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RAi projects</title><link rel="stylesheet" href="/assets/citation-projects.css"><script defer src="/assets/citation-projects.js"></script></head>
<body><header><a href="/projects">RAi projects</a><div><span id="account">Loading account…</span> <button id="logout" type="button">Sign out</button></div></header>
<main><h1>Your citation projects</h1><p>${escapePortalText(legacyReviewPath)} ${escapePortalText(portalPdfGuidance)}</p><p id="message" role="status" aria-live="polite">Loading projects…</p>
<section aria-labelledby="upload-heading"><h2 id="upload-heading">Import a draft</h2><form id="upload"><label>PDF or source ZIP (up to 10 MiB)<input id="file" type="file" accept=".pdf,.zip,application/pdf,application/zip" required></label><p id="file-guidance" role="status" aria-live="polite">${escapePortalText(portalSourceGuidance)}</p><label>Destination<select id="target" required><option value="auto">Choose automatically</option><option value="">Choose a destination</option><option value="new">Create a new project</option></select></label><label>Project title (optional for a new project)<input id="title" maxlength="200" autocomplete="off"></label><button id="submit" type="submit">Import selected file</button><progress id="progress" value="0" max="100" hidden></progress><p id="upload-status" role="status" aria-live="polite"></p></form></section>
<section aria-labelledby="projects-heading"><h2 id="projects-heading">Owned projects</h2><ul id="projects"></ul><button id="more" type="button" hidden>Load more projects</button></section><section id="detail" hidden aria-labelledby="detail-heading"><h2 id="detail-heading">Project</h2><p id="project-identity"></p><form id="rename"><label>Project title<input id="rename-title" maxlength="200" required></label><button type="submit">Save title</button></form><button id="delete" type="button">Delete this project</button><h3>Draft versions and import status</h3><ul id="snapshots"></ul><p>Received means stored for processing. Ready means extraction finished; it does not mean citations have been reviewed. Open citation review to inspect the findings, source evidence and proposed corrections recorded by ChatGPT.</p></section></main></body></html>`;

export const projectPageStyle = `:root{font-family:system-ui,sans-serif;color:#182334;background:#f4f6fa;line-height:1.5}*{box-sizing:border-box}body{margin:0}header{padding:1rem 2rem;background:#122d4d;color:white;display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap}header a{color:white;font-weight:700}main{max-width:1000px;margin:2rem auto;padding:0 1rem}h1,h2,h3{line-height:1.2}section{background:white;border:1px solid #d9dfeb;border-radius:10px;padding:1.5rem;margin:1.5rem 0}form{display:grid;gap:1rem}label{display:grid;gap:.3rem}input,select,button{font:inherit;padding:.55rem;border:1px solid #8494aa;border-radius:5px}button{cursor:pointer;background:#eaf1fb;width:fit-content}button:disabled{cursor:wait;opacity:.65}a{color:#174f93}li{margin:.6rem 0;overflow-wrap:anywhere}progress{width:100%}#account,#project-identity{font-size:.85rem;overflow-wrap:anywhere}#delete{margin-top:1rem}#message{min-height:1.5em}[hidden]{display:none!important}:focus-visible{outline:3px solid #f4ba49;outline-offset:3px}`;

export const projectPageScript = String.raw`(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const pdfGuidance = ${JSON.stringify(portalPdfGuidance).replaceAll('<', '\\u003c')};
  const sourceGuidance = ${JSON.stringify(portalSourceGuidance).replaceAll('<', '\\u003c')};
  let csrf = '', projects = [], cursor, detail, busy = false, key = '', intent = '', polling = false, stopped = false;
  const pending = new Map();
  const retired = new Set();
  const stateLabels = {received:'Queued',processing:'Reading file',ready:'Text ready',partial:'Text ready with limits',blocked:'Needs input',failed:'Could not read'};
  function stateLabel(state) { return stateLabels[state] || 'Unknown status'; }
  const limitLabels = {PDF_TEXT_ONLY:'PDF text only; figures, equations, and layout may be incomplete.',SOURCE_LITERAL_ONLY:'Literal source text only; macros and included files are not compiled.'};
  function limitLabel(code) {
    if (/^SOURCE_UNLINKED_FILES:\d+$/.test(code)) return code.split(':')[1] + ' unlinked TeX/BibTeX files are preserved in the uploaded ZIP and excluded from this manuscript review.';
    return limitLabels[code] || 'Extraction limit: ' + code;
  }
  const path = location.pathname.split('/');
  const currentId = path.length === 3 && path[1] === 'projects' ? path[2] : undefined;
  function say(text) { el('message').textContent = text; }
  function failure(error) { say(error && error.message === 'UNAUTHORIZED' ? 'Your session expired. Sign in again using the RAi account link.' : 'The operation could not finish: ' + (error.message || 'REQUEST_FAILED')); }
  async function api(path, method = 'GET', body) {
    const response = await fetch(path, { method, credentials: 'same-origin', headers: { ...(body ? {'content-type':'application/json'} : {}), ...(method !== 'GET' ? {'x-csrf-token':csrf} : {}) }, ...(body ? {body:JSON.stringify(body)} : {}), signal:AbortSignal.timeout(15000) });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.code === 'string' && /^[A-Z_]+$/.test(result.code) ? result.code : 'REQUEST_FAILED');
    return result;
  }
  function element(tag, text) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; return node; }
  function renderProjects() {
    const selected = el('target').value;
    el('projects').replaceChildren();
    el('target').replaceChildren(new Option('Choose automatically', 'auto'), new Option('Choose a destination', ''), new Option('Create a new project', 'new'));
    for (const project of projects) {
      const link = element('a', project.title); link.href = '/projects/' + encodeURIComponent(project.id);
      const item = element('li'); item.append(link, element('span', ' — project revision ' + project.version)); el('projects').append(item);
      el('target').append(new Option(project.title, project.id));
    }
    if (detail && !projects.some(project => project.id === detail.project.id)) el('target').append(new Option(detail.project.title, detail.project.id));
    el('target').value = selected;
    el('more').hidden = !cursor;
    if (!projects.length) el('projects').append(element('li', 'Upload your first draft to create a project.'));
  }
  async function loadProjects(append = false) {
    const page = await api('/api/citation-projects?limit=100' + (append && cursor ? '&after=' + encodeURIComponent(cursor) : ''));
    projects = append ? projects.concat(page.projects) : page.projects; cursor = page.nextCursor; renderProjects();
  }
  async function loadDetail(id) {
    detail = await api('/api/citation-projects/' + encodeURIComponent(id));
    el('detail').hidden = false; el('detail-heading').textContent = detail.project.title; el('rename-title').value = detail.project.title;
    el('project-identity').textContent = 'Project version ' + detail.project.version;
    el('snapshots').replaceChildren();
    const active = detail.snapshots.find(snapshot => snapshot.id === detail.project.activeSnapshotId), pdf = active?.mediaType === 'application/pdf';
    const reviewLink = element('a', pdf ? 'Read PDF in ChatGPT' : 'Open citation review'); reviewLink.href = '/projects/' + encodeURIComponent(id) + '/review'; const reviewItem = element('li'); reviewItem.append(reviewLink);
    if (pdf) reviewItem.append(element('p', pdfGuidance));
    el('snapshots').append(reviewItem);
    for (const snapshot of detail.snapshots) {
      const item = element('li', snapshot.filename + ' — ' + stateLabel(snapshot.state) + (snapshot.id === detail.project.activeSnapshotId ? ' · current draft' : '') + (snapshot.limitations.length ? ' · ' + snapshot.limitations.map(limitLabel).join(' ') : ''));
      el('snapshots').append(item);
      if (snapshot.state === 'blocked' && snapshot.mediaType === 'application/zip' && snapshot.limitations.some(code => code.startsWith('SOURCE_SELECTION_LIMIT:'))) {
        item.append(element('p', 'This stored import reached the source limits in effect when it was prepared. To try the current source preparation, select the original ZIP again, choose Create a new project, and import. This project and its original versions are kept.'));
      }
      if ((snapshot.state === 'received' || snapshot.state === 'processing') && !retired.has(snapshot.importId)) pending.set(snapshot.importId, snapshot.projectId);
    }
    renderProjects();
  }
  function readFile(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onerror = () => reject(new Error('FILE_READ_FAILED')); reader.onabort = () => reject(new Error('FILE_READ_CANCELLED')); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.readAsDataURL(file); }); }
  function upload(body) { return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest(); request.open('POST', '/api/citation-projects/import'); request.timeout = 300000;
    request.setRequestHeader('content-type','application/json'); request.setRequestHeader('x-csrf-token',csrf);
    request.upload.onprogress = event => { if(event.lengthComputable) { const percent = Math.round(event.loaded / event.total * 100); el('progress').value = percent; el('upload-status').textContent = percent < 100 ? 'Uploading selected file… ' + percent + '% sent. Keep this page open; larger files can take a few minutes.' : 'Upload sent. Waiting for RAi to confirm it…'; } };
    request.upload.onload = () => { el('upload-status').textContent = 'Upload sent. Waiting for RAi to confirm it…'; };
    request.onerror = () => reject(new Error('UPLOAD_FAILED')); request.ontimeout = () => reject(new Error('UPLOAD_TIMEOUT')); request.onabort = () => reject(new Error('UPLOAD_CANCELLED'));
    request.onload = () => { try { const result = JSON.parse(request.responseText); if(request.status >= 200 && request.status < 300) resolve(result); else reject(new Error(typeof result.code === 'string' && /^[A-Z_]+$/.test(result.code) ? result.code : 'UPLOAD_FAILED')); } catch { reject(new Error('UPLOAD_FAILED')); } };
    request.send(JSON.stringify(body));
  }); }
  el('file').addEventListener('change', () => { key = ''; intent = ''; const file = el('file').files[0]; el('file-guidance').textContent = file && (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') ? pdfGuidance : sourceGuidance; });
  el('upload').addEventListener('submit', async event => {
    event.preventDefault(); if (busy) return;
    const file = el('file').files[0], target = el('target').value;
    if (!file || !target) { say('Select a file and an explicit destination.'); return; }
    if (!file.size || file.size > 10 * 1024 * 1024) { say('Select a nonempty PDF or ZIP no larger than 10 MiB.'); return; }
    const project = target === 'new' || target === 'auto' ? undefined : (detail && detail.project.id === target ? detail.project : projects.find(value => value.id === target));
    if (target !== 'new' && target !== 'auto' && !project) { say('Reload the destination project before importing.'); return; }
    const title = el('title').value.trim();
    const nextIntent = JSON.stringify([target,project && project.version,title]);
    if (!key || intent !== nextIntent) { key = crypto.randomUUID(); intent = nextIntent; }
    const input = { idempotencyKey:key, filename:file.name, ...(file.type ? {mediaType:file.type} : {}), ...(project ? {projectId:project.id,expectedVersion:project.version} : {...(target === 'new' ? {newProject:true} : {}),...(title ? {title} : {})}) };
    busy = true; el('submit').disabled = true; el('progress').hidden = false; el('progress').value = 0; el('upload-status').textContent = 'Uploading selected file…';
    try {
      const result = await upload({input,contentBase64:await readFile(file)});
      if (result.status === 'needs_target') { await loadProjects(); el('target').value = ''; say('Choose an existing project or Create a new project, then import again. No project was created.'); el('upload-status').textContent = 'Destination required: ' + result.reason; }
      else {
        el('upload-status').textContent = 'Import ' + result.status + ' · ' + stateLabel(result.receipt.state) + ' · Draft stored';
        if ((result.receipt.state === 'received' || result.receipt.state === 'processing') && !retired.has(result.receipt.id)) pending.set(result.receipt.id,result.project.id);
        key = ''; intent = ''; el('file').value = ''; history.replaceState(null, '', '/projects/' + encodeURIComponent(result.project.id));
        try {
          await loadProjects(); await loadDetail(result.project.id); el('target').value = result.project.id; say('Draft stored. Extraction status is shown below.');
        } catch {
          say('Draft stored. The project view could not refresh. Reload this page to see the saved import.');
        }
      }
    } catch(error) { failure(error); el('upload-status').textContent = error.message === 'UPLOAD_TIMEOUT' ? 'The connection timed out before RAi confirmed the upload. Your file is still selected. Retry with the same file and destination; RAi will reuse any upload it already completed.' : 'RAi did not confirm this upload. Your file is still selected. Retry with the same file and destination to avoid a duplicate.'; }
    finally { busy = false; el('submit').disabled = false; el('progress').hidden = true; }
  });
  el('rename').addEventListener('submit', async event => { event.preventDefault(); if(!detail) return; try { await api('/api/citation-projects/' + encodeURIComponent(detail.project.id), 'PATCH', {expectedVersion:detail.project.version,title:el('rename-title').value.trim()}); await loadDetail(detail.project.id); await loadProjects(); say('Project title saved.'); } catch(error) { failure(error); } });
  el('delete').addEventListener('click', async () => { if(!detail || !confirm('Delete this owned project and remove access to its draft versions?')) return; try { await api('/api/citation-projects/' + encodeURIComponent(detail.project.id), 'DELETE', {expectedVersion:detail.project.version}); location.assign('/projects'); } catch(error) { failure(error); } });
  el('more').addEventListener('click', () => { void loadProjects(true).catch(failure); });
  el('logout').addEventListener('click', async () => { try { const result=await api('/auth/logout','POST',{}); location.assign(result.redirect || '/auth/logged-out'); } catch(error) { failure(error); } });
  function stopUnauthorizedPolling(error) {
    if (!error || error.message !== 'UNAUTHORIZED') return false;
    stopped = true; pending.clear(); clearInterval(timer);
    say('Your session expired. Reload this page to sign in again.'); return true;
  }
  async function poll() {
    if (polling || stopped || !pending.size) return; polling = true;
    try {
      for (const [id,projectId] of Array.from(pending).slice(0,5)) {
        if (stopped) break;
        // Retried entries rejoin the tail, so five failures cannot starve later work.
        pending.delete(id);
        let receipt;
        try { receipt = await api('/api/citation-imports/' + encodeURIComponent(id)); }
        catch(error) {
          if (stopUnauthorizedPolling(error)) return;
          if (error && error.message === 'NOT_FOUND') {
            pending.delete(id); retired.add(id);
            say('An import is no longer available. Other import statuses will continue updating.');
          } else {
            pending.set(id,projectId);
            say('An import status could not refresh. It will retry while other imports continue.');
          }
          continue;
        }
        if (receipt.state === 'received' || receipt.state === 'processing') pending.set(id,projectId);
        else { pending.delete(id); retired.add(id); }
        el('upload-status').textContent = 'Import status · ' + stateLabel(receipt.state) + (receipt.errorCode ? ' · ' + receipt.errorCode : '');
        if (detail && detail.project.id === projectId) {
          try { await loadDetail(projectId); }
          catch(error) {
            if (stopUnauthorizedPolling(error)) return;
            say('Import status updated. The project view could not refresh. Reload this page to see the latest details.');
          }
        }
      }
    } finally { polling = false; }
  }
  const timer = setInterval(() => { void poll(); },2500);
  addEventListener('pagehide', () => { stopped = true; clearInterval(timer); });
  async function start() { const session = await api('/auth/session'); csrf = session.csrfToken; const account = await api('/api/citation-account'); el('account').textContent = 'Signed in to RAi'; await loadProjects(); if(currentId) { await loadDetail(currentId); el('target').value = currentId; } say('Choose a project or import a selected draft.'); }
  void start().catch(failure);
})();`;
