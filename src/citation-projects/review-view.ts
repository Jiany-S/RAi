import {
  legacyReviewPath,
  portalNativePdfSummary,
  reviewOutputCopy,
} from './review-output-copy.js';
import { escapePortalText } from './view.js';
import {
  paperSectionHtml,
  sectionPickerHtml,
} from './supporting-papers-view.js';
/** No private value is interpolated into HTML. All review text is rendered through textContent. */
export const reviewPageHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Citation review · RAi</title><link rel="stylesheet" href="/assets/citation-review.css"><script defer src="/assets/citation-review.js"></script><script defer src="/assets/citation-papers.js"></script></head>
<body><header><a href="/projects">RAi <span>Citation review</span></a><a href="/projects">Your projects</a></header>
<main><p class="eyebrow">YOUR MANUSCRIPT</p><h1 id="title">Citation review</h1><p id="draft">Loading your project…</p><p>${escapePortalText(legacyReviewPath)}</p>
<section id="pdf-guidance" hidden aria-labelledby="pdf-guidance-heading"><h2 id="pdf-guidance-heading">Manuscript PDF review in ChatGPT</h2><p>${escapePortalText(portalNativePdfSummary)} ${escapePortalText(reviewOutputCopy.manuscriptPdf.preserved)} ${escapePortalText(reviewOutputCopy.manuscriptPdf.limits)}</p><p>For a legacy source review here, upload the manuscript’s LaTeX/BibTeX source ZIP. From Overleaf, download the project’s source ZIP.</p><a id="upload-source" href="/projects">Upload a source ZIP to this project</a></section>
<p id="status" role="status" aria-live="polite">Loading review…</p>
<div class="actions"><a id="manage-supporting-papers" href="#papers-heading" aria-controls="paper-management" aria-expanded="false" hidden>Manage supporting papers</a></div>
<section aria-labelledby="progress-heading"><div class="section-top"><h2 id="progress-heading">Review progress</h2><label>Review run <select id="runs"><option value="">No active run</option></select></label></div><progress id="progress" value="0" max="1" aria-label="Text inspected"></progress><p id="coverage">Use the copied request in ChatGPT to start a legacy source review.</p><p class="note">Paragraphs assessed, evidence support and resolved findings are separate. A complete sweep does not certify correct citations or complete literature coverage.</p><div class="actions"><button id="save" type="button" disabled>Save review</button><button id="download" type="button" disabled>Download guidance JSON</button><button id="source-download" type="button" disabled>Download accepted source changes</button></div><p class="note">The ZIP contains only changed TeX and BibTeX copies. Inspect the files and apply them to a copy of this draft.</p></section>
<section aria-labelledby="findings-heading"><h2 id="findings-heading">Citation findings</h2><div id="findings"><p>No findings loaded.</p></div><div class="actions"><button id="previous" type="button" hidden>Previous findings</button><button id="more" type="button" hidden>Next findings</button></div></section>
<section id="cited-section" hidden aria-labelledby="cited-heading"><h2 id="cited-heading">Existing citation support</h2><p id="cited-coverage"></p><div id="cited-findings"></div><button id="cited-more" type="button" hidden>Read more citation assessments</button></section>
<details><summary>Review scope and extraction limits</summary><p id="scope"></p><ul id="limits"></ul><button id="warnings" type="button" disabled>Read extraction warnings</button></details>
<fieldset id="selection" hidden><legend>Review a section</legend>${sectionPickerHtml}</fieldset>
<div class="actions"><button id="copy-review" type="button">Copy ChatGPT review request</button><a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT</a><button id="copy-baseline" type="button">Copy comparison prompt</button><button id="refresh" type="button">Refresh results</button></div><p class="note">In ChatGPT, enable your connected RAi app and paste the request in a new chat. Use the same sign-in account as this portal. If RAi asks you to reconnect, reconnect in ChatGPT, then retry this request. A working portal sign-in does not establish the ChatGPT connection.</p>
${paperSectionHtml}
<section aria-labelledby="saved-heading"><h2 id="saved-heading">Legacy saved reports</h2><p class="note">Saved reports and researcher decisions survive restart. An active review does not: ask ChatGPT to start a fresh run from the saved manuscript. Changed manuscripts or supporting papers invalidate older suggestions.</p><ul id="saved"></ul></section>
<details><summary>How to compare against ordinary ChatGPT</summary><p>Use the same original manuscript file in two new chats, select the same visible model and record its settings. In the first chat leave RAi disabled and use the comparison prompt. In the second enable RAi and use the review prompt. Keep the first complete outputs, unavailable evidence and failures. Different file processing or source access remains a comparison limitation; this is a practical pilot, not the controlled API benchmark.</p></details>
<p class="note">RAi stores proposals. Only this signed-in browser channel records your decisions; model tools cannot accept them. Downloads do not change your original manuscript.</p></main></body></html>`;

export const reviewPageStyle = `:root{font-family:system-ui,sans-serif;color:#152b36;background:#f6f8f8;line-height:1.55}*{box-sizing:border-box}body{margin:0}header{background:#132f3b;padding:1.1rem 2rem;display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap}header a{color:white;text-decoration:none;font-weight:700}header span{font-weight:400;color:#bdd4d8;margin-left:.6rem}main{max-width:1080px;padding:2rem 1.25rem 4rem;margin:auto}.eyebrow{color:#526b73;font-size:.75rem;letter-spacing:.15em;margin-bottom:.25rem}h1{font-size:2rem;margin:.25rem 0}h2{font-size:1.2rem;margin-top:0}h3{font-size:1.05rem}.actions,.section-top{display:flex;gap:.65rem;flex-wrap:wrap;align-items:center}.section-top{justify-content:space-between}section{background:white;border:1px solid #dbe4e4;border-radius:12px;padding:1.5rem;margin-top:1.4rem}.note{font-size:.9rem;color:#536971}button,select{font:inherit;border:1px solid #9bafb5;background:#fff;color:#173f4d;border-radius:6px;padding:.55rem .8rem}button{cursor:pointer}button:hover:enabled{background:#eaf2f2}button:disabled{opacity:.5;cursor:default}button.accept{background:#176b61;color:#fff;border-color:#176b61}button.accept:hover:enabled{background:#12564e}button.reject{color:#8f3b35}label{font-size:.85rem}progress{width:100%;height:12px;accent-color:#176b61}#status{min-height:1.5rem;color:#315b68}.finding{padding:1.25rem 0;border-top:1px solid #dbe4e4}.finding:first-child{border-top:0}.claim{font-size:1.05rem;border-left:3px solid #4d9692;padding-left:1rem;margin:1rem 0;white-space:pre-wrap}.tag{display:inline-block;background:#eaf2f2;padding:.15rem .5rem;border-radius:4px;font-size:.8rem;margin-right:.4rem}.source{background:#f6f8f8;border-radius:6px;padding:1rem;margin:.8rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:.9rem;max-height:32rem;overflow:auto;padding:.8rem;background:#edf2f3}summary{cursor:pointer}li{margin:.6rem 0}#draft,#papers{overflow-wrap:anywhere}#papers-heading{scroll-margin-top:1rem}#paper-upload :is(input,select,textarea){max-width:100%}[hidden]{display:none!important}:focus-visible{outline:3px solid #d99e30;outline-offset:3px}@media(max-width:600px){section{padding:1rem}header{padding:1rem}h1{font-size:1.6rem}}`;

export const reviewPageScript = String.raw`(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const projectId = location.pathname.split('/')[2];
  if (!/^[a-f0-9-]{36}$/.test(projectId || '')) return;
  const base = '/api/citation-projects/' + encodeURIComponent(projectId) + '/reviews';
  const query = new URLSearchParams(location.search);
  let csrf = '', manifest, ref, nextOffset = null, offset = 0, previousOffsets = [], warningOffset = 0, warningsHash = '', busy = false, stopped = false, citedOffset = 0;
  let evidencePanels = new Map(), viewRequest = 0, displayedGeneration;
  const preferred = query.get('reviewId'), preferredRevision = query.get('revision');
  const node = (tag, text, cls) => { const n = document.createElement(tag); if(text !== undefined) n.textContent = text; if(cls) n.className = cls; return n; };
  const say = text => { el('status').textContent = text; };
  const errors = {OWNED_REVIEW_STALE:'The manuscript or supporting papers changed. Start a fresh review of the current version.', OWNED_REVIEW_NOT_FOUND:'This active review expired or the server restarted. Open a saved report or start a fresh review.', OWNED_REVIEW_BUSY:'The review is updating. Refresh shortly.', REVIEW_PAGE_TOO_SMALL:'This finding is too large to display as one evidence group. The review remains unresolved.', REVIEW_NO_ACCEPTED_EDITS:'Accept a correction to download changed source copies.', REVIEW_SOURCE_DOWNLOAD_UNAVAILABLE:'These source copies could not be validated or packaged. Start a fresh review of the current manuscript for compatible corrections. Saved guidance remains available.', REVIEW_STORAGE_LIMIT:'Saved-review storage is full or this report exceeds the limit. Download the current guidance before leaving.', REVIEW_STORAGE_UNAVAILABLE:'The review could not be saved. Try Save review again or download the current guidance.', UNAUTHORIZED:'Your session expired. Reload this page to sign in again.'};
  const invalidated = new Set(['UNAUTHORIZED','OWNED_REVIEW_STALE','OWNED_REVIEW_NOT_FOUND','NOT_FOUND']);
  const evidenceChanged = 'Source evidence changed. Refresh results to inspect the current sources.';
  const updating = 'Review findings update here while ChatGPT works.';
  const sameReview = (a,b) => a && b && a.reviewId===b.reviewId && a.revision===b.revision;
  function clearCited() {
    const findings=el('cited-findings');
    findings.replaceChildren(); delete findings.dataset.signature;
    el('cited-coverage').replaceChildren(); el('cited-section').hidden=true;
    citedOffset=0; el('cited-more').hidden=true;
  }
  function clearView() {
    viewRequest++; displayedGeneration=undefined; evidencePanels.clear();
    const findings=el('findings');
    findings.replaceChildren(); delete findings.dataset.signature; delete findings.dataset.evidenceNeeded;
    offset=0; nextOffset=null; previousOffsets=[]; warningOffset=0; warningsHash='';
    el('more').hidden=true; el('previous').hidden=true;
    el('warnings').disabled=true; el('limits').replaceChildren();
    el('coverage').textContent=''; el('scope').textContent=''; el('progress').value=0;
    clearCited();
  }
  function failure(error) {
    say(errors[error.message] || 'The operation could not finish: ' + error.message);
    if(invalidated.has(error.message)) {
      ref=undefined; clearView(); el('runs').value='';
      el('save').disabled=true; el('download').disabled=true; el('source-download').disabled=true;
      if(error.message==='UNAUTHORIZED') { stopped=true; csrf=''; manifest=undefined; el('runs').replaceChildren(); el('saved').replaceChildren(); }
    }
  }
  async function api(path, method = 'GET', body, binary = false) {
    const response = await fetch(path,{method,credentials:'same-origin',headers:{...(body ? {'content-type':'application/json'} : {}),...(method !== 'GET' ? {'x-csrf-token':csrf} : {})},...(body ? {body:JSON.stringify(body)} : {}),signal:AbortSignal.timeout(20000)});
    if(binary && response.ok && response.headers.get('content-type')==='application/zip') return response.blob();
    const value = await response.json();
    if(!response.ok) throw new Error(typeof value.code === 'string' && /^[A-Z_-]+$/i.test(value.code) ? value.code : 'REQUEST_FAILED');
    return value;
  }
  function download(value, name) { const blob=value instanceof Blob ? value : new Blob([JSON.stringify(value,null,2)],{type:'application/json'}); const url=URL.createObjectURL(blob); const link=node('a'); link.href=url; link.download=name; link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); }
  async function copy(text) { try { await navigator.clipboard.writeText(text); say('Prompt copied. Paste it in a new ChatGPT conversation.'); } catch { say(text); } }
  function prompt(useRai) {
    const objective='Review this manuscript for missing citations, incorrect references, unsupported or overstated claims, and indirect attribution. Preserve the authors’ own results, common knowledge, justified synthesis, continuing attribution and legitimate secondary citations. Use nearby text for context. For each concern give its exact location, reason, source identity, inspected passage and scope, and a suggested correction. Keep materially unsupported clauses and unavailable evidence unresolved. An example can support existence but cannot establish prevalence or a guarantee. Do not invent references.';
    const active=manifest.snapshots.find(s=>s.id===manifest.project.activeSnapshotId);
    if(useRai && active && active.mediaType==='application/pdf') return 'Use RAi to read the prepared PDF pages for project '+projectId+' (snapshot '+manifest.project.activeSnapshotId+'). Explain that this request uses the prepared portal pages for guidance and its findings will not update the RAi platform’s legacy source-review page. For tracked findings, decisions and source export, the researcher needs to upload the manuscript’s LaTeX/BibTeX source ZIP. Follow the text tool continuation fields and report exactly which pages/text you inspected. '+objective+' Give read-only page/quote guidance in this chat. The source-ZIP review, correction and coverage tools do not support this PDF; do not invent TeX locations, tracked coverage or full-text source verification.';
    let scope='', selection='';
    if(active && active.mediaType==='application/zip') {
      const file=el('selection-file').value.trim(), first=el('selection-start').value, last=el('selection-end').value;
      if(file || first || last) {
        const startLine=Number(first),endLine=Number(last);
        if(!/\.tex$/i.test(file)||!Number.isSafeInteger(startLine)||!Number.isSafeInteger(endLine)||startLine<1||endLine<startLine||endLine-startLine>=200) {
          say('Enter a TeX path and a valid inclusive range of up to 200 lines.'); return;
        }
        selection=JSON.stringify({file,startLine,endLine});
        scope=' The selected scope is '+selection+'. Review and propose changes within that range only. Use surrounding text for context and report outside-scope coverage separately.';
      }
    }
    return useRai ? 'Use RAi to review my project ' + projectId + ' (active snapshot ' + manifest.project.activeSnapshotId + '). ' + objective + scope + (selection ? ' Pass this exact selection to rai_project_review_open.' : '') + ' Pass sourceGeneration '+(manifest.sourceGeneration??0)+' to rai_project_review_open. Assess every issued paragraph explicitly, inspect evidence before proposing additions, preview supported corrections and return the authenticated review link. Researcher decisions stay in the RAi page.' : objective + scope + ' Use the identical original manuscript and permitted sources uploaded to this chat. State which text and sources you could actually inspect. For fully supported proposals, give the exact TeX edits and matching BibTeX entries.';
  }
  function renderSaved() {
    el('saved').replaceChildren();
    for(const saved of manifest.saved) {
      const item=node('li',new Date(saved.savedAt).toLocaleString() + (saved.current ? ' · saved guidance' : ' · manuscript or supporting papers changed; suggestions invalidated'));
      const button=node('button','Download saved report'); button.type='button'; button.disabled=!saved.current;
      button.onclick=async()=>{try{download(await api(base+'/saved/'+saved.reviewId),'rai-saved-review.json');}catch(error){failure(error);}};
      item.append(' ',button);
      if(saved.current && saved.sourceDownloadAvailable){
        const source=node('button','Download saved accepted source changes'); source.type='button';
        source.onclick=async()=>{try{download(await api(base+'/saved-source-download','POST',{reviewId:saved.reviewId,revision:saved.revision},true),'rai-accepted-source-changes.zip');}catch(error){failure(error);}};
        item.append(' ',source);
      }
      el('saved').append(item);
    }
    if(!manifest.saved.length) el('saved').append(node('li','No saved reviews yet.'));
  }
  async function loadManifest() {
    const request=viewRequest;
    const value=await api(base);
    if(stopped || viewRequest!==request) return false;
    const snapshotChanged=manifest && (manifest.project.activeSnapshotId!==value.project.activeSnapshotId || (manifest.sourceGeneration??0)!==(value.sourceGeneration??0));
    manifest=value;
    el('title').textContent=value.project.title;
    const active=value.snapshots.find(s=>s.id===value.project.activeSnapshotId);
    const pdf=active?.mediaType==='application/pdf';
    el('pdf-guidance').hidden=!pdf;
    el('upload-source').href='/projects/'+encodeURIComponent(projectId)+'#upload-heading';
    el('copy-review').textContent=pdf?'Copy PDF reading request':'Copy ChatGPT review request';
    el('selection').hidden=active?.mediaType!=='application/zip';
    el('draft').textContent=(active ? active.filename+' · '+active.state : 'No active manuscript')+' · Project revision '+value.project.version;
    const select=el('runs');
    const choices=value.active.map(run=>[run.reviewId,(run.selectedCoverage ? run.selectedCoverage.file+' '+run.selectedCoverage.startLine+'–'+run.selectedCoverage.endLine : 'Project review')+' · '+run.coverage.assessed+'/'+run.coverage.total+' paragraphs']);
    const signature=JSON.stringify(choices);
    if(select.dataset.signature!==signature) {
      select.dataset.signature=signature;
      select.replaceChildren(new Option('Choose a review run',''),...choices.map(([id,label])=>new Option(label,id)));
    }
    const run=value.active.find(r=>sameReview(r,ref)) || value.active.find(r=>r.reviewId===preferred && (!preferredRevision || preferredRevision===r.revision)) || value.active[0];
    if(snapshotChanged || !sameReview(run,ref)) clearView();
    ref=run ? {reviewId:run.reviewId,revision:run.revision} : undefined;
    el('runs').value=run ? run.reviewId : '';
    el('save').disabled=!ref; el('download').disabled=!ref; el('source-download').disabled=!run?.resolution.accepted; renderSaved();
    if(!ref) { el('findings').replaceChildren(node('p',active && active.mediaType==='application/pdf'?'PDF text can be read in ChatGPT. For a saved native review, upload your manuscript PDF in ChatGPT’s RAi app.':'Ask ChatGPT with RAi enabled to review this project using the copied request. Findings from that legacy source review will appear here.')); el('coverage').textContent='No active structured review. Saved guidance remains available below.'; el('scope').textContent=''; el('progress').value=0; }
    return true;
  }
  function renderFinding(item, report, previousPanels) {
    const f=item.finding, block=node('article',undefined,'finding');
    block.append(node('span',f.gap.kind || 'Citation concern','tag'),node('span',(item.context && item.context.file || f.gap.file)+' · line '+f.gap.line,'note'),node('p',f.gap.claim,'claim'),node('p',f.gap.reason));
    if(item.context) { const nearby=node('details'); nearby.append(node('summary','Read nearby source text'),node('p',item.context.before),node('mark',item.context.claim),node('p',item.context.after)); block.append(nearby); }
    const evidenceList=node('div'); block.append(evidenceList);
    if(item.evidenceCount) {
      const snapshot=report.source.snapshotId;
      const key=JSON.stringify([snapshot,report.reviewId,report.revision,report.generation,f.gap.id,item.evidenceHash]);
      const panel=previousPanels.get(key) || {items:[],offset:0,loading:false,details:new Map()};
      evidencePanels.set(key,panel);
      const current=()=>sameReview(report,ref) && evidencePanels.get(key)===panel;
      const load=node('button'); load.type='button';
      const updateButton=()=>{
        load.disabled=panel.loading || panel.offset===null;
        load.textContent=panel.offset===null?'All source evidence displayed':panel.offset===0?'Inspect source evidence ('+item.evidenceCount+')':'Inspect more source evidence';
      };
      panel.render=()=>{
        evidenceList.replaceChildren(...panel.items.map(evidence=>renderEvidence(evidence,item,report,panel.details)));
        updateButton();
      };
      panel.render();
      load.onclick=async()=>{
        if(!current() || panel.loading || panel.offset===null) return;
        panel.loading=true; updateButton();
        try {
          const page=await api(base+'/evidence','POST',{reviewId:report.reviewId,revision:report.revision,claimId:f.gap.id,offset:panel.offset,maxBytes:128000});
          if(!current()) return;
          if(!sameReview(page,report) || page.source?.snapshotId!==snapshot || page.generation!==report.generation || page.claimId!==f.gap.id || page.evidenceHash!==item.evidenceHash) {
            clearView();
            say(evidenceChanged);
            return;
          }
          panel.items.push(...page.page.items);
          panel.offset=page.page.nextOffset;
        } catch(error) { if(current()) failure(error); }
        finally { panel.loading=false; if(current()) panel.render(); }
      };
      block.append(load);
    } else block.append(node('p','No supporting source has been inspected yet. Ask ChatGPT to use the evidence tools for this finding.','note'));
    return block;
  }
  function renderEvidence(evidence,item,report,detailsByEvidence) {
      const f=item.finding;
      const section=node('div',undefined,'source');
      const record=evidence.record || {};
      const suppliedIdentity=evidence.identityBasis==='supplied-snapshot-metadata' || evidence.limitations?.includes('metadata-trusted-host-supplied-not-independently-attested');
      const identity=suppliedIdentity
        ? (evidence.identity==='verified'?'Matched supplied metadata':evidence.identity+' within supplied metadata')+' (no independent verification)'
        : evidence.identity;
      section.append(node('h3',record.title || 'Unverified source candidate'),node('p','Identity: '+identity+' · Inspected scope: '+evidence.scope+' · Model support proposal: '+evidence.support,'note'));
      if(evidence.qualifications) section.append(node('p',evidence.qualifications));
      const previous=detailsByEvidence.get(evidence.id);
      const details=node('details'); details.open=previous?.source.open===true; details.append(node('summary','Inspect source text and provenance'));
      const identifiers=[record.doi&&'DOI: '+record.doi,record.arxivId&&'arXiv: '+record.arxivId].filter(Boolean);
      details.append(node('p',[record.authors?.join(', '),record.year,record.venue,...identifiers].filter(Boolean).join(' · ') || 'No verified bibliography record available.','note'));
      if(evidence.inspectedWork) details.append(node('p','Inspected work: '+evidence.inspectedWork,'note'));
      if(record.sourceUrl) details.append(node('p','Source record: '+record.sourceUrl,'note'));
      if(evidence.passage) details.append(node('p','Locator: '+evidence.passage.locator,'note'));
      for(const quote of evidence.evidenceQuotes || []) details.append(node('blockquote',quote.text));
      details.append(node('pre',evidence.inspectedText || 'No source text was available. This cannot establish support or contradiction.'));
      for(const limit of evidence.limitations || []) details.append(node('p',limit,'note'));
      section.append(details);
      const preview=item.previews.find(p=>p.evidenceId===evidence.id);
      const decision=item.decisions.find(d=>d.evidenceId===evidence.id);
      let edits;
      if(preview) { edits=node('details'); edits.open=previous?.previewId===preview.id && previous.edits?.open===true; edits.append(node('summary','Preview citation correction')); for(const edit of preview.edits) edits.append(node('p',edit.file+' · source offsets '+edit.start+'–'+edit.end,'note'),node('pre','Before:\n'+edit.before+'\n\nProposed:\n'+edit.after)); section.append(edits); }
      detailsByEvidence.set(evidence.id,{source:details,edits,previewId:preview?.id});
      if(decision) section.append(node('p','Your signed-in decision: '+decision.action+(report.reportPersistence.state==='saved'?' · saved':' · not saved yet'),'tag'));
      else if(report.capabilities.humanDecisions) {
        const buttons=node('div',undefined,'actions');
        for(const action of ['accept','reject']) {
          const button=node('button',action==='accept'?'Accept suggested correction':'Reject source suggestion',action); button.type='button'; button.disabled=action==='accept'&&!preview;
          button.onclick=async()=>{
            for(const choice of buttons.children) choice.disabled=true;
            try {
              await api(base+'/decision','POST',{reviewId:report.reviewId,revision:report.revision,generation:report.generation,claimId:f.gap.id,evidenceId:evidence.id,action,...(action==='accept'?{previewId:preview.id}:{})});
            } catch(error) {
              failure(error);
              if(!stopped && !invalidated.has(error.message)) { await refresh().catch(()=>undefined); failure(error); }
              if(error.message==='OWNED_REVIEW_BUSY') say('Your decision was not saved because the review is updating. Try again shortly.');
              for(const choice of buttons.children) choice.disabled=choice.className==='accept'&&!preview;
              return;
            }
            await refreshAfterSave('Decision saved from your signed-in RAi browser session.');
          };
          buttons.append(button);
        }
        section.append(buttons);
      }
      return section;
  }
  async function loadView() {
    if(!ref) return;
    const target={...ref};
    const request=++viewRequest;
    let report;
    try { report=await api(base+'/view','POST',{...target,offset,maxBytes:128000}); }
    catch(error) { if(request===viewRequest) throw error; return; }
    if(request!==viewRequest || !sameReview(report,ref)) return;
    if(report.source?.snapshotId!==manifest.project.activeSnapshotId) { failure(new Error('OWNED_REVIEW_STALE')); return; }
    if(displayedGeneration!==report.generation) clearCited();
    displayedGeneration=report.generation;
    if([errors.OWNED_REVIEW_BUSY,evidenceChanged].includes(el('status').textContent)) say(updating);
    nextOffset=report.page.nextOffset;
    el('progress').max=Math.max(1,report.coverage.total); el('progress').value=report.coverage.assessed;
    const scope=report.selectedCoverage;
    el('coverage').textContent='Text inspected: '+report.coverage.assessed+' of '+report.coverage.total+' paragraphs'+(report.coverage.status==='partial'?' · Available text only':'')+(scope?' in selected section':'')+' · '+report.coverage.remaining+' unassessed'+(scope?' ('+scope.unavailable+' blocked by parser limits) · '+scope.outsideScope+' outside section':'')+'. Findings and decisions: '+report.resolution.accepted+' accepted corrections · '+report.resolution.unresolved+' unresolved gaps · '+(report.reportPersistence.state==='saved'?'Report saved':'Changes not saved yet');
    el('scope').textContent=(scope?'Selected '+scope.file+', lines '+scope.startLine+'–'+scope.endLine+'. ':'Parsed project. ')+'Source root: '+report.source.root+' · '+report.warnings.count+' recorded extraction/review warnings. Literal source only; figures, macros and compiled layout are not inspected.';
    el('source-download').disabled=!report.resolution.accepted;
    if(warningsHash!==report.warnings.sha256){warningsHash=report.warnings.sha256;warningOffset=0;el('limits').replaceChildren();el('warnings').disabled=report.warnings.count===0;el('warnings').textContent='Read extraction warnings';}
    const signature=JSON.stringify([report.source.snapshotId,report.reviewId,report.revision,report.generation,report.page,report.reportPersistence,report.capabilities]);
    const findings=el('findings');
    if(findings.dataset.signature!==signature) {
      findings.dataset.signature=signature;
      findings.dataset.evidenceNeeded=String(report.page.items.some(item=>item.evidenceCount===0));
      const previousPanels=evidencePanels; evidencePanels=new Map();
      findings.replaceChildren(...report.page.items.map(item=>renderFinding(item,report,previousPanels)));
      if(!report.page.items.length) findings.append(node('p',report.coverage.remaining?'Review in progress. No findings recorded yet.':'No citation gaps proposed in the assessed paragraphs. Existing-source support and literature completeness remain separate checks.'));
    }
    el('more').hidden=nextOffset===null;
    el('previous').hidden=previousOffsets.length===0;
    el('cited-section').hidden=!report.capabilities.suppliedSources;
    if(report.capabilities.suppliedSources) await loadCited(target,0,request);
  }
  async function loadCited(target, offset, request=viewRequest) {
    let page;
    try { page=await api(base+'/cited','POST',{...target,offset,maxPairs:10,maxBytes:48000}); }
    catch(error) { if(sameReview(target,ref) && request===viewRequest) throw error; return; }
    if(!sameReview(target,ref)||request!==viewRequest)return;
    if(offset===0) {
      const signature=JSON.stringify([target,page]);
      if(el('cited-findings').dataset.signature===signature)return;
      el('cited-findings').dataset.signature=signature;
      el('cited-findings').replaceChildren();
    }
    el('cited-coverage').textContent='Host support proposals for existing citations. Inspect source scope and any unresolved qualifications. Supplied source metadata is recorded from the owned upload.';
    for(const record of page.records) {
      const block=node('article',undefined,'finding');
      block.append(node('p',record.claim.file+' · source offsets '+record.claim.start+'–'+record.claim.end,'note'),node('p',record.claim.text,'claim'));
      if(record.evidence) {
        const evidence=record.evidence;
        block.append(node('p',(evidence.source?.title||evidence.inspectedWork||'Unverified source')+' · '+evidence.scope+' · '+evidence.support));
        if(evidence.qualifications)block.append(node('p',evidence.qualifications));
        const detail=node('details');detail.append(node('summary','Read inspected evidence and provenance'),node('pre',evidence.inspectedText||'Source text unavailable.'),node('pre',JSON.stringify({work:evidence.inspectedWork,locator:evidence.locator,provenance:record.provenance,sourceWindow:record.sourceWindow,scopeDecision:record.scopeDecision,limitations:evidence.limitations},null,2)));block.append(detail);
      } else block.append(node('p','Source evidence unavailable. This claim remains unassessed.'));
      el('cited-findings').append(block);
    }
    if(!page.records.length&&offset===0)el('cited-findings').append(node('p','No existing-citation assessment has been recorded.'));
    citedOffset=page.nextOffset;el('cited-more').hidden=citedOffset===null;
    el('cited-coverage').append(node('pre',JSON.stringify(page.coverage,null,2)));
  }
  async function refresh() { if(busy || stopped) return; busy=true; try{if(await loadManifest())await loadView();}finally{busy=false;} }
  async function refreshAfterSave(message) {
    say(message);
    try { await refresh(); }
    catch(error) { if(invalidated.has(error.message)) failure(error); else say(message+' Use Refresh results to update the page.'); }
  }
  el('refresh').onclick=()=>refresh().catch(failure);
  el('runs').onchange=()=>{const run=manifest.active.find(r=>r.reviewId===el('runs').value); clearView(); ref=run?{reviewId:run.reviewId,revision:run.revision}:undefined; el('save').disabled=!ref; el('download').disabled=!ref; el('source-download').disabled=!run?.resolution.accepted; return loadView().catch(failure);};
  el('more').onclick=()=>{previousOffsets.push(offset);offset=nextOffset;return loadView().catch(failure);};
  el('previous').onclick=()=>{offset=previousOffsets.pop()||0;return loadView().catch(failure);};
  el('cited-more').onclick=()=>{if(ref)void loadCited({...ref},citedOffset).catch(failure);};
  el('warnings').onclick=async()=>{
    if(!ref) return;
    const target={...ref}, generation=displayedGeneration;
    const current=()=>sameReview(target,ref) && displayedGeneration===generation;
    try {
      const page=await api(base+'/warnings','POST',{...target,section:'warnings',offset:warningOffset,maxBytes:24000});
      if(!current()) return;
      for(const warning of page.page.items) el('limits').append(node('li',warning.origin+': '+warning.message));
      warningOffset=page.page.nextOffset; el('warnings').disabled=warningOffset===null;
      el('warnings').textContent=warningOffset===null?'All warnings displayed':'Read more warnings';
    } catch(error) { if(current()) failure(error); }
  };
  el('copy-review').onclick=()=>{const text=manifest&&prompt(true);if(text)void copy(text);};
  el('copy-baseline').onclick=()=>{const text=manifest&&prompt(false);if(text)void copy(text);};
  el('save').onclick=async()=>{
    if(!ref) return;
    try { await api(base+'/save','POST',ref); }
    catch(error) { failure(error); return; }
    await refreshAfterSave('Review saved. Restarting requires a fresh active run; the report remains available.');
  };
  el('download').onclick=async()=>{try{if(ref)download(await api(base+'/download','POST',ref),'rai-citation-review.json');}catch(error){failure(error);}};
  el('source-download').onclick=async()=>{try{if(ref)download(await api(base+'/source-download','POST',ref,true),'rai-accepted-source-changes.zip');}catch(error){failure(error);}};
  window.addEventListener('pagehide',()=>{stopped=true; ref=undefined; clearView();});
  window.addEventListener('pageshow',event=>{if(event.persisted) location.reload();});
  async function poll(){if(stopped)return;try{if(document.visibilityState==='visible')await refresh();}catch(error){failure(error);}if(!stopped)setTimeout(poll,5000);}
  void (async()=>{const session=await api('/auth/session');csrf=session.csrfToken;await refresh();if(!stopped){say(updating);setTimeout(poll,5000);}})().catch(failure);
})();`;
