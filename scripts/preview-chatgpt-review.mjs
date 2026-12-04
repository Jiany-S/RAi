import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Portable, offline, actual-component preview. No OAuth, server calls or model.
const out = new URL('../.tools/native-review-design-preview/', import.meta.url);
const quote =
  'Temperature scaling, the simplest extension of Platt\nscaling, uses a single scalar parameterT >0 for all classes.';
const source = {
  id: 'synthetic-evidence-one',
  title: 'On Calibration of Modern Neural Networks',
  identityOrigin: 'retrieved',
  access: 'fulltext-window',
  sourceLink: {
    url: 'https://proceedings.mlr.press/v70/guo17a/guo17a.pdf#page=6',
    label: 'Open source PDF · page 6',
  },
  passage: {
    text: quote,
    locator: { kind: 'pdf', filename: 'guo17a.pdf', physicalPage: 6 },
    receipt: 'synthetic-source-receipt',
  },
  limitations: [
    'This is a fixed paper excerpt in a synthetic layout preview, not a live retrieval.',
    'PDF extracted text only; graphics, formulas, reading order and scientific support are not certified.',
    'Publication https://proceedings.mlr.press/v70/guo17a.html; PDF SHA-256 ' +
      '0'.repeat(64) +
      '; physical page 6 of 10.',
    'ChatGPT proposed supported: The passage describes a single positive temperature parameter for all classes.',
    'Exact selected evidence quote: ' + quote,
  ],
};
const claim =
  'Temperature scaling uses one positive temperature parameter for all classes.';
