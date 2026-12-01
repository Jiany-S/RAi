import {
  panelHtml,
  panelCss as refinedCss,
  panelScript,
} from './refined-view.js';

export { panelHtml, panelScript };

// The researcher-facing state intentionally removes navigation and status chrome.
// Existing controls remain in the DOM for the local operator workflow, but the
// reading path only surfaces them when they are needed.
export const panelCss =
  refinedCss +
  `
.app-shell{display:block;min-height:0}.session-rail{display:none}.topbar{height:50px;padding:0 clamp(16px,5vw,72px);border-bottom:0;background:transparent}.brand-context,.brand-divider,.top-link{display:none}.top-actions{gap:0}.review-stage{max-width:960px;margin:0 auto;padding:18px clamp(16px,4vw,40px) 36px}.review-stage>*,.paper-header{max-width:760px}.paper-header{align-items:center;padding:10px 0 16px;border-bottom:1px solid var(--line)}.paper-kicker,.paper-subtitle{display:none}.paper-header h1{font:600 24px/1.15 Georgia,serif;letter-spacing:-.025em}.paper-actions button{padding:6px 9px;font-size:11px}.manuscript-wrap{margin-top:14px;border:0;box-shadow:none;background:transparent}.manuscript-toolbar{padding:0 0 10px;border:0}.toolbar-title{font-size:10px;color:var(--muted)}.toolbar-meta{display:none}.manuscript{background:var(--surface);border:1px solid var(--line);box-shadow:0 8px 24px rgba(25,39,40,.04);padding:34px clamp(24px,6vw,72px) 54px;max-width:760px}.paper-section h2{font-size:17px;margin-bottom:16px}.paper-paragraph{margin-bottom:18px}.finding-mark{background:linear-gradient(transparent 68%,var(--yellow) 68%);border-bottom:2px solid #d7bd38}.finding-mark:hover,.finding-mark:focus-visible{background:var(--teal-soft);border-bottom-color:var(--teal)}#notice{margin:0 auto 8px;padding:5px 0;border:0;background:transparent;color:var(--muted);font-size:11px}.coverage-strip,.limitations-inline,.workflow-tools,.hidden-tools,footer{display:none}.review-popover{width:min(330px,calc(100vw - 32px));padding:14px}.review-popover h3{font-size:16px}.popover-copy{font-size:12px}.popover-excerpt{font-size:12px}.popover-actions button{padding:8px 9px;font-size:11px}@media(max-width:760px){.review-stage{padding:12px 12px 26px}.paper-header{padding-bottom:12px}.manuscript{padding:26px 20px 40px;font-size:16px;line-height:1.7}.manuscript-toolbar{padding-left:2px}.paper-actions{margin-top:0}.paper-actions button{width:auto}.review-popover{left:16px!important;right:16px;bottom:16px;top:auto!important;width:auto}}
.finding-mark{display:inline;appearance:none;margin:0;padding:0 .08em;border:0;border-bottom:2px solid #d5b52f;border-radius:2px;background-color:transparent;background-image:none;box-shadow:inset 0 -.46em 0 rgba(255,224,92,.46);font:inherit;line-height:inherit;color:inherit;cursor:pointer;text-align:inherit;box-decoration-break:clone;-webkit-box-decoration-break:clone}.finding-mark:hover,.finding-mark:focus-visible,.finding-mark[aria-expanded="true"]{background-color:var(--teal-soft);border-bottom-color:var(--teal);box-shadow:inset 0 -.46em 0 rgba(109,169,159,.28);outline:none}.finding-mark:focus-visible{box-shadow:inset 0 -.46em 0 rgba(109,169,159,.28),0 0 0 3px rgba(15,102,93,.18)}
`;
