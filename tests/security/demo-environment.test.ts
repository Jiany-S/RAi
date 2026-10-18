import { expect, it } from 'vitest';

it('does not forward the human review credential or other owners to the demo MCP child', async () => {
  const { demoMcpEnvironment } = await import(
    new URL('../../scripts/demo-workflows.mjs', import.meta.url).href
  );
  const env = demoMcpEnvironment({
    DATABASE_URL: 'postgresql://synthetic:synthetic@localhost/test',
    RAI_MCP_TOKEN: 'synthetic-agent-key',
    RAI_REVIEW_TOKEN: 'PRIVATE_REVIEW_KEY',
    RAI_AUTH_TOKENS: JSON.stringify([
      { subject: 'owner', token: 'synthetic-agent-key' },
      { subject: 'owner', token: 'PRIVATE_REVIEW_KEY' },
      { subject: 'other-owner', token: 'PRIVATE_OTHER_OWNER_KEY' },
    ]),
    AWS_SECRET_ACCESS_KEY: 'PRIVATE_AWS_KEY',
    BEDROCK_DRAFT_MODEL_ID: 'unneeded-model',
  });
  expect(env).not.toHaveProperty('RAI_REVIEW_TOKEN');
  expect(env).not.toHaveProperty('BEDROCK_DRAFT_MODEL_ID');
  expect(JSON.parse(env.RAI_AUTH_TOKENS)).toEqual([
    { subject: 'owner', token: 'synthetic-agent-key' },
  ]);
  expect(JSON.stringify(env)).not.toContain('PRIVATE_');
});
