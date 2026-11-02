import { spawn } from 'node:child_process';
// The test server gets OS essentials only; no dotenv, review/provider/model credentials.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(
      key,
    ),
  ),
);
// Optional: `node scripts/browser-fixture.mjs 4318 --live-radar` starts the live-Radar demo fixture.
const [port = '4317', ...flags] = process.argv.slice(2);
const child = spawn(
  process.execPath,
  ['dist/workspace/fixture-main.js', '--fixture', port, ...flags],
  { env: { ...env, NODE_ENV: 'test' }, stdio: 'inherit', windowsHide: true },
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => child.kill());
child.once('error', () => {
  process.stderr.write('BROWSER_FIXTURE_START_FAILED\n');
  process.exitCode = 1;
});
child.once('exit', (code) => {
  process.exitCode = code ?? 1;
});
