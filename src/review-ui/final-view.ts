import {
  panelHtml as balancedHtml,
  panelCss as balancedCss,
  panelScript,
} from './balanced-view.js';

const closeIcon = `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m5.5 5.5 9 9m0-9-9 9"/></svg>`;
const downloadIcon = `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3v9m-3.5-3.5L10 12l3.5-3.5M4 13v3h12v-3"/></svg>`;

const importDialog = `<dialog id="draft-source" aria-labelledby="draft-title">
  <form id="draft-import" novalidate>
    <div class="dialog-heading"><h2 id="draft-title">Add a draft</h2><button class="dialog-close" type="button" aria-label="Close dialog" data-close-via="cancel-import">${closeIcon}</button></div>
    <p class="import-help">Choose LaTeX source files or paste your draft below.</p>
    <input id="files" type="file" accept=".tex,.bib" multiple hidden>
    <button id="drop-files" class="secondary drop-files" type="button" aria-describedby="file-help import-error" autofocus>
      <strong>Drag files here or browse</strong>
      <span id="file-help">.tex and .bib · Up to 40 files, 1 MB total</span>
    </button>
    <div id="file-selection" hidden>
      <ul id="file-list" aria-label="Selected source files" aria-live="polite"></ul>
      <button id="clear-files" class="secondary" type="button">Remove files</button>
    </div>
    <label>Root file name<input id="root" value="main.tex" maxlength="240" aria-describedby="root-help import-error"></label>
    <p id="root-help" class="import-help">Use the name of the main .tex file.</p>
    <label>Or paste LaTeX<textarea id="source" rows="4" aria-describedby="import-error"></textarea></label>
    <p id="import-error" role="alert"></p>
    <div class="import-actions">
      <button id="cancel-import" class="secondary" type="button">Cancel</button>
      <button id="open" type="submit">Add draft</button>
    </div>
  </form>
</dialog>`;

const sidebarIcon = `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M8 4v12"/></svg>`;

const workspaceHeader = `<header class="topbar">
  <button id="toggle-library" class="sidebar-toggle" type="button" aria-label="Open sidebar" title="Open sidebar" aria-controls="draft-library" aria-expanded="false">${sidebarIcon}</button>
  <div class="brand"><span class="brand-mark">RAi</span></div>
  <div class="workspace-session">
    <h1 id="current-draft-name"></h1>
    <div hidden>
    <label for="sessions">Draft</label>
    <select id="sessions" disabled><option value="">Loading drafts…</option></select>
    <button id="refresh" type="button" hidden>Refresh drafts</button>
    <div id="identity" hidden></div>
    </div>
  </div>
  <div class="paper-actions">
    <button id="open-source" class="secondary" type="button">Add draft</button>
    <button id="download" class="secondary" type="button" disabled>${downloadIcon}<span>Download result</span></button>
  </div>
</header>`;

const draftManagement = `<dialog id="draft-manager" aria-labelledby="draft-manager-title">
  <div class="dialog-heading">
    <h2 id="draft-manager-title" tabindex="-1">Search drafts</h2>
    <button id="close-manager" class="dialog-close" type="button" aria-label="Close dialog">${closeIcon}</button>
  </div>
  <label id="draft-search-label"><span class="screen-reader-only">Draft title</span><input id="draft-search" type="search" placeholder="Search draft titles" autofocus></label>
  <ul id="draft-list" aria-label="Local drafts"></ul>
  <div id="draft-search-pages" class="search-pages" hidden></div>
  <p id="draft-list-empty" hidden>No drafts yet.</p>
  <section id="delete-confirmation" hidden aria-labelledby="delete-title">
    <h3 id="delete-title" tabindex="-1"></h3>
    <p>This permanently removes the draft, findings, and decisions from this local workspace. Your original files stay on disk.</p>
    <div class="import-actions">
      <button id="cancel-delete" class="secondary" type="button">Cancel</button>
      <button id="confirm-delete" class="reject" type="button">Delete draft</button>
    </div>
  </section>
  <form id="draft-rename" hidden>
    <label>Draft name<input id="draft-name" maxlength="80" required></label>
    <div class="import-actions">
      <button id="cancel-rename" class="secondary" type="button">Cancel</button>
      <button type="submit">Save</button>
    </div>
  </form>
  <form id="draft-move" hidden>
    <div id="move-folder-choices" class="folder-choices" role="group" aria-label="Destination folder"></div>
    <div class="import-actions">
      <button id="cancel-move" class="secondary" type="button">Cancel</button>
      <button type="submit" id="move-draft-submit">Move draft</button>
    </div>
  </form>
  <p id="draft-manager-error" role="alert"></p>
</dialog>`;

