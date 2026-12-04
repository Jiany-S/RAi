import { expect, it } from 'vitest';
import { loadCitationProjectConfig } from '../../src/citation-projects/config.js';

const config = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://localhost/synthetic',
  RAI_PUBLIC_ORIGIN: 'https://rai.example',
  RAI_OIDC_ISSUER: 'https://issuer.example/',
  RAI_OIDC_CLIENT_ID: 'browser',
  RAI_OIDC_CLIENT_SECRET: 'synthetic-secret-not-real',
  RAI_MCP_CLIENT_IDS: '["mcp"]',
  RAI_ACTIVE_KEY_ID: 'v1',
  RAI_ENCRYPTION_KEYS: JSON.stringify({
    v1: Buffer.alloc(32, 7).toString('base64'),
  }),
};
it('accepts existing managed identity settings and disables unconfigured native file hosts', () => {
  expect(loadCitationProjectConfig(config).RAI_PROJECT_FILE_HOSTS).toEqual([]);
  expect(
    loadCitationProjectConfig(config).RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS,
  ).toBe('false');
  const {
    RAI_OIDC_ISSUER: unusedIssuer,
    RAI_OIDC_CLIENT_ID: unusedId,
    RAI_OIDC_CLIENT_SECRET: unusedSecret,
    ...rest
  } = config;
  void unusedIssuer;
  void unusedId;
  void unusedSecret;
  expect(
    loadCitationProjectConfig({
      ...rest,
      AUTH0_DOMAIN: 'issuer.example',
      AUTH0_CLIENT_ID: 'browser',
      AUTH0_CLIENT_SECRET: config.RAI_OIDC_CLIENT_SECRET,
    }).RAI_OIDC_ISSUER,
  ).toBe('https://issuer.example/');
});
it.each(['true', 'false'])(
  'accepts only the explicit native regional setting %s without changing the exact list',
  (value) => {
    const loaded = loadCitationProjectConfig({
      ...config,
      RAI_PROJECT_FILE_HOSTS: '["files.oaiusercontent.com"]',
      RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS: value,
    });
    expect(loaded.RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS).toBe(value);
    expect(loaded.RAI_PROJECT_FILE_HOSTS).toEqual(['files.oaiusercontent.com']);
  },
);
it.each([
  { RAI_PUBLIC_ORIGIN: 'http://rai.example' },
  { RAI_PUBLIC_ORIGIN: 'https://rai.example/path' },
  { RAI_OIDC_ISSUER: 'http://issuer.example/' },
  { RAI_OIDC_ISSUER: 'https://issuer.example/path' },
  { RAI_MCP_CLIENT_IDS: '[]' },
  { RAI_MCP_CLIENT_IDS: '["browser"]' },
  { RAI_MCP_CLIENT_IDS: '["mcp","mcp"]' },
  { RAI_ENCRYPTION_KEYS: '{invalid' },
  { RAI_ENCRYPTION_KEYS: '{"v1":"invalid"}' },
  { RAI_PROJECT_FILE_HOSTS: '["*.example.com"]' },
  { RAI_PROJECT_FILE_HOSTS: '["*.blob.core.windows.net"]' },
  { RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS: 'TRUE' },
  { RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS: '1' },
  {
    RAI_PROJECT_FILE_NATIVE_REGIONAL_HOSTS: 'oaisdmntpr*.blob.core.windows.net',
  },
  { RAI_PROJECT_FILE_HOSTS: JSON.stringify(['a'.repeat(64) + '.example']) },
  { RAI_AUTH_TOKENS: 'private-test-marker' },
])('fails closed and reports only configuration field names: %j', (change) => {
  expect(() => loadCitationProjectConfig({ ...config, ...change })).toThrow(
    'Invalid configuration',
  );
  try {
    loadCitationProjectConfig({ ...config, ...change });
  } catch (error) {
    expect(String(error)).not.toContain('private-test-marker');
    expect(String(error)).not.toContain(config.RAI_OIDC_CLIENT_SECRET);
  }
});
