import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const result = await build({
  entryPoints: [
    fileURLToPath(
      new URL('../src/chatgpt-review/host-spike.ts', import.meta.url),
    ),
  ],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  minify: true,
  write: false,
  legalComments: 'none',
});
const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RAi citation review</title><style>body{font:15px/1.5 system-ui,sans-serif;margin:0;color:var(--color-text-primary,#172333);background:var(--color-background-primary,#fff)}main{padding:24px;max-width:1100px;margin:auto}h1{font-size:22px}button{font:inherit;padding:10px 16px;border:1px solid #738193;border-radius:8px;cursor:pointer}button:disabled{opacity:.55;cursor:default}button:focus-visible{outline:3px solid #3f76a0;outline-offset:3px}</style></head><body><main id="root"></main><script type="module">${script}</script></body></html>`;
const target = new URL('../dist/chatgpt-review/', import.meta.url);
await mkdir(target, { recursive: true });
await writeFile(new URL('review-app.html', target), html, 'utf8');
process.stdout.write('Built static RAi ChatGPT UI.\n');