const folderDialog = `<dialog id="folder-dialog" aria-labelledby="folder-dialog-title">
  <form id="rename-folder-form">
    <div class="dialog-heading"><h2 id="folder-dialog-title">Rename folder</h2><button class="dialog-close" type="button" aria-label="Close dialog" data-close-via="cancel-folder">${closeIcon}</button></div>
    <label>Folder name<input id="new-folder-name" maxlength="60" required autofocus></label>
    <p id="folder-error" role="alert"></p>
    <div class="import-actions"><button type="button" class="secondary" id="cancel-folder">Cancel</button><button type="submit">Save</button></div>
  </form>
</dialog>`;

const fileDialog = `<dialog id="file-dialog" aria-labelledby="file-dialog-title">
  <form id="file-action-form">
    <div class="dialog-heading"><h2 id="file-dialog-title"></h2><button class="dialog-close" type="button" aria-label="Close dialog" data-close-via="cancel-file-action">${closeIcon}</button></div>
    <label id="file-name-label">File name<input id="new-file-name" maxlength="240"></label>
    <p id="file-action-note"></p>
    <p id="file-action-error" role="alert"></p>
    <div class="import-actions"><button id="cancel-file-action" class="secondary" type="button">Cancel</button><button id="save-file-action" type="submit">Save</button></div>
  </form>
</dialog>`;

const library = `<aside id="draft-library" aria-labelledby="library-title" hidden>
  <h2 id="library-title" class="screen-reader-only">Drafts</h2>
  <button id="search-drafts" class="secondary" type="button" aria-haspopup="dialog"><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8.5" cy="8.5" r="4.8"/><path d="m12 12 4 4"/></svg>Search drafts</button>
  <details class="library-section" open><summary>Recents</summary><ul id="recent-drafts"></ul></details>
  <div class="folder-section">
    <details class="library-section" open><summary>Folders</summary><div id="library-folders"></div></details>
    <button id="create-folder" class="sidebar-toggle" aria-label="New folder" title="New folder" type="button">+</button>
  </div>
</aside>
<div id="library-resize" class="pane-resize" role="separator" aria-label="Library width" aria-orientation="vertical" tabindex="0" hidden></div>
<div id="inspector-resize" class="pane-resize" role="separator" aria-label="Finding inspector width" aria-orientation="vertical" tabindex="0" hidden></div>`;

const readingTools = `<div class="reading-tools" id="reading-tools" hidden>
  <p id="assessment-status" role="status"></p>
  <div class="reading-actions">
    <button id="review-with-mcp" class="secondary" type="button" hidden>Review with MCP</button>
    <button id="refresh-assessment" class="secondary" type="button">Refresh assessment</button>
    <button id="toggle-source" class="secondary" type="button" aria-pressed="false">LaTeX source</button>
  </div>
</div>`;

const mcpReviewDialog = `<dialog id="mcp-review-dialog" aria-labelledby="mcp-review-title">
  <div class="dialog-heading"><h2 id="mcp-review-title">Review with MCP</h2><button id="close-mcp-review" class="dialog-close" type="button" aria-label="Close dialog">${closeIcon}</button></div>
  <p>Paste this request into the MCP client that launched this panel. When the client finishes, return here and choose Refresh assessment.</p>
  <label>Review request<textarea id="mcp-review-request" rows="6" readonly></textarea></label>
  <p id="mcp-copy-status" role="status"></p>
  <div class="import-actions"><button id="copy-mcp-review" type="button">Copy request</button></div>
</dialog>`;

const uploadLanding = `<template id="draft-landing"><div class="draft-landing">
  <h1>No drafts yet</h1>
  <p>Add your LaTeX source files or paste a draft to start a review.</p>
  <button id="open-first-draft" type="button">Add draft</button>
</div></template>`;

