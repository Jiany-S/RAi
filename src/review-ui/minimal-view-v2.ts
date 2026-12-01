import {
  panelHtml,
  panelCss as minimalCss,
  panelScript,
} from './minimal-view.js';

export { panelHtml, panelScript };

export const panelCss =
  minimalCss +
  `
.session-rail{display:block;position:fixed;top:8px;left:150px;width:190px;padding:0;background:transparent;border:0;z-index:3}.rail-heading,.queue-note,.session-identity{display:none}.session-picker{margin:0;display:flex;align-items:center;gap:6px}.session-picker label{display:none}.session-picker select{width:150px;margin:0;padding:4px 7px;border:0;background:transparent;color:var(--muted);font-size:11px}.session-picker button{display:none}
`;
