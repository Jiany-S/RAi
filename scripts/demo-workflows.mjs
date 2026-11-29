import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

/** The demo's MCP child gets only its selected agent credential, never the human review key. */
export function demoMcpEnvironment(env) {
  const credential = JSON.parse(env.RAI_AUTH_TOKENS ?? '[]').find(
    (item) => item.token === env.RAI_MCP_TOKEN,
  );
  if (!credential) throw new Error('LOCAL_AUTH_REQUIRED');
  return Object.fromEntries(
    Object.entries({
      DATABASE_URL: env.DATABASE_URL,
      RAI_AUTH_TOKENS: JSON.stringify([credential]),
      RAI_MCP_TOKEN: credential.token,
      LOG_LEVEL: 'silent',
      DB_TIMEOUT_MS: env.DB_TIMEOUT_MS,
      OPERATION_TIMEOUT_MS: env.OPERATION_TIMEOUT_MS,
      SCOUT_REPLAY_FILE: env.SCOUT_REPLAY_FILE,
      SCOUT_REPLAY_CASE: env.SCOUT_REPLAY_CASE,
      SCOUT_TIMEOUT_MS: env.SCOUT_TIMEOUT_MS,
    }).filter(([, value]) => typeof value === 'string'),
  );
}

/** One credential boundary for every local demo; never reload the parent's .env in the child. */
export function createDemoMcpTransport(env = process.env, stderr = 'inherit') {
  return new StdioClientTransport({
    command: process.execPath,
    args: [resolve('dist/mcp/main.js')],
    cwd: process.cwd(),
    env: demoMcpEnvironment(env),
    stderr,
  });
}

/** Real HTTP + compiled stdio MCP; intentionally stops for manual human review. */
export async function runWorkflowDemo(env = process.env, live = false) {
  const credentials = JSON.parse(env.RAI_AUTH_TOKENS ?? '[]');
  const credential = credentials.find(
    (item) => item.token === env.RAI_MCP_TOKEN,
  );
  if (!credential) throw new Error('LOCAL_AUTH_REQUIRED');
  const port = Number(env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('INVALID_PORT');
  const request = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + credential.token,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error('REST_DEMO_FAILED');
    return response.json();
  };
  const project = await request(
    '/v1/projects',
    JSON.parse(readFileSync('evals/fixtures/project-profile.json', 'utf8')),
  );
  const eml = readFileSync('evals/fixtures/eml/research.eml', 'utf8');
  const client = new Client({ name: 'rai-workflow-demo', version: '1' });
  const transport = createDemoMcpTransport(env);
  try {
    await client.connect(transport);
    const call = async (name, args) => {
      const result = await client.callTool({ name, arguments: args });
      if (result.isError || !result.structuredContent)
        throw new Error('MCP_DEMO_FAILED');
      return result.structuredContent;
    };
    const radar = await call('rai_research_radar', {
      projectId: project.id,
      mode: 'offline',
      limit: 3,
    });
    if (
      radar.mode !== 'offline' ||
      radar.usage.provider !== 'offline_fixture' ||
      !radar.retrieval
    )
      throw new Error('RADAR_MODE_MISMATCH');
    const imported = await request(`/v1/projects/${project.id}/emails/import`, {
      authorized: true,
      eml,
    });
    const duplicate = await call('rai_email_import', {
      projectId: project.id,
      authorized: true,
      eml,
    });
    if (!duplicate.duplicate || duplicate.email.id !== imported.email.id)
      throw new Error('DEDUP_DEMO_FAILED');
    const draft = await call('rai_reply_draft', {
      projectId: project.id,
      emailId: imported.email.id,
      expectedProjectVersion: project.version,
      mode: 'offline_template',
    });
    if (
      draft.status !== 'pending_review' ||
      draft.usage.provider !== 'offline_template'
    )
      throw new Error('DRAFT_MODE_MISMATCH');
    const liveRadar = live
      ? await request(`/v1/projects/${project.id}/radar`, {
          mode: 'live',
          limit: 3,
        })
      : undefined;
    return {
      scope:
        'Synthetic project and EML; fixture Radar; template draft; no model inference or sending',
      projectId: project.id,
      emailId: imported.email.id,
      draftId: draft.draftId,
      contentHash: draft.contentHash,
      radar: {
        mode: radar.mode,
        retrieval: radar.retrieval,
        usage: radar.usage,
        recommendations: radar.recommendations.length,
        evidence: radar.recommendations.map(
          ({ paper, score, explanation, evidence }) => ({
            paperId: paper.id,
            url: paper.url,
            score,
            explanation,
            sources: evidence,
          }),
        ),
      },
      email: {
        category: imported.category,
        priority: imported.priority,
        duplicate: true,
        projectMatch: imported.projectMatch,
      },
      draft: { status: draft.status, mode: draft.mode, usage: draft.usage },
      ...(liveRadar
        ? {
            liveRadar: {
              scope:
                'Separate real OpenAlex retrieval using the public synthetic profile',
              mode: liveRadar.mode,
              retrieval: liveRadar.retrieval,
              usage: liveRadar.usage,
              recommendations: liveRadar.recommendations.length,
              papers: liveRadar.recommendations.map(({ paper }) => ({
                id: paper.id,
                url: paper.url,
              })),
            },
          }
        : {}),
      humanReview: 'Pending; no human decision is simulated by this command',
      next: `pnpm legacy:drafts:review ${project.id} ${draft.draftId}`,
    };
  } finally {
    await client.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (process.argv.slice(2).some((arg) => arg !== '--live')) {
    process.stderr.write('Usage: pnpm demo:workflows [--live]\n');
    process.exitCode = 1;
  } else {
    runWorkflowDemo(process.env, process.argv.includes('--live'))
      .then((result) =>
        process.stdout.write(JSON.stringify(result, null, 2) + '\n'),
      )
      .catch(() => {
        process.stderr.write(
          'Workflow demo failed. Check credentials, migrations, build and REST service.\n',
        );
        process.exitCode = 1;
      });
  }
}
