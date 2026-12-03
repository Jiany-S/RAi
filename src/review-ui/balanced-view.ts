import {
  panelHtml as minimalHtml,
  panelCss as minimalCss,
  panelScript,
} from './minimal-view-v2.js';

export const panelHtml = minimalHtml
  .replace(
    '<button id="download" class="secondary" disabled>Download result</button>',
    '<button id="open-source" class="secondary" type="button">Open draft</button><button id="download" class="secondary" disabled>Download result</button>',
  )
  .replace(
    '<details><summary>Open a new draft</summary>',
    '<details id="draft-source"><summary>Open a new draft</summary>',
  );
export { panelScript };

// Balanced default: the document remains primary, while orientation and
// high-value review context are available without becoming a dashboard.
export const panelCss =
  minimalCss +
  `
.topbar{padding-right:clamp(16px,5vw,72px)}.brand::after{content:' · review';color:var(--muted);font-size:11px;margin-left:2px}.top-actions::before{content:'Open findings';color:var(--muted);font-size:11px;margin-right:10px}.review-stage{max-width:1180px;padding-top:14px}.paper-header{max-width:940px}.paper-header h1{font-size:26px}.paper-actions{display:flex;gap:8px}.review-stage>#summary{display:block;max-width:940px}.coverage-strip{display:flex;align-items:center;gap:24px;padding:10px 0;border-bottom:1px solid var(--line);font-size:11px}.coverage-strip>div{flex-direction:row;align-items:baseline;gap:7px}.coverage-strip strong{font-size:14px}.coverage-strip button{display:none}.limitations-inline{display:none}.manuscript-wrap{max-width:940px;margin-top:16px}.manuscript{max-width:720px}.review-popover{position:fixed;top:50px!important;right:0;bottom:0;left:auto!important;width:min(340px,38vw);border:0;border-left:1px solid var(--line);border-radius:0;box-shadow:-10px 0 28px rgba(25,39,40,.08);overflow:auto;padding:22px 20px}.review-popover::before{content:'Selected finding';display:block;font-size:10px;text-transform:uppercase;letter-spacing:.11em;color:var(--muted);font-weight:800;margin-bottom:14px}.popover-actions{flex-direction:column}.popover-actions button{width:100%}.hidden-claims{display:none}@media(max-width:900px){.review-popover{width:min(360px,46vw)}}@media(max-width:760px){.top-actions::before{display:none}.review-stage{padding-top:8px}.paper-header h1{font-size:23px}.review-stage>#summary{display:block}.coverage-strip{gap:12px}.coverage-strip>div{display:flex}.manuscript-wrap{margin-top:12px}.review-popover{left:12px!important;right:12px;top:auto!important;bottom:12px;width:auto;max-height:68vh;border:1px solid #c8d5d1;border-radius:8px;box-shadow:0 16px 38px rgba(25,39,40,.16)}}
`;
