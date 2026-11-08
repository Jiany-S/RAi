import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';
const check = spawnSync(
  process.execPath,
  ['node_modules/typescript/bin/tsc', '-p', 'web/tsconfig.json'],
  { stdio: 'inherit' },
);
if (check.status !== 0) process.exit(check.status ?? 1);
if (process.argv.includes('--check')) process.exit(0);
await mkdir('dist/workspace/public', { recursive: true });
for (const file of ['index.html', 'styles.css'])
  await copyFile(`web/${file}`, `dist/workspace/public/${file}`);
// Each browser module is emitted separately; src/workspace/routes.ts serves exactly this list.
for (const name of ['client', 'labels', 'router', 'announce']) {
  const result = ts.transpileModule(await readFile(`web/${name}.ts`, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.ESNext,
      strict: true,
    },
  });
  await writeFile(`dist/workspace/public/${name}.js`, result.outputText);
}