const reviewSummary = `<div class="coverage-strip">
  <div class="summary-group">
    <span class="summary-label" id="coverage-label">Coverage</span>
    <div class="summary-value"><strong id="coverage"></strong><span>paragraphs assessed</span></div>
    <progress id="coverage-meter" aria-labelledby="coverage-label"></progress>
    <span id="coverage-note" hidden></span>
  </div>
  <div class="summary-group">
    <span class="summary-label">Findings</span>
    <div class="finding-counts">
      <span><strong id="resolution"></strong> unresolved</span>
      <span><strong id="accepted-count"></strong> accepted</span>
    </div>
  </div>
  <button id="apply" disabled>Apply accepted changes</button>
</div>`;

export const panelHtml = balancedHtml
  .replace(
    /<header class="topbar">.*?<\/header>\n<main class="app-shell"><aside class="session-rail".*?<\/aside>/,
    workspaceHeader + '\n<main class="app-shell" aria-label="Citation review">',
  )
  .replace(
    '<section class="review-stage">',
    library + '<section class="review-stage">',
  )
  .replace(/<section class="paper-header">.*?<\/section>/, '')
  .replace(/<div class="coverage-strip">.*?<\/button><\/div>/, reviewSummary)
  .replace(/<div class="manuscript-toolbar">.*?<\/div>/, '')
  .replace(
    '<section class="manuscript-wrap"',
    readingTools + '<section class="manuscript-wrap"',
  )
  .replace(
    /(<section class="manuscript-wrap"[\s\S]*?<\/section>\n)<section class="workflow-tools">(.*?)<\/section>\n/,
    '<details id="host-assessment" class="workflow-tools" hidden><summary>Manual assessment</summary><section><p id="mcp-setup-note">To review with a model, launch this panel from your MCP client using the RAi stdio server.</p>$2</section></details>\n$1',
  )
  .replace(
    'role="status" aria-live="polite">Connecting…',
    'role="status" aria-live="polite">',
  )
  .replace(
    'Open a draft or choose a session to see the manuscript here.',
    'Add a draft to start.',
  )
  .replace(/<details id="draft-source">.*?<\/details>/, '')
  .replace(
    '</body>',
    importDialog +
      draftManagement +
      folderDialog +
      fileDialog +
      mcpReviewDialog +
      uploadLanding +
      '</body>',
  );
export { panelScript };