const manuscript = (text, line) => ({
  text,
  locator: {
    kind: 'tex',
    file: 'sections/methods.tex',
    startLine: line,
    endLine: line,
  },
  receipt: 'synthetic-manuscript-' + line,
});
const panel = {
  schemaVersion: 'rai-review-panel@1',
  ref: { handle: 'synthetic-preview-only', version: 1 },
  state: 'partial',
  manuscript: { name: 'Synthetic calibration manuscript', format: 'latex' },
  progress: { assessed: 6, total: 6, unit: 'paragraphs' },
  saved: { state: 'saved', at: '2026-12-04T00:00:00Z' },
  counts: { accepted: 0, rejected: 0, unresolved: 1, pending: 5 },
  findings: [
    {
      id: 'synthetic-finding-one',
      kind: 'uncited-claim',
      reason:
        'This description names a method introduced in earlier work, but the passage has no citation. The source excerpt describes the same single-temperature mechanism; review the attribution before accepting the edit.',
      manuscript: manuscript(claim, 14),
      evidence: [source],
      proposal: {
        id: 'synthetic-proposal-one',
        before: claim,
        after: claim + ' \\cite{guo2017calibration}',
        edits: [
          {
            file: 'sections/methods.tex',
            before: claim,
            after: claim + ' \\cite{guo2017calibration}',
          },
        ],
        canAccept: true,
      },
      decision: 'pending',
    },
    {
      id: 'synthetic-finding-two',
      kind: 'citation-support',
      reason:
        'A description of the mechanism does not establish that calibration improves in every possible setting. The available source passage is too narrow to support this universal claim.',
      manuscript: manuscript(
        'Temperature scaling always improves calibration in every setting.',
        18,
      ),
      evidence: [
        {
          ...source,
          id: 'synthetic-evidence-two',
          limitations: source.limitations
            .slice(0, 3)
            .concat(
              'ChatGPT proposed insufficient: This passage describes the parameter; it does not establish universal improvement.',
              'Exact selected evidence quote: ' + quote,
            ),
        },
      ],
      proposal: {
        id: 'synthetic-proposal-two',
        before:
          'Temperature scaling always improves calibration in every setting.',
        after:
          'Temperature scaling can be used to adjust confidence estimates.',
        canAccept: false,
        blockedReason:
          'The inspected passage does not fully support this replacement. Keep it unresolved or reject it.',
      },
      decision: 'pending',
    },
    {
      id: 'synthetic-finding-three',
      kind: 'possible-omission',
      reason:
        'This synthetic finding demonstrates a long explanation and a source abstract with markup. ' +
        'The study-specific result needs its own evidence and should not be attributed to a general methods paper. '.repeat(
          6,
        ),
      manuscript: manuscript(
        'In our synthetic experiment, eight of ten examples were calibrated.',
        22,
      ),
      evidence: [
        {
          id: 'synthetic-evidence-three',
          title: 'Synthetic abstract for layout inspection',
          identityOrigin: 'supplied',
          access: 'abstract',
          passage: {
            text:
              '<jats:abstract>' +
              'Synthetic background context. '.repeat(80) +
              'This abstract does not report the manuscript experiment.' +
              '</jats:abstract>',
            locator: {
              kind: 'web',
              url: 'https://example.invalid/synthetic-not-a-real-source',
              label: 'Synthetic abstract (no public source link)',
            },
            receipt: 'synthetic-raw-abstract',
          },
          limitations: [
            'snapshot-replay-not-fresh-identity-validation',
            'metadata-trusted-host-supplied-not-independently-attested',
            'snapshot-cache-read-through-not-persistent',
            'Abstract only; the full paper was not inspected.',
            'ChatGPT proposed insufficient: This synthetic abstract cannot verify the manuscript’s own experiment.',
            'Exact selected evidence quote: This abstract does not report the manuscript experiment.',
          ],
        },
      ],
      proposal: null,
      decision: 'pending',
    },
    {
      id: 'synthetic-finding-four',
      kind: 'original-attribution',
      reason:
        'This synthetic example needs an attribution clarification. No applicable source correction has been prepared.',
      manuscript: manuscript(
        'We adopt an earlier method in this synthetic demonstration.',
        26,
      ),
      evidence: [],
      proposal: {
        id: 'synthetic-proposal-four',
        before: 'We adopt an earlier method in this synthetic demonstration.',
        after: 'We adopt an earlier method in this synthetic demonstration.',
        canAccept: false,
        blockedReason: 'Attribution is ambiguous; clarify before acceptance.',
      },
      decision: 'unresolved',
    },
    {
      id: 'synthetic-finding-five',
      kind: 'missing-credit',
      reason:
        'This legacy synthetic fixture has an acceptance flag but no actual source edit. The component must not offer acceptance or an identical comparison.',
      manuscript: manuscript(
        'The synthetic comparison uses the earlier method.',
        30,
      ),
      evidence: [],
      proposal: {
        id: 'synthetic-proposal-five',
        before: 'The synthetic comparison uses the earlier method.',
        after: 'The synthetic comparison uses the earlier method.',
        canAccept: true,
      },
      decision: 'pending',
    },
    {
      id: 'synthetic-finding-six',
      kind: 'citation-support',
      reason:
        'This synthetic layout case changes only a bibliography file. Show the actual file change rather than comparing identical manuscript wording.',
      manuscript: manuscript(
        'Our synthetic manuscript keeps its wording for this example.',
        34,
      ),
      evidence: [],
      proposal: {
        id: 'synthetic-proposal-six',
        before: 'Our synthetic manuscript keeps its wording for this example.',
        after: 'Our synthetic manuscript keeps its wording for this example.',
        edits: [
          {
            file: 'references.bib',
            before: '',
            after:
              '@article{synthetic-example,\n  title={Synthetic source entry}\n}\n',
          },
        ],
        canAccept: true,
      },
      decision: 'pending',
    },
  ],
  nextCursor: null,
  limitations: [
    'Controlled synthetic preview only; no model run, native-host acceptance or researcher decision is claimed.',
  ],
  exports: [
    {
      kind: 'review-report',
      label: 'Download review report',
      available: false,
      reason: 'Downloads are disabled in this controlled preview.',
    },
  ],
};
const clientPath = fileURLToPath(
  new URL('../src/chatgpt-review/client.ts', import.meta.url),
);
const correctionPath = fileURLToPath(
  new URL('../src/chatgpt-review/correction.ts', import.meta.url),
);
const sourceCode = `
import { mountReviewPanel } from ${JSON.stringify(clientPath)};
import { hasCorrection } from ${JSON.stringify(correctionPath)};
let panel=${JSON.stringify(panel)};
let environment={theme:document.documentElement.dataset.theme,displayMode:'inline',safeAreaInsets:{top:0,right:0,bottom:0,left:0}};
let notifyEnvironment;
const result=()=>({_meta:{panel:structuredClone(panel),uiCapability:'synthetic-preview-only'}});
const bridge={
 subscribe(listener){queueMicrotask(()=>listener(result()));},
 getEnvironment:()=>environment,
 subscribeEnvironment(listener){notifyEnvironment=listener;},
 async requestDisplayMode(mode){environment={...environment,displayMode:mode};notifyEnvironment?.(environment);},
 async callAction(input){
  if(input.action==='decision'){
   panel=structuredClone(panel);
   const finding=panel.findings.find(f=>f.id===input.findingId);
   if(!finding||input.expectedVersion!==panel.ref.version)throw Error('VERSION_CONFLICT');
   if(input.decision==='accept'&&(!finding.proposal?.canAccept||!hasCorrection(finding.proposal,panel.manuscript.format)))throw Error('REVIEW_PROPOSAL_BLOCKED');
   finding.decision={accept:'accepted',reject:'rejected',unresolved:'unresolved',undo:'pending'}[input.decision];
   panel.counts={accepted:0,rejected:0,unresolved:0,pending:0};
   for(const f of panel.findings)panel.counts[f.decision]++;
   panel.ref.version++;panel.saved={state:'saved',at:new Date().toISOString()};
  }
  return result();
 }
};
const client=mountReviewPanel(document.getElementById('root'),bridge,{refreshIntervalMs:0});
void client.start();
document.getElementById('preview-theme').addEventListener('click',()=>{
 environment={...environment,theme:environment.theme==='dark'?'light':'dark'};
 document.documentElement.dataset.theme=environment.theme;notifyEnvironment?.(environment);
});
document.getElementById('preview-overlay').addEventListener('click',()=>{
 const overlay=document.getElementById('composer-preview');overlay.hidden=!overlay.hidden;
 environment={...environment,displayMode:overlay.hidden?'inline':'fullscreen',safeAreaInsets:{top:0,right:0,bottom:34,left:0}};
 notifyEnvironment?.(environment);
});
`;
const built = await build({
  stdin: {
    contents: sourceCode,
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
    sourcefile: 'synthetic-review-preview.ts',
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  write: false,
});
const script = built.outputFiles[0].text.replace(/<\/script/giu, '<\\/script');
await mkdir(out, { recursive: true });
const pages = [];
for (const theme of ['light', 'dark']) {
  for (const [size, width] of [
    ['narrow', 390],
    ['wide', 1120],
  ]) {
    const name = `${theme}-${size}.html`;
    const html = `<!doctype html><html lang="en" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Controlled RAi review preview</title><style>
html{color-scheme:light;background:#f1f1f1;color:#171717;font:13px/1.6 system-ui}html[data-theme=dark]{color-scheme:dark;background:#171717;color:#ececec}body{max-width:${width}px;width:100%;margin:20px auto}#preview-controls{padding:12px 16px}#preview-controls button{font:inherit;min-height:44px;padding:8px 14px;border:1px solid #888;border-radius:9px;margin-right:6px;cursor:pointer}#root{border:1px solid #888;border-radius:14px;overflow:hidden}#composer-preview{position:fixed;bottom:12px;left:50%;transform:translateX(-50%);box-sizing:border-box;width:min(calc(100% - 24px),720px);height:140px;border:1px solid #888;border-radius:24px;background:light-dark(#fff,#303030);color:inherit;padding:24px;box-shadow:0 4px 20px #0002}#composer-preview[hidden]{display:none}a{color:inherit}*:focus-visible{outline:2px solid #0077c8;outline-offset:3px}
</style></head><body><aside id="preview-controls"><strong>Controlled preview only</strong><p>The actual component runs below. Decisions are simulated locally; this is not native ChatGPT acceptance.</p><button id="preview-theme">Switch host theme</button><button id="preview-overlay">Toggle simulated composer</button><a href="index.html">All previews</a></aside><div id="root"></div><aside id="composer-preview" hidden>Simulated host composer. Scroll to the final review controls to inspect the expanded-view bottom reserve.</aside><script type="module">${script}</script></body></html>`;
    await writeFile(new URL(name, out), html, 'utf8');
    pages.push(
      `<li><a href="${name}">${theme} · ${size} (${width}px)</a></li>`,
    );
  }
}
await writeFile(
  new URL('index.html', out),
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>RAi controlled previews</title><body style="font:16px/1.7 system-ui;max-width:700px;margin:40px auto;padding:16px"><h1>RAi native review design</h1><p>Actual component, controlled synthetic fixtures. No account, server, model or native acceptance. The fixed Guo et al. quote is a small excerpt from physical page 6 of the public PMLR PDF; all findings and decisions are simulated.</p><ul>${pages.join('')}</ul><p>Try Next/Previous, the finding selector, decisions, Undo, full explanations, exact source disclosures, live theme switching and the simulated composer. Downloads stay disabled.</p></body></html>`,
  'utf8',
);
process.stdout.write(
  `Generated four actual-component controlled previews at ${fileURLToPath(new URL('index.html', out))}\n`,
);
