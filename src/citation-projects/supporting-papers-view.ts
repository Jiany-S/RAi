export const paperSectionHtml = `<section id="paper-section" hidden aria-labelledby="papers-heading">
<h2 id="papers-heading" tabindex="-1">Supporting papers</h2>
<details id="paper-management"><summary>Manage supporting papers</summary>
<ul id="papers"></ul>
<form id="paper-upload">
<h3 id="paper-form-title">Add a supporting paper</h3>
<p id="paper-limits" class="note">Upload permitted, searchable PDFs up to 10 MB each. RAi extracts up to 20 pages of text across 10 supporting papers and up to 40,000 text characters per PDF. Larger or incomplete extractions are marked partial. No OCR.</p>
<label>Paper PDF <input id="paper-file" type="file" accept="application/pdf,.pdf" aria-describedby="paper-limits" required></label>
<p><label>Paper identity (supplied by you) <select id="paper-bib" required><option value="">Choose a bibliography entry or enter details</option><option value="details">Enter paper details</option></select></label></p>
<fieldset id="paper-metadata" hidden disabled><legend>Paper details</legend>
<p class="note">Enter a DOI or a versioned arXiv ID and the paper title. Authors and year are needed to propose a new BibTeX entry.</p>
<p><label>DOI <input id="paper-doi" placeholder="10.…"></label> <label>or versioned arXiv ID <input id="paper-arxiv" placeholder="2401.12345v1"></label></p>
<p><label>Title <input id="paper-title" maxlength="1000" required></label></p>
<p><label>Authors (one per line)<textarea id="paper-authors" rows="2"></textarea></label> <label>Year <input id="paper-year" type="number" min="1" max="9999"></label></p>
</fieldset>
<p><label><input id="paper-permitted" type="checkbox" required> I am permitted to use and upload this paper.</label></p>
<button id="paper-submit" type="submit">Add paper</button> <button id="paper-cancel" type="button" hidden>Cancel replacement</button>
</form></details><p id="paper-status" role="status" aria-live="polite"></p></section>`;
export const sectionPickerHtml = `<p><label>Choose a heading or paragraph <select id="section-choice"><option value="">Choose a section…</option></select></label></p><pre id="section-preview" hidden></pre><details><summary>Advanced: choose original TeX lines</summary><div class="actions"><label>TeX path <input id="selection-file" maxlength="240" placeholder="sections/method.tex"></label><label>First line <input id="selection-start" type="number" min="1" step="1"></label><label>Last line <input id="selection-end" type="number" min="1" step="1"></label></div></details><p class="note">Choose complete paragraphs, up to 200 lines. Only literal TeX reachable from the manuscript root is supported. Leave the selection blank to review the parsed project.</p>`;
export const paperPageScript = String.raw`(()=>{
'use strict';
const el=id=>document.getElementById(id),node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const projectId=location.pathname.split('/')[2],base='/api/citation-projects/'+encodeURIComponent(projectId)+'/papers';
let state,csrf='',replaceId;
const say=text=>{el('paper-status').textContent=text;};
const manage=el('manage-supporting-papers'), management=el('paper-management'), bib=el('paper-bib');
const findings=el('findings');
function updateAction(){
  if(!state) return;
  manage.textContent=!state.papers.length && findings.dataset.evidenceNeeded==='true'
    ? 'Add a supporting paper' : 'Manage supporting papers';
}
manage.onclick=event=>{
  event.preventDefault();
  management.open=true;
  manage.setAttribute('aria-expanded','true');
  const heading=el('papers-heading');
  heading.focus({preventScroll:true});
  heading.scrollIntoView({block:'start'});
};
management.addEventListener('toggle',()=>manage.setAttribute('aria-expanded',String(management.open)));
new MutationObserver(updateAction).observe(findings,{attributes:true,attributeFilter:['data-evidence-needed']});
function syncIdentity(){
  const manual=bib.value==='details', metadata=el('paper-metadata'), doi=el('paper-doi');
  metadata.hidden=!manual;
  metadata.disabled=!manual;
  doi.required=manual && !el('paper-arxiv').value.trim();
  doi.setCustomValidity(doi.required && !doi.value.trim()?'Enter a DOI or a versioned arXiv ID.':'');
}
const messages={VERSION_CONFLICT:'The manuscript or supporting papers changed. Reload and start a fresh review.',PROCESSING_CONFLICT:'Another PDF is being read. Wait a moment and retry.',QUOTA_EXCEEDED:'The paper, page or storage limit has been reached. Remove a paper or upload a shorter searchable PDF.',UNAUTHORIZED:'Your session expired. Reload to sign in again.',INVALID_INPUT:'Choose a bibliography entry with a DOI or versioned arXiv ID, or enter valid paper details.',NOT_FOUND:'This paper or project is no longer available.'};
async function api(path,method='GET',body,timeoutMs=30000){const response=await fetch(path,{method,credentials:'same-origin',headers:{...(body?{'content-type':'application/json'}:{}),...(method!=='GET'?{'x-csrf-token':csrf}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(timeoutMs)});const value=await response.json();if(!response.ok)throw new Error(value.code||'REQUEST_FAILED');return value;}
const fence=()=>({snapshotId:state.snapshotId,expectedVersion:state.expectedVersion,sourceGeneration:state.sourceGeneration});
function failure(error){say(messages[error.message]||'This operation could not finish. Reload to check the saved papers before retrying.');}
function render(){
 el('selection').dataset.sourceGeneration=String(state.sourceGeneration);
 el('paper-section').hidden=false; manage.hidden=false; updateAction();
 el('papers').replaceChildren();
 for(const paper of state.papers){
   const item=node('li'),p=paper.projection,x=p.extraction;
   item.append(node('strong',paper.identity.title),node('p',paper.filename+' · '+(p.status==='complete'?'Text extracted':p.status==='partial'?'Partial text extracted':'Text unavailable')+' · identity supplied by you'));
   if(x){const coverage=x.pageCoverage;item.append(node('p','Available physical pages: '+x.locators.map(l=>l.label.replace('page ','')).join(', ')+(coverage?' of '+coverage.totalPages:'')));if(coverage?.emptyPages.length)item.append(node('p','No text on pages '+coverage.emptyPages.join(', ')));if(p.status==='partial')item.append(node('p','Extraction is incomplete. Only the text displayed below is available for review. Replace with a searchable or shorter PDF to recover missing text.'));}
   else item.append(node('p',p.errorCode==='PDF_ENCRYPTED'?'This PDF is locked. Upload an unlocked copy.':p.errorCode==='SCANNED_OR_EMPTY'?'This PDF has no searchable text. Upload a text-based PDF; OCR is not available.':'This PDF could not be read. Replace it with a searchable, unlocked PDF.'));
   const extractionWarnings={
     TEXT_LIMIT:'Extraction reached the text limit for this PDF.',
     PAGE_LIMIT:'Extraction reached the available page limit.',
     EMPTY_PAGES:'Some pages had no extractable text.'
   };
   const technical=node('details');
   technical.append(node('summary','Technical details'));
   const limits=p.limitations.map(limit=>{
     if(!Object.hasOwn(extractionWarnings,limit))return limit;
     technical.append(node('p',limit));
     return extractionWarnings[limit];
   });
   item.append(node('p',limits.join(' ')));
   if(technical.childElementCount>1)item.append(technical);
   if(x){const details=node('details');details.append(node('summary','Inspect available page text'));for(const locator of x.locators){details.append(node('h4','Physical '+locator.label),node('pre',x.text.slice(locator.start,locator.end)));}item.append(details);}
   const replacement=node('button','Replace PDF');
   replacement.type='button';
   replacement.onclick=()=>{
     replaceId=paper.id;
     el('paper-form-title').textContent='Replace '+paper.filename;
     el('paper-cancel').hidden=false;
     bib.value='';
     el('paper-title').value=paper.identity.title;
     el('paper-authors').value=paper.identity.authors.join('\n');
     el('paper-year').value=paper.identity.year||'';
     el('paper-doi').value=paper.identity.doi||'';
     el('paper-arxiv').value=paper.identity.arxivId||'';
     syncIdentity();
     el('paper-submit').textContent='Replace paper';
     el('paper-file').focus();
   };
   const remove=node('button','Remove paper');remove.type='button';remove.onclick=async()=>{if(!confirm('Remove this supporting paper? Previous reviews and accepted downloads will require a new review.'))return;remove.disabled=true;try{await api(base+'/'+encodeURIComponent(paper.id),'DELETE',fence());location.reload();}catch(error){failure(error);remove.disabled=false;}};
   item.append(replacement,' ',remove);el('papers').append(item);
 }
 if(!state.papers.length)el('papers').append(node('li','No supporting papers yet. Add a PDF to make its page text available to RAi.'));
 for(const ref of state.bibliography) {
   if(!ref.doi && !/v[1-9][0-9]*$/.test(ref.arxivId||'')) continue;
   const manualOption=bib.options[bib.options.length-1];
   bib.insertBefore(new Option((ref.title||ref.key)+' ('+ref.key+')','bib:'+ref.key),manualOption);
 }
 syncIdentity();
 const picker=el('section-choice');if(picker){for(const [index,section] of state.sections.entries())picker.append(new Option(section.label,String(index)));picker.onchange=()=>{const selected=state.sections[Number(picker.value)];if(picker.value===''||!selected){for(const id of ['selection-file','selection-start','selection-end'])el(id).value='';el('section-preview').hidden=true;return;}el('selection-file').value=selected.selection.file;el('selection-start').value=selected.selection.startLine;el('selection-end').value=selected.selection.endLine;el('section-preview').textContent=selected.preview;el('section-preview').hidden=false;};}
}
bib.addEventListener('change',syncIdentity);
el('paper-doi').addEventListener('input',syncIdentity);
el('paper-arxiv').addEventListener('input',syncIdentity);
el('paper-cancel').onclick=()=>{
  replaceId=undefined;
  el('paper-cancel').hidden=true;
  el('paper-form-title').textContent='Add a supporting paper';
  el('paper-submit').textContent='Add paper';
  bib.focus();
};
el('paper-upload').addEventListener('submit',async event=>{
  event.preventDefault();
  const file=el('paper-file').files[0], identity=bib.value;
  if(!state || !file || !identity) return;
  if(file.size>10*1024*1024) { say('Choose a PDF no larger than 10 MB.'); return; }
  const input={
    ...fence(),filename:file.name,permitted:el('paper-permitted').checked,
    ...(replaceId?{replaceId}:{}),
    ...(identity==='details'?{metadata:{
      title:el('paper-title').value.trim(),
      authors:el('paper-authors').value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean),
      year:el('paper-year').value?Number(el('paper-year').value):null,
      doi:el('paper-doi').value.trim()||null,arxivId:el('paper-arxiv').value.trim()||null
    }}:{bibliographyKey:identity.slice(4)})
  };
  const button=el('paper-submit');
  button.disabled=true;
  say('Reading PDF pages. Your original draft is preserved…');
  try {
    const contentBase64=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result).split(',')[1]);
      reader.onerror=()=>reject(new Error('FILE_READ_FAILED'));
      reader.readAsDataURL(file);
    });
    await api(base,'POST',{input,contentBase64},300000);
    location.reload();
  } catch(error) { failure(error); }
  finally { button.disabled=false; }
});
void(async()=>{
  try { csrf=(await api('/auth/session')).csrfToken; state=await api(base); render(); }
  catch(error) {
    if(error.message==='NOT_FOUND') return;
    el('paper-section').hidden=false;
    management.hidden=true;
    failure(error);
  }
})();
})();`;
