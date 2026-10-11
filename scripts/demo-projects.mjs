import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

async function main() {
  const credentials = JSON.parse(process.env.RAI_AUTH_TOKENS ?? '[]');
  const credential = credentials.find(
    (c) => c.token === process.env.RAI_MCP_TOKEN,
  );
  if (!credential) throw new Error('LOCAL_AUTH_REQUIRED');
  const profile = JSON.parse(
    readFileSync('evals/fixtures/project-profile.json', 'utf8'),
  );
  const port = Number(process.env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('INVALID_PORT');
  const base = 'http://127.0.0.1:' + port;
  async function request(method, path, body) {
    const response = await fetch(base + path, {
      method,
      headers: {
        authorization: 'Bearer ' + credential.token,
        'content-type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('HTTP_DEMO_FAILED');
    return response.json();
  }
  const created = await request('POST', '/v1/projects', profile);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--env-file=' + resolve('.env'), resolve('dist/mcp/main.js')],
    cwd: process.cwd(),
    stderr: 'inherit',
  });
  const client = new Client({ name: 'rai-project-demo', version: '1.0.0' });
  try {
    await client.connect(transport);
    const read = await client.callTool({
      name: 'rai_project_get',
      arguments: { projectId: created.id },
    });
    if (read.isError || read.structuredContent?.id !== created.id)
      throw new Error('MCP_DEMO_FAILED');
    const updated = await request('PUT', '/v1/projects/' + created.id, {
      ...profile,
      title: 'Synthetic microscopy project — reviewed',
      expectedVersion: created.version,
    });
    if (updated.version !== 2) throw new Error('VERSION_DEMO_FAILED');
    const page = await request('GET', '/v1/projects?limit=100');
    if (!page.projects.some((p) => p.id === created.id))
      throw new Error('LIST_DEMO_FAILED');
    process.stdout.write(
      JSON.stringify({
        projectId: created.id,
        version: updated.version,
        checks: ['REST create', 'MCP read', 'REST update', 'REST list'],
        scope:
          'Synthetic project-only demonstration; research/email workflows pending',
      }) + '\n',
    );
  } finally {
    await client.close();
  }
}
main().catch(() => {
  process.stderr.write(
    'Project demo failed. Check local credentials, migrations, build and running REST service.\n',
  );
  process.exitCode = 1;
});
