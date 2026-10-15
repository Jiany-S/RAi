import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

async function main() {
  const credentials = JSON.parse(process.env.RAI_AUTH_TOKENS ?? '[]');
  const credential = credentials.find(
    (item) => item.token === process.env.RAI_MCP_TOKEN,
  );
  if (!credential) throw new Error('LOCAL_AUTH_REQUIRED');
  const port = Number(process.env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('INVALID_PORT');
  const request = async (path, body) => {
    const response = await fetch('http://127.0.0.1:' + port + path, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + credential.token,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('EMAIL_DEMO_FAILED');
    return response.json();
  };
  const project = await request(
    '/v1/projects',
    JSON.parse(readFileSync('evals/fixtures/project-profile.json', 'utf8')),
  );
  const eml = readFileSync('evals/fixtures/eml/research.eml', 'utf8');
  const first = await request(`/v1/projects/${project.id}/emails/import`, {
    authorized: true,
    eml,
  });
  const client = new Client({ name: 'rai-email-demo', version: '1' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--env-file=' + resolve('.env'), resolve('dist/mcp/main.js')],
    cwd: process.cwd(),
    stderr: 'inherit',
  });
  try {
    await client.connect(transport);
    const repeated = await client.callTool({
      name: 'rai_email_import',
      arguments: { projectId: project.id, authorized: true, eml },
    });
    if (
      repeated.isError ||
      repeated.structuredContent?.email?.id !== first.email.id ||
      repeated.structuredContent?.duplicate !== true
    )
      throw new Error('MCP_DEMO_FAILED');
    const unauthorized = await client.callTool({
      name: 'rai_email_import',
      arguments: { projectId: project.id, eml },
    });
    if (!unauthorized.isError) throw new Error('AUTHORIZATION_DEMO_FAILED');
    process.stdout.write(
      JSON.stringify({
        scope: 'Synthetic authorized EML demo; no mailbox access or sending',
        projectId: project.id,
        emailId: first.email.id,
        category: first.category,
        priority: first.priority,
        projectMatch: first.projectMatch.matched,
        duplicate: true,
        checks: [
          'REST import',
          'MCP idempotent reimport',
          'missing attestation rejected',
        ],
      }) + '\n',
    );
  } finally {
    await client.close();
  }
}
main().catch(() => {
  process.stderr.write(
    'Email demo failed. Check credentials, migrations, build and running REST service.\n',
  );
  process.exitCode = 1;
});
