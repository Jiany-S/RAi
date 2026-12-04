/** Host style tokens and explicit host theme take precedence over OS preference. */
const compactReviewStyles = `
 .rai-shell{padding:max(18px,var(--rai-safe-top,0px)) max(16px,var(--rai-safe-right,0px)) max(20px,var(--rai-safe-bottom,0px)) max(16px,var(--rai-safe-left,0px))}.rai-header{gap:12px}.rai-brand{flex-basis:100%}.rai-header-actions{margin-left:43px}
 .rai-banner{padding:8px 10px;margin-bottom:10px}
 .rai-filters{display:grid;grid-template-columns:.65fr 1.25fr 1fr 1fr 1.15fr;gap:2px;padding-bottom:4px;margin-bottom:10px}.rai-filter{padding:4px 2px;white-space:normal;line-height:1.2}
 .rai-finding-navigation{gap:6px;margin-bottom:12px}.rai-finding-directions{padding-bottom:0}.rai-finding-directions>.rai-button{padding-inline:8px}
 .rai-passage-grid{grid-template-columns:minmax(0,1fr);padding:12px;gap:12px}.rai-passage-grid>.rai-finding-evidence{border-left:0;border-top:1px solid var(--rai-subtle-line);padding:12px 0 0}
 .rai-progress{grid-template-columns:minmax(0,1fr)}.rai-correction{padding:17px}.rai-app blockquote{font-size:14px;line-height:1.7}.rai-diff{grid-template-columns:minmax(0,1fr)}
`;
const narrowReviewStyles = `
 .rai-shell{padding:max(16px,var(--rai-safe-top,0px)) max(13px,var(--rai-safe-right,0px)) max(20px,var(--rai-safe-bottom,0px)) max(13px,var(--rai-safe-left,0px))}.rai-app h1{font-size:18px}.rai-app .rai-filter{font-size:11px!important}
 .rai-finding-heading{margin-bottom:6px}
 .rai-reasoning{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px;padding:7px 9px;margin-bottom:8px}.rai-reasoning h3,.rai-reasoning-origin{margin:0!important}.rai-finding-summary{flex:1 1 100%;line-height:1.55}
 .rai-passage-grid{padding:9px;gap:8px}.rai-passage-grid>.rai-finding-evidence{padding-top:8px}.rai-detail h3{margin-bottom:6px}
 .rai-detail .rai-locator{margin-top:3px!important}.rai-detail blockquote{margin-top:6px;padding-left:9px;line-height:1.5}.rai-source-title{margin:3px 0}.rai-focused-evidence h4{margin-top:7px}
 .rai-source-qualifications{margin-top:8px}.rai-source-qualifications h4{margin-bottom:3px}.rai-source-qualifications .rai-limitations li{margin:3px 0}
 .rai-correction{margin-top:10px;padding:11px 12px}.rai-inline-diff{padding:7px 10px;line-height:1.5}.rai-decision-bar{margin-top:8px}
 .rai-decision-actions>.rai-button{flex:1;padding-left:12px;padding-right:12px}.rai-decision-actions>.rai-text-link{flex:0 0 auto}.rai-export-actions>.rai-button{width:100%}.rai-row>.rai-input{flex-basis:100%}
`;

