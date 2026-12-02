import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const execute = promisify(execFile);
const nonce = randomBytes(16).toString('hex');
const label = 'rai.runtime-smoke';
const owned = [];
const control = new AbortController();
const timer = setTimeout(() => control.abort(), 60_000);
const interrupt = () => control.abort();
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
// Only Docker client/OS settings are inherited; no environment is passed into containers.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|DOCKER_HOST|DOCKER_CONTEXT|DOCKER_CONFIG|DOCKER_TLS_VERIFY|DOCKER_CERT_PATH)$/i.test(
      key,
    ),
  ),
);
let stage = 'image',
  client,
  summary;
async function docker(args, allowFailure = false, cleanup = false) {
  try {
    return await execute('docker', args, {
      env,
      windowsHide: true,
      maxBuffer: 65_536,
      timeout: 15_000,
      signal: cleanup ? AbortSignal.timeout(15_000) : control.signal,
    });
  } catch (error) {
    if (
      allowFailure &&
      typeof error.code === 'number' &&
      !control.signal.aborted
    )
      return error;
    throw new Error('DOCKER_FAILED');
  }
}
async function create(image, suffix, command = []) {
  const name = `rai-citation-smoke-${nonce}-${suffix}`;
  assert.match(name, /^rai-citation-smoke-[a-f0-9]{32}-(default|mcp)$/);
  const { stdout } = await docker([
    'create',
    '--pull=never',
    '--network',
    'none',
    '--name',
    name,
    '--label',
    `${label}=${nonce}`,
    ...(command.length ? ['--interactive', '--entrypoint', 'node'] : []),
    image,
    ...command,
  ]);
  const id = stdout.trim();
  assert.match(id, /^[a-f0-9]{64}$/);
  owned.push(id);
  const inspected = JSON.parse((await docker(['inspect', id])).stdout)[0];
  assert.equal(inspected.HostConfig.NetworkMode, 'none');
  assert.equal(Object.keys(inspected.HostConfig.PortBindings ?? {}).length, 0);
  assert.equal(Object.keys(inspected.Mounts ?? {}).length, 0);
  return id;
}
try {
  assert.equal(process.argv.length, 2);
  const image = JSON.parse(
    (await docker(['image', 'inspect', 'rai-citation-review:local'])).stdout,
  )[0];
  assert.match(image.Id, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(image.Config.Cmd, [
    'node',
    'dist/citation-projects/main.js',
  ]);
  assert(
    image.Config.Env.every((value) =>
      /^(PATH|NODE_VERSION|YARN_VERSION|NODE_ENV)=/.test(value),
    ),
  );
  stage = 'default-startup';
  const initial = await create(image.Id, 'default');
  const failed = await docker(['start', '--attach', initial], true);
  const state = JSON.parse((await docker(['inspect', initial])).stdout)[0]
    .State;
  assert.equal(state.Running, false);
  assert.equal(state.ExitCode, 1);
  assert.equal(failed.stdout.trim(), '');
  const startup = JSON.parse(failed.stderr);
  assert.deepEqual(Object.keys(startup).sort(), ['code', 'event', 'fields']);
  assert.equal(startup.event, 'startup');
  assert.equal(startup.code, 'INVALID_CONFIGURATION');
  assert(
    startup.fields.length > 0 &&
      startup.fields.every((field) => typeof field === 'string'),
  );
  stage = 'mcp-connect';
  const mcp = await create(image.Id, 'mcp', [
    'dist/mcp/citation-review-main.js',
  ]);
  const transport = new StdioClientTransport({
    command: 'docker',
    args: ['start', '--attach', '--interactive', mcp],
    env,
    stderr: 'pipe',
    maxBufferSize: 131_072,
  });
  let stderrBytes = 0;
  transport.stderr.on('data', (chunk) => {
    stderrBytes += chunk.length;
    if (stderrBytes > 65_536) control.abort();
  });
  client = new Client({ name: 'rai-runtime-smoke', version: '1' });
  const options = { signal: control.signal, timeout: 10_000 };
  await client.connect(transport, options);
  stage = 'mcp-catalog';
  const catalog = await client.listTools({}, options);
  assert.deepEqual(
    catalog.tools.map((tool) => tool.name).sort(),
    [
      'rai_review_open',
      'rai_review_next_batch',
      'rai_review_record_assessment',
      'rai_review_report',
      'rai_review_inspect_evidence',
      'rai_review_record_evidence_assessment',
      'rai_review_preview_citation',
      'rai_review_export',
    ].sort(),
  );
  assert.equal(catalog.nextCursor, undefined);
  const call = async (name, args) => {
    const reply = await client.callTool(
      { name, arguments: args },
      undefined,
      options,
    );
    assert.notEqual(reply.isError, true);
    assert.equal(reply.structuredContent.status, 'ok');
    return reply.structuredContent.result;
  };
  stage = 'mcp-open';
  const opened = await call('rai_review_open', {
    draft: {
      root: 'main.tex',
      sources: {
        'main.tex':
          '\\documentclass{article}\n\\begin{document}\nSynthetic runtime review paragraph.\n\\end{document}',
      },
    },
  });
  assert.equal(typeof opened.sessionId, 'string');
  assert.match(opened.revision, /^[a-f0-9]{64}$/);
  stage = 'mcp-report';
  const report = await call('rai_review_report', {
    sessionId: opened.sessionId,
    revision: opened.revision,
  });
  assert.equal(report.sessionId, opened.sessionId);
  assert.equal(report.revision, opened.revision);
  assert.equal(report.coverage.assessed, 0);
  summary = {
    status: 'passed',
    imageId: image.Id,
    defaultStartup: 'INVALID_CONFIGURATION',
    defaultExitCode: state.ExitCode,
    toolCount: 8,
    openReport: true,
    network: 'none',
    publishedPorts: 0,
    privateEnvForwarded: 0,
  };
} catch {
  summary = { status: 'failed', code: 'RUNTIME_SMOKE_FAILED', stage };
  process.exitCode = 1;
} finally {
  await client?.close().catch(() => undefined);
  let cleaned = 0;
  for (const id of owned) {
    try {
      const inspection = JSON.parse(
        (await docker(['inspect', id], false, true)).stdout,
      )[0];
      assert.equal(inspection.Config.Labels[label], nonce);
      await docker(['rm', '--force', id], false, true);
      cleaned++;
    } catch {
      summary = {
        status: 'failed',
        code: 'RUNTIME_SMOKE_CLEANUP_FAILED',
        stage: 'cleanup',
      };
      process.exitCode = 1;
    }
  }
  clearTimeout(timer);
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
  process.stdout.write(
    JSON.stringify({ ...summary, containersCleaned: cleaned }) + '\n',
  );
}