export const panelCss =
  balancedCss +
  `
[hidden] { display: none !important; }
.session-rail{left:auto;right:clamp(170px,16vw,220px);top:8px;width:184px;z-index:6}.session-picker select{font-size:11px;color:#5f6d6d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.finding-navigation{display:flex;align-items:center;gap:10px;border-top:1px solid var(--line);margin-top:18px;padding-top:14px}.finding-navigation button.finding-nav-button{display:flex;align-items:center;gap:8px;background:var(--surface);border:1px solid var(--line);border-radius:6px;color:var(--ink);padding:7px 9px;text-align:left;font-size:11px;margin:0}.finding-navigation button.finding-nav-button.next{justify-content:flex-end;text-align:right}.finding-nav-icon{position:relative;display:inline-block;width:22px;height:22px;flex:0 0 22px;border:1px solid #c9d6d2;border-radius:50%;background:var(--surface)}.finding-nav-icon::before{content:'';position:absolute;top:7px;width:6px;height:6px;border-top:1.5px solid var(--teal);border-left:1.5px solid var(--teal)}.finding-nav-button.previous .finding-nav-icon::before{left:8px;transform:rotate(-45deg)}.finding-nav-button.next .finding-nav-icon::before{left:6px;transform:rotate(135deg)}.finding-position{color:var(--muted);font-size:10px;white-space:nowrap;text-align:center;margin:0 auto}.finding-navigation button:disabled{opacity:.38}.popover-details{border-top:1px solid var(--line);margin-top:16px;padding-top:4px}.popover-details summary{padding:8px 0;color:var(--teal);font-size:11px}.popover-meta{font-size:11px;line-height:1.45;margin:8px 0;color:var(--muted)}.hidden-tools{display:block;max-width:940px;margin:14px auto 0}.hidden-tools>details:not(#draft-source){display:none}#draft-source{border:1px solid var(--line);border-radius:8px;background:var(--surface);padding:14px}#draft-source:not([open]){display:none}#draft-source>summary{display:none}
@media(min-width:761px){body.finding-open{overflow:hidden}body.finding-open .review-stage{height:calc(100vh - 50px);max-width:none;margin-left:0;margin-right:min(340px,38vw);overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;scroll-padding-top:84px;padding-bottom:48px}body.finding-open .review-stage>*,body.finding-open .paper-header{margin-left:0;margin-right:auto}body.finding-open .paper-header{position:sticky;top:0;z-index:2;background:var(--paper);padding-top:14px;padding-bottom:14px}body.finding-open .manuscript-wrap{height:auto;overflow:visible}.review-popover{scrollbar-gutter:stable}}
@media(min-width:761px) and (max-width:900px){body.finding-open .review-stage{margin-right:min(360px,46vw)}}
@media(max-width:760px){.session-rail{left:12px;right:12px;top:56px;width:auto}.finding-navigation{grid-template-columns:1fr auto 1fr}.review-stage{padding-top:54px}.finding-nav-button span:last-child{display:none}.finding-navigation button.finding-nav-button{justify-content:center;padding:6px}.finding-position{font-size:10px}body.finding-open .paper-header{position:sticky;top:0;z-index:2;background:var(--paper);padding-top:10px;padding-bottom:10px}}
.topbar {
  position: sticky;
  top: 0;
  z-index: 6;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  justify-content: initial;
  gap: clamp(12px, 3vw, 32px);
  height: var(--workspace-header);
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}
body { --workspace-header: 56px; }
.brand::after { content: none; }
.workspace-session { display: flex; align-items: center; gap: 8px; min-width: 0; }
.workspace-session label { margin: 0; color: #506260; }
.workspace-session select {
  width: min(100%, 320px);
  min-width: 0;
  min-height: 36px;
  margin: 0;
  border: 1px solid #b8cbc6;
  background: var(--surface);
  font-size: 13px;
  text-overflow: ellipsis;
}
.topbar .paper-actions { margin: 0; }
.topbar .paper-actions button { min-height: 36px; white-space: nowrap; font-size: 12px; }
#download { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
#download svg { flex: 0 0 auto; }
#current-draft-name { min-width: 0; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font: 650 14px/1.4 system-ui, sans-serif; }
#toggle-library { position: absolute; top: 9px; left: 10px; }
.topbar { padding-left: max(56px, 5vw); }
.reading-tools:not([hidden]) { position: sticky; top: var(--workspace-header); z-index: 3; display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; max-width: 940px; margin-top: 12px; padding-block: 8px; background: var(--paper); border-bottom: 1px solid var(--line); }
.reading-tools p { margin: 0; color: #506260; font-size: 12px; }
.reading-tools, .reading-actions { flex-wrap: wrap; }
.reading-actions { display: flex; justify-content: flex-end; gap: 6px; margin-left: auto; }
.manuscript.is-reading .paper-source { white-space: pre-line; }
.manuscript.is-source .paper-source { font: 13px/1.65 ui-monospace, Consolas, monospace; }
.workflow-tools:not([hidden]) { display: block; max-width: 940px; margin: 8px auto 0; padding-top: 0; border-top: 0; }
.workflow-tools .tool-heading h2 { display: none; }
.workflow-tools:not([open]) > section { display: none; }
#draft-manager:not([hidden]) { overscroll-behavior: contain; }
#draft-list { max-height: min(55dvh, 440px); overflow: auto; overscroll-behavior: contain; }
.draft-row-actions { flex: 0 1 auto; }
#draft-library { position: fixed; top: var(--workspace-header); left: 0; bottom: 0; width: var(--library-width, 250px); z-index: 4; overflow: auto; overscroll-behavior: contain; background: var(--surface); border-right: 1px solid var(--line); padding: 16px; }
#draft-library h2 { font-size: 16px; }
#draft-library h3 { font-size: 12px; margin: 20px 0 8px; color: #506260; }
#draft-library ul { list-style: none; margin: 0; padding: 0; }
#draft-library .library-draft { text-align: left; width: 100%; overflow-wrap: anywhere; border-color: transparent; min-height: 36px; }
#draft-library .library-draft[aria-current] { background: var(--teal-soft); }
#manage-drafts { margin-top: 12px; }
.pane-resize { position: fixed; top: var(--workspace-header); bottom: 0; width: 10px; cursor: col-resize; z-index: 7; touch-action: none; }
.pane-resize::after { content: ''; position: absolute; inset: 0 4px; }
.pane-resize:hover::after, .pane-resize:focus-visible::after, .pane-resize[data-dragging]::after { background: var(--teal); }
.pane-resize:focus-visible { outline: none; }
#library-resize { left: calc(var(--library-width, 250px) - 5px); }
#inspector-resize { right: calc(var(--inspector-width, 340px) - 5px); }
@media (min-width: 1001px) {
  body.library-open .review-stage { margin-left: var(--library-width, 250px); max-width: none; }
  body.finding-open .review-stage { margin-right: var(--inspector-width, 340px); }
  .review-popover { width: var(--inspector-width, 340px); }
}
@media (max-width: 1000px) {
  .pane-resize { display: none; }
  #draft-library { width: min(82vw, 300px); box-shadow: 12px 0 28px rgba(25,39,40,.14); z-index: 6; }
}
#notice:empty, .review-stage > #summary[hidden] { display: none; }
.review-stage { padding-top: 22px; }
.review-stage > #summary { max-width: 940px; }
.coverage-strip {
  display: flex;
  align-items: stretch;
  gap: 16px 28px;
  padding: 0 0 16px;
  margin: 0;
  border-bottom: 1px solid var(--line);
}
.coverage-strip .summary-group { display: flex; flex-direction: column; gap: 4px; margin: 0; }
.summary-label { font-size: 12px; font-weight: 650; }
.summary-value, .finding-counts { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.summary-value { gap: 5px; }
.coverage-strip .summary-value span, .coverage-strip .finding-counts span { color: #506260; }
.coverage-strip strong { font: 650 14px/1.35 system-ui, sans-serif; font-variant-numeric: tabular-nums; }
.finding-counts > span { white-space: nowrap; }
#coverage-meter { width: 100%; height: 5px; margin-top: 2px; accent-color: var(--teal); }
.manuscript { overflow-wrap: anywhere; }
.paper-section:last-child { margin-bottom: 0; }
.paper-section h2 { font: 650 12px/1.4 system-ui, sans-serif; color: #506260; }
.paper-source { white-space: pre-wrap; tab-size: 4; }
.paper-source .finding-mark {
  padding: 0;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  background: #ffedaa;
  color: var(--ink);
  text-decoration: underline solid #937122;
  text-underline-offset: .16em;
  text-decoration-thickness: 1px;
}
.paper-source .finding-mark:hover, .paper-source .finding-mark[aria-expanded="true"] {
  background: #cce9e2;
  text-decoration-color: var(--teal);
}
.paper-source .finding-mark:focus-visible { outline: 2px solid var(--teal); outline-offset: 2px; }
.finding-mark, .finding-location { scroll-margin-top: calc(var(--workspace-header) + 16px); }
.finding-location { margin: 8px 8px 0 0; }
.review-popover::before { content: none; }
.inspector-header { display: flex; align-items: start; justify-content: space-between; gap: 12px; }
.inspector-header h2 { margin: 4px 0 0; font: 700 20px/1.25 Georgia, serif; }
.inspector-header h2:focus-visible { outline: 2px solid var(--teal); outline-offset: 3px; }
.review-popover pre { overflow-wrap: anywhere; }
.inspector-header button { min-height: 34px; }
.inspector-location { font-size: 12px; color: #506260; margin: 4px 0 8px; overflow-wrap: anywhere; }
.popover-details p { overflow-wrap: anywhere; }
.popover-details blockquote { margin: 8px 0; }
.popover-excerpt { overflow-wrap: anywhere; }
.popover-actions { flex-direction: row; flex-wrap: wrap; }
.popover-actions button { width: auto; flex-basis: auto; min-height: 40px; }
@media(min-width:761px) {
  body.finding-open .review-stage { height: calc(100dvh - var(--workspace-header)); scroll-padding-top: 0; }
  body.finding-open .reading-tools { top: 0; }
  body.finding-open .review-stage > * { margin-inline: auto; }
  .review-popover { top: var(--workspace-header) !important; }
  .finding-mark, .finding-location { scroll-margin-top: 16px; }
}
#draft-source, #draft-manager, #folder-dialog, #file-dialog, #mcp-review-dialog {
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  width: min(480px, calc(100% - 24px));
  max-height: calc(100dvh - 24px);
  padding: clamp(16px, 4vw, 28px);
  color: var(--ink);
  box-shadow: 0 16px 48px rgba(25,39,40,.2);
  overflow: auto;
}
#draft-source::backdrop, #draft-manager::backdrop, #folder-dialog::backdrop, #file-dialog::backdrop, #mcp-review-dialog::backdrop { background: rgba(24,38,41,.46); }
.sidebar-toggle { flex: 0 0 auto; display: grid; place-items: center; width: 36px; height: 36px; padding: 0; background: none; color: var(--ink); border: 1px solid transparent; }
.sidebar-toggle:hover { background: var(--teal-soft); }
.sidebar-toggle[hidden] { display: none; }
#search-drafts { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 38px; text-align: left; border-color: transparent; background: var(--paper); }
.screen-reader-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.folder-section { position: relative; }
#create-folder { position: absolute; top: 0; right: 2px; opacity: 0; font: 20px system-ui; }
.folder-section:hover > #create-folder, #create-folder:focus-visible { opacity: 1; }
@media (hover: none) { #create-folder { opacity: 1; } }
.folder-section > details > summary { padding-right: 40px; }
.library-section > summary { min-height: 36px; padding: 8px; border-radius: 5px; }
.library-row { position: relative; border-radius: 5px; }
.library-row:hover, .library-row:focus-within, .library-row[aria-current], .library-section > summary:hover, #search-drafts:hover { background: var(--teal-soft); }
#draft-library .library-row .library-draft { background: transparent; height: 36px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.library-draft[data-draft-toggle]::before { content: ''; display: inline-block; width: 6px; height: 6px; margin-right: 9px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: translateY(-1px) rotate(-45deg); }
.library-draft[data-draft-toggle][aria-expanded="true"]::before { transform: translateY(-2px) rotate(45deg); }
.row-options { opacity: 0; }
.library-row:hover > .row-options, .row-options:hover, .row-options:focus-within, .row-options[open],
.folder-heading:has(> .folder-content > details > summary:hover) > .row-options { opacity: 1; }
@media (hover: none) { .row-options { opacity: 1; } }
.library-draft-group { margin: 2px 0; }
#draft-library .draft-file-list { padding-left: 14px; }
.draft-file-list .library-draft { font-weight: 500; }
#file-action-error, #folder-error { color: #8b3f31; }
.library-section { margin-block: 14px; }
.library-section > summary { color: var(--ink); font-size: 15px; font-weight: 700; margin-bottom: 6px; }
.folder-content > details { margin-top: 0; }
.folder-content > details > summary { height: 36px; padding: 8px 36px 8px 8px; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-radius: 5px; }
.folder-content > details > summary:hover,
.folder-heading:has(> .row-options:hover, > .row-options:focus-within, > .row-options[open]) > .folder-content > details > summary { background: var(--teal-soft); }
.folder-heading { position: relative; }
.folder-heading > .row-options { position: absolute; top: 0; right: 0; }
#draft-library .folder-content > details > ul { padding-left: 12px; }
.library-row { display: flex; align-items: center; }
.library-row > .library-draft, .folder-content { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.library-more { margin: 5px 0; }
.row-options { margin: 0; position: relative; flex: 0 0 auto; }
.row-options > summary { display: grid; place-items: center; width: 32px; height: 36px; list-style: none; }
.row-options > summary::-webkit-details-marker { display: none; }
.row-options > div { position: absolute; right: 0; top: 100%; z-index: 2; min-width: 130px; padding: 4px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); box-shadow: var(--shadow); }
.row-options > div button { display: block; width: 100%; text-align: left; border-color: transparent; }
#draft-search { min-height: 42px; }
#draft-list { margin-top: 8px; }
#draft-list .draft-row { display: block; padding: 0; border: 0; }
.draft-result { display: flex; align-items: baseline; justify-content: space-between; gap: 8px 16px; width: 100%; min-height: 44px; padding: 9px 10px; border: 1px solid transparent; border-radius: 6px; text-align: left; background: transparent; color: var(--ink); }
.draft-result:hover, .draft-result:focus-visible { background: var(--teal-soft); }
.draft-result > span { min-width: 0; overflow-wrap: anywhere; }
.draft-result-meta { color: #506260; font-size: 12px; font-weight: 400; text-align: right; }
.search-pages:not([hidden]) { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dialog-heading { display: flex; justify-content: space-between; align-items: start; gap: 12px; }
.dialog-heading h2 { margin: 0; font: 700 24px/1.3 Georgia, serif; }
.dialog-close { display: grid; place-items: center; flex: 0 0 36px; width: 36px; height: 36px; padding: 0; margin: 0; background: transparent; color: var(--ink); border: 1px solid transparent; }
.dialog-close:hover { background: var(--teal-soft); }
.folder-choices { margin-top: 12px; max-height: min(48dvh, 320px); overflow: auto; overscroll-behavior: contain; }
.folder-choice { position: relative; display: flex; align-items: center; gap: 10px; min-height: 42px; padding: 8px 10px; margin: 0; border-radius: 6px; overflow-wrap: anywhere; cursor: pointer; }
.folder-choice:hover, .folder-choice:has(input:checked) { background: var(--teal-soft); }
.folder-choice:has(input:focus-visible) { outline: 2px solid var(--teal); outline-offset: -2px; }
.folder-choice input { position: absolute; width: 1px; height: 1px; margin: 0; padding: 0; opacity: 0; }
.folder-choice-icon { width: 15px; height: 10px; flex: 0 0 15px; border: 1px solid currentColor; border-radius: 2px; position: relative; }
.folder-choice-icon::before { content: ''; position: absolute; left: -1px; top: -4px; width: 6px; height: 4px; border: 1px solid currentColor; border-bottom: 0; border-radius: 2px 2px 0 0; }
.draft-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media(max-width: 410px) { .draft-fields { grid-template-columns: 1fr; gap: 0; } }
.draft-landing { text-align: center; padding-block: clamp(20px, 8vh, 80px); font: 14px/1.5 system-ui, sans-serif; }
.draft-landing h1 { font: 600 28px/1.2 Georgia, serif; margin: 0; }
.draft-landing p { color: #506260; margin: 10px 0 18px; }
.draft-landing button { min-height: 44px; }
.manager-heading, .draft-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.manager-heading h2 { margin: 0; font: 700 24px Georgia, serif; }
#draft-list { padding: 0; list-style: none; margin: 16px 0 0; }
.draft-row { padding: 12px 0; border-top: 1px solid var(--line); }
.draft-row p { margin: 0; overflow-wrap: anywhere; }
.draft-row .draft-row-meta { font-size: 12px; color: #506260; }
.draft-row-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; flex: 0 0 auto; }
#draft-manager button { min-height: 36px; }
#draft-manager-error { color: #8b3f31; }
#draft-manager-error:empty { display: none; }
#draft-source #files[hidden], .hidden-tools { display: none; }
#draft-source h2 { margin: 0; font: 700 24px Georgia, serif; }
#draft-source .import-help { margin: 4px 0 12px; color: #516461; font-size: 12px; }
#draft-source label { margin-bottom: 4px; }
#draft-source .drop-files {
  display: grid;
  gap: 4px;
  place-content: center;
  width: 100%;
  min-height: 86px;
  border: 1px dashed #668e85;
  background: #f4f8f6;
  font-size: 14px;
}
#draft-source .drop-files:hover, #draft-source .drop-files.is-dragging { background: var(--teal-soft); }
.drop-files span { color: #516461; font-size: 12px; font-weight: 400; }
#file-selection { padding: 6px 0; }
#file-list { margin: 4px 0 8px; padding-left: 20px; max-height: 100px; overflow: auto; overflow-wrap: anywhere; }
#draft-source [aria-invalid="true"] { border-color: #9f3d30; }
#import-error { margin: 0; color: #8b3f31; font-size: 13px; }
#import-error:not(:empty) { margin: 10px 0; }
.import-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.import-actions button { min-height: 40px; }
@media(max-width:760px) {
  .review-stage { padding-top: 14px; }
  body { --workspace-header: 104px; }
  .topbar { grid-template-columns: auto minmax(0, 1fr); gap: 6px 14px; padding-block: 8px; }
  .workspace-session { justify-content: flex-end; }
  .workspace-session select { font-size: 16px; width: min(100%, 290px); }
  .topbar .paper-actions { grid-column: 1 / -1; justify-content: flex-end; }
  .topbar .paper-actions button { width: auto; }
  .topbar .paper-actions { gap: 5px; flex-wrap: wrap; }
  .topbar .paper-actions button { padding-inline: 7px; }
  body.finding-open { --sheet-height: min(56dvh, calc(100dvh - var(--workspace-header) - 16px)); }
  body.finding-open .review-stage { padding-bottom: calc(var(--sheet-height) + 24px); }
  .review-popover { max-height: var(--sheet-height); }
  body.finding-open .reading-tools { position: static; }
  .finding-navigation button.finding-nav-button { min-width: 44px; min-height: 44px; }
}
`;
