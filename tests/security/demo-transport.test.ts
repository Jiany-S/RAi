import { expect, it, vi } from 'vitest';
import { resolve } from 'node:path';

const captured = vi.hoisted(() => ({ options: {} as Record<string, unknown> }));
vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: class {
    constructor(options: Record<string, unknown>) {
      captured.options = options;
    }
  },
}));

it('launches the demo child without an env file that could restore operator credentials', async () => {
  const { createDemoMcpTransport } = await import(
    new URL('../../scripts/demo-workflows.mjs', import.meta.url).href
  );
  createDemoMcpTransport({
    DATABASE_URL: 'postgresql://synthetic:synthetic@localhost/test',
    RAI_MCP_TOKEN: 'agent-test-key',
    RAI_REVIEW_TOKEN: 'PRIVATE_REVIEW_KEY',
    RAI_AUTH_TOKENS: JSON.stringify([
      { subject: 'owner', token: 'agent-test-key' },
      { subject: 'owner', token: 'PRIVATE_REVIEW_KEY' },
      { subject: 'other', token: 'PRIVATE_OTHER_OWNER_KEY' },
    ]),
    AWS_SECRET_ACCESS_KEY: 'PRIVATE_MODEL_KEY',
  });
  expect(captured.options.command).toBe(process.execPath);
  expect(captured.options.args).toEqual([resolve('dist/mcp/main.js')]);
  expect(JSON.stringify(captured.options)).not.toContain('PRIVATE_');
  expect(captured.options.env).toMatchObject({
    RAI_MCP_TOKEN: 'agent-test-key',
    RAI_AUTH_TOKENS: JSON.stringify([
      { subject: 'owner', token: 'agent-test-key' },
    ]),
  });
});

it('has every demo entry point launch its MCP child through the shared transport', async () => {
  const { readFileSync } = await import('node:fs');
  for (const script of [
    'scripts/demo-email.mjs',
    'scripts/demo-projects.mjs',
    'scripts/demo-workflows.mjs',
    'scripts/rehearse-workflows.mjs',
  ]) {
    const source = readFileSync(script, 'utf8');
    // Only demo-workflows.mjs (which defines the shared factory) may construct the transport.
    expect(source.includes('new StdioClientTransport')).toBe(
      script === 'scripts/demo-workflows.mjs',
    );
    expect(source).not.toMatch(/--env-file/);
  }
  const rehearsal = readFileSync('scripts/rehearse-workflows.mjs', 'utf8');
  expect(rehearsal).toContain('createDemoMcpTransport(env');
});