export const reviewPanelStyles = `
html,body{margin:0;padding:0}
.rai-app{
  --rai-bg:var(--color-background-primary,#fff);--rai-soft:var(--color-background-secondary,#f7f7f7);--rai-hover:var(--color-background-tertiary,#efefef);
  --rai-text:var(--color-text-primary,#171717);--rai-muted:var(--color-text-secondary,#666);
  --rai-control-edge:var(--rai-muted);--rai-line:var(--color-border-primary,#e3e3e3);--rai-subtle-line:var(--color-border-secondary,#ededed);
  --rai-accepted:#276343;--rai-warning:#775719;--rai-warning-bg:#fbf6e9;--rai-error:#9d352d;--rai-error-bg:#fcf2f0;--rai-focus:#0077c8;
  font:15px/1.65 var(--font-sans,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);
  color:var(--rai-text);background-color:var(--rai-bg);color-scheme:light;
  margin:0;width:100%;min-width:0;box-sizing:border-box;overflow-wrap:anywhere;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
  container:rai-review / inline-size;
}
.rai-app[data-theme=dark]{--rai-bg:var(--color-background-primary,#212121);--rai-soft:var(--color-background-secondary,#2f2f2f);--rai-hover:var(--color-background-tertiary,#383838);--rai-text:var(--color-text-primary,#ececec);--rai-muted:var(--color-text-secondary,#b4b4b4);--rai-line:var(--color-border-primary,#424242);--rai-subtle-line:var(--color-border-secondary,#353535);--rai-accepted:#a8dcc5;--rai-warning:#e8cf96;--rai-warning-bg:#332e23;--rai-error:#ffb4ab;--rai-error-bg:#392a29;--rai-focus:#8ac2ff;color-scheme:dark}
@media(prefers-color-scheme:dark){.rai-app:not([data-theme]){--rai-bg:var(--color-background-primary,#212121);--rai-soft:var(--color-background-secondary,#2f2f2f);--rai-hover:var(--color-background-tertiary,#383838);--rai-text:var(--color-text-primary,#ececec);--rai-muted:var(--color-text-secondary,#b4b4b4);--rai-line:var(--color-border-primary,#424242);--rai-subtle-line:var(--color-border-secondary,#353535);--rai-accepted:#a8dcc5;--rai-warning:#e8cf96;--rai-warning-bg:#332e23;--rai-error:#ffb4ab;--rai-error-bg:#392a29;--rai-focus:#8ac2ff;color-scheme:dark}}
.rai-app *{box-sizing:border-box}.rai-app [hidden]{display:none!important}
.rai-finding-groups{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.rai-finding-groups>.rai-filter{flex:1;white-space:normal}
.rai-app :focus-visible{outline:2px solid var(--rai-focus);outline-offset:3px}
.rai-app button,.rai-app input,.rai-app select{font:inherit;color:inherit}
.rai-app button{min-height:44px;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.rai-app button:disabled{opacity:.45;cursor:default}
.rai-app h1,.rai-app h2,.rai-app h3{font-weight:600;text-wrap:pretty;color:var(--rai-text)}
.rai-app h1{font-size:19px;line-height:1.35;letter-spacing:-.025em;margin:0}
.rai-app h2{font-size:18px;line-height:1.45;letter-spacing:-.015em;margin:0 0 10px}
.rai-app h3{font-size:13px;line-height:1.5;margin:0 0 10px}.rai-app p{margin:6px 0}
.rai-shell{max-width:1160px;margin:auto;padding:max(22px,var(--rai-safe-top,0px)) max(24px,var(--rai-safe-right,0px)) max(24px,var(--rai-safe-bottom,0px)) max(24px,var(--rai-safe-left,0px));min-width:0}
.rai-is-expanded .rai-shell{padding-bottom:calc(184px + max(var(--rai-safe-bottom,0px),env(safe-area-inset-bottom,0px)))}
.rai-app :is(button,a,input,select,summary){scroll-margin-block:24px 200px}
.rai-header,.rai-header-actions,.rai-row,.rai-decision-actions,.rai-export-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rai-header{justify-content:space-between;gap:14px;margin-bottom:18px}
.rai-brand{display:flex;align-items:center;gap:11px;min-width:0;flex:1}.rai-brand>div{min-width:0}
.rai-mark{display:grid;place-items:center;font-size:10px;line-height:1;font-weight:650;flex:0 0 32px;width:32px;height:32px;border:1px solid var(--rai-line);border-radius:10px;background-color:var(--rai-soft);color:var(--rai-muted)}
.rai-subtitle{max-width:65ch;margin-top:3px!important}.rai-muted,.rai-locator{font-size:12px;line-height:1.55;color:var(--rai-muted)}
.rai-button{border:1px solid var(--rai-control-edge);border-radius:999px;background-color:var(--rai-bg);padding:9px 16px;font-size:13px!important;font-weight:550;white-space:nowrap;transition:background-color .12s,border-color .12s}
.rai-button:hover:enabled{background-color:var(--rai-soft);border-color:var(--rai-muted)}
.rai-button-primary{background-color:var(--rai-text);border-color:var(--rai-text);color:var(--rai-bg)!important}
.rai-button-primary:hover:enabled{background-color:var(--rai-text);border-color:var(--rai-text);opacity:.86}
.rai-button-quiet{border-color:transparent;background-color:transparent;color:var(--rai-muted)!important}
.rai-button-quiet:hover:enabled{border-color:transparent;background-color:var(--rai-soft);color:var(--rai-text)!important}
.rai-button-small{font-size:12px!important;min-height:44px!important;padding:8px 12px}
.rai-header-actions .rai-button{font-size:12px!important;min-height:44px;padding:8px 12px}
.rai-status{font-size:12px;line-height:1.55;color:var(--rai-muted);margin:0 0 14px!important}
.rai-status:empty{margin:0!important;min-height:0}
.rai-recovery{margin:0 0 16px}.rai-recovery .rai-row{margin-top:8px}.rai-recovery details{font-size:12px;color:var(--rai-muted)}
.rai-focused-evidence h4{font-size:12px;font-weight:600;margin:13px 0 0;color:var(--rai-muted)}
.rai-error{font-size:13px;line-height:1.6;padding:12px 14px;margin:0 0 16px!important;background-color:var(--rai-error-bg);color:var(--rai-error);border:1px solid var(--rai-error);border-radius:12px}
.rai-banner{font-size:12px;line-height:1.6;padding:11px 14px;margin:0 0 16px;background-color:var(--rai-soft);border:1px solid var(--rai-subtle-line);border-radius:12px;color:var(--rai-muted)}
.rai-banner strong{display:block;font-size:12px;font-weight:600;color:var(--rai-text)}.rai-banner p{margin:3px 0 0}
.rai-banner-warning{color:var(--rai-warning);background-color:var(--rai-warning-bg);border-color:var(--rai-warning)}.rai-banner-warning strong{color:inherit}
.rai-progress{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 24px;margin:0 0 10px;padding:10px 12px;border:1px solid var(--rai-line);border-radius:12px;background-color:var(--rai-soft);font-size:13px;line-height:1.5;font-variant-numeric:tabular-nums}
.rai-progress h2,.rai-progress h3,.rai-progress p{margin:0}.rai-progress p,.rai-progress ul{color:var(--rai-muted)}.rai-progress progress+p{margin-top:4px}
.rai-progress ul{margin:4px 0 0;padding-inline-start:18px}.rai-progress li+li{margin-top:4px}
.rai-progress-footer{grid-column:1/-1;border-top:1px solid var(--rai-line);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 12px}
.rai-progress .rai-review-save{color:var(--rai-text)}.rai-progress .rai-review-outputs{margin:0}.rai-progress .rai-review-outputs[open]{width:100%;padding-bottom:4px}.rai-review-outputs h3{margin-top:6px}
.rai-progress progress{appearance:none;display:block;width:100%;height:4px;margin:6px 0 0;accent-color:var(--rai-muted);border:0;border-radius:8px;overflow:hidden;box-shadow:0 0 0 1px var(--rai-control-edge);background-color:var(--rai-bg)}
.rai-progress progress::-webkit-progress-bar{background-color:var(--rai-bg)}.rai-progress progress::-webkit-progress-value{background-color:var(--rai-muted);border-radius:8px}.rai-progress progress::-moz-progress-bar{background-color:var(--rai-muted)}
.rai-filters{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--rai-line);padding:0 0 12px;margin-bottom:18px}
.rai-filter{border:0;border-radius:8px;background-color:transparent;color:var(--rai-muted)!important;font-size:12px!important;padding:10px;min-height:44px!important;white-space:nowrap;font-variant-numeric:tabular-nums}
.rai-filter:hover:enabled{background-color:var(--rai-soft);color:var(--rai-text)!important}.rai-filter[aria-pressed=true]{background-color:var(--rai-soft);color:var(--rai-text)!important;font-weight:600;box-shadow:inset 0 0 0 2px var(--rai-control-edge)}
.rai-workspace,.rai-detail{min-width:0}
.rai-finding-navigation{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:22px;min-width:0}
.rai-finding-label{display:grid;gap:6px;min-width:0;flex:1;font-size:12px;color:var(--rai-muted);font-variant-numeric:tabular-nums}
.rai-finding-choice{max-width:100%;width:100%;min-width:0;min-height:44px;border:1px solid var(--rai-control-edge);border-radius:9px;background-color:var(--rai-bg);padding:8px 30px 8px 11px;font-size:13px!important;color:var(--rai-text)!important;cursor:pointer;text-overflow:ellipsis}
.rai-finding-directions{display:flex;gap:6px;flex:0 0 auto;padding-bottom:2px}
.rai-finding-heading{display:flex;align-items:center;gap:0 10px;flex-wrap:wrap;margin-bottom:8px;max-width:100%}.rai-finding-heading h2{margin:0;max-width:62ch}.rai-finding-badge{font-size:12px;line-height:1.5;color:var(--rai-muted);white-space:nowrap}.rai-finding-heading .rai-jump-to-edit{padding-inline:0}
.rai-reasoning{margin:0 0 12px;padding:10px 12px;background-color:var(--rai-soft);border-radius:10px;max-width:100%}.rai-reasoning h3{margin:0 0 4px;font-size:12px}.rai-finding-summary{font-size:14px;line-height:1.7;max-width:78ch;margin:0!important}.rai-reasoning details{max-width:78ch}
.rai-reasoning-origin{font-size:12px;line-height:1.5;color:var(--rai-muted);margin:0 0 7px!important}
.rai-passage-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;padding:20px;border:1px solid var(--rai-line);border-radius:14px;min-width:0}
.rai-card{min-width:0}.rai-passage-grid>.rai-finding-evidence{border-left:1px solid var(--rai-subtle-line);padding-left:24px}
.rai-app blockquote{white-space:pre-wrap;margin:12px 0 0;padding:0 0 0 13px;border-left:2px solid var(--rai-line);font-size:15px;line-height:1.7;overflow-wrap:anywhere}
.rai-app details{margin:10px 0 0}.rai-app summary{cursor:pointer;min-height:44px;display:list-item;align-content:center;font-size:12px;color:var(--rai-muted);padding:10px 0}
.rai-app summary:hover{color:var(--rai-text)}.rai-app details p{white-space:pre-wrap;font-size:13px;line-height:1.65}.rai-app mark{color:var(--rai-text);background-color:var(--rai-hover)}
.rai-source+.rai-source{border-top:1px solid var(--rai-subtle-line);padding-top:16px;margin-top:16px}.rai-source-title{font-weight:600;font-size:13px;line-height:1.6}.rai-locator{margin-top:5px!important}
.rai-limitations{padding-left:17px;color:var(--rai-muted);font-size:12px;line-height:1.6;margin:10px 0 0}.rai-limitations li{margin:5px 0}
.rai-source-link{color:var(--rai-text);text-decoration:underline;text-underline-offset:3px;display:inline-flex;align-items:center;gap:8px;min-height:44px;max-width:100%;font-size:12px;line-height:1.55;padding:7px 0}.rai-link-arrow{font-size:15px;text-decoration:none}
.rai-source h4,.rai-source-qualifications h4{font-size:12px;font-weight:600;line-height:1.5;margin:0 0 5px}.rai-source-qualifications{margin-top:12px}.rai-source-qualifications .rai-limitations{margin-top:0}
.rai-model-assessment{margin-top:16px;padding-top:13px;border-top:1px solid var(--rai-subtle-line);font-size:13px;line-height:1.65;max-width:74ch}.rai-model-assessment p{margin:3px 0}.rai-model-assessment h4{color:var(--rai-muted)}.rai-assessment-verdict{font-weight:550}
.rai-correction{margin-top:14px;padding:18px 20px;border:1px solid var(--rai-line);border-radius:14px}
.rai-diff{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin-top:12px;min-width:0}
.rai-diff-legend{grid-column:1/-1;color:var(--rai-muted);font-size:12px;line-height:1.55;margin:0!important}
.rai-diff-part{padding:13px 14px;border-radius:9px;background-color:var(--rai-soft);min-width:0}.rai-diff-label{display:block;font-size:12px;font-weight:600;color:var(--rai-muted);margin-bottom:5px}
.rai-diff-text{white-space:pre-wrap;font-size:14px;line-height:1.7;overflow-wrap:anywhere;margin:0!important}.rai-diff-original .rai-diff-text{color:var(--rai-muted)}
.rai-inline-diff{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.7;margin:0!important;padding:10px 12px;border-radius:9px;background-color:var(--rai-soft)}
.rai-inline-diff del{color:var(--rai-error);background-color:var(--rai-error-bg);text-decoration:line-through}.rai-inline-diff ins{color:var(--rai-accepted);background-color:var(--rai-bg);text-decoration:underline;text-underline-offset:2px}.rai-inline-diff del+ins{margin-inline-start:.25em}
.rai-decision-bar{min-width:0;margin-top:12px}.rai-decision-actions{gap:6px}.rai-decision-bar .rai-decision-blocked{margin:0 0 8px!important}.rai-finding-details{margin-top:10px}.rai-correction h3{scroll-margin-block-start:24px}.rai-decision-actions button[aria-pressed=true]{box-shadow:inset 0 0 0 1px var(--rai-text);border-color:var(--rai-text)}
.rai-diff-added{color:inherit;font-weight:600;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:3px}.rai-diff-removed{color:var(--rai-text);text-decoration:line-through;text-decoration-thickness:2px}
.rai-decision-note{font-size:12px;line-height:1.6;color:var(--rai-muted);margin-top:10px!important}.rai-decision-state{font-weight:550}.rai-decision-state-saved{color:var(--rai-accepted)}
.rai-text-link{border:0;border-radius:999px;background-color:transparent;text-decoration:underline;text-underline-offset:3px;color:var(--rai-muted)!important;font-size:12px!important;padding:7px 10px}
.rai-text-link:hover:enabled{background-color:var(--rai-soft);color:var(--rai-text)!important}.rai-footer{border-top:1px solid var(--rai-line);margin-top:24px;padding-top:18px;display:grid;gap:8px}.rai-export-actions{gap:8px}
.rai-footer>p:last-child{font-size:11px;line-height:1.6;margin-top:8px}.rai-empty{padding:12px 0 6px;margin:0}.rai-empty h2{font-size:20px;letter-spacing:-.02em}.rai-empty p{max-width:66ch;color:var(--rai-muted);font-size:14px;line-height:1.7}
.rai-intake-controls{margin-top:14px}.rai-intake-summary{margin-top:10px!important}.rai-intake-alternatives{margin-top:18px;padding-top:12px;border-top:1px solid var(--rai-line)}.rai-intake-alternatives .rai-row{margin-top:6px}
.rai-output-details dt{font-weight:600;margin-top:12px}.rai-output-details dd{margin:4px 0 0;color:var(--rai-muted)}
.rai-file-label{position:relative;display:inline-flex;align-items:center;min-height:44px;max-width:100%;cursor:pointer}
.rai-file-label:focus-within{outline:2px solid var(--rai-focus);outline-offset:3px}
.rai-file-label:has(:disabled){opacity:.55;cursor:default}
.rai-file-input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:inherit}
.rai-input{min-width:0;min-height:44px;flex:1;border:1px solid var(--rai-control-edge);border-radius:10px;background-color:var(--rai-bg);color:var(--rai-text);padding:10px 12px;font-size:14px!important}.rai-input:focus-visible{border-color:var(--rai-focus)}.rai-input[aria-invalid=true]{border-color:var(--rai-error)}
.rai-input-label{font-size:12px;font-weight:550;display:block;color:var(--rai-muted);margin:22px 0 6px}.rai-file-note{font-size:12px!important;line-height:1.6;margin-top:12px!important}
.rai-screen-reader{position:absolute!important;clip:rect(0,0,0,0);clip-path:inset(50%);height:1px;width:1px;overflow:hidden;white-space:nowrap}
@container rai-review (max-width:720px){${compactReviewStyles}}
@container rai-review (max-width:420px){${narrowReviewStyles}}
@supports not (container-type:inline-size){
 @media(max-width:720px){${compactReviewStyles}}
 @media(max-width:420px){${narrowReviewStyles}}
}
@media(prefers-reduced-motion:reduce){.rai-app *{transition:none!important;scroll-behavior:auto!important}}
@media(forced-colors:active){
 .rai-app :focus-visible,.rai-file-label:focus-within{outline:2px solid Highlight}
 .rai-button{border-color:ButtonText}.rai-filter[aria-pressed=true]:not(:focus-visible){outline:2px solid ButtonText;outline-offset:-2px}
 .rai-decision-actions button[aria-pressed=true]{border-color:Highlight}
 .rai-progress progress{forced-color-adjust:none;outline:1px solid CanvasText;background-color:Canvas}
 .rai-progress progress::-webkit-progress-bar{background-color:Canvas}.rai-progress progress::-webkit-progress-value{background-color:Highlight}.rai-progress progress::-moz-progress-bar{background-color:Highlight}
}
`;
