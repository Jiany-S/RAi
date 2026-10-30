import { parseArgs } from 'node:util';

// Public, bounded probes only. No login, secrets, model requests or provider-document access.
const { values } = parseArgs({
  options: { origin: { type: 'string' }, issuer: { type: 'string' } },
});
const canonical = (value, issuer = false) => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || value !== url.origin + (issuer ? '/' : ''))
    throw Error('INVALID_PUBLIC_ORIGIN');
  return value;
};
async function main() {
  const origin = canonical(values.origin),
    issuer = canonical(values.issuer, true);
  const report = {
    checkedAt: new Date().toISOString(),
    checks: {},
    liveLoginVerified: false,
    chatgptToolCallVerified: false,
  };
  const get = (path, init = {}) =>
    fetch(new URL(path, origin), {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
  const json = async (response) => {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > 65536) throw Error('RESPONSE_TOO_LARGE');
    return JSON.parse(new TextDecoder().decode(bytes));
  };
  const checks = report.checks;
  checks.health = (await get('/health')).status === 200;
  checks.schemaAndRoleReadiness = (await get('/ready')).status === 200;
  checks.browserUnauthorized = (await get('/auth/session')).status === 401;
  const metadata = await json(
    await get('/.well-known/oauth-protected-resource/mcp'),
  );
  checks.resourceBinding =
    metadata.resource === origin + '/mcp' &&
    metadata.authorization_servers?.length === 1 &&
    metadata.authorization_servers[0] === issuer;
  checks.scopes = ['rai:read', 'rai:write'].every((scope) =>
    metadata.scopes_supported?.includes(scope),
  );
  const login = await get('/auth/login');
  const location = new URL(login.headers.get('location'));
  checks.loginPkce =
    login.status === 302 &&
    location.origin === new URL(issuer).origin &&
    location.searchParams.get('code_challenge_method') === 'S256' &&
    location.searchParams.get('redirect_uri') === origin + '/auth/callback';
  checks.secureTransactionCookie =
    /HttpOnly/i.test(login.headers.get('set-cookie') ?? '') &&
    /; Secure/i.test(login.headers.get('set-cookie') ?? '');
  const denied = await get('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'rai_project_list', arguments: {} },
    }),
  });
  checks.mcpUnauthorized =
    denied.status === 401 &&
    (denied.headers.get('www-authenticate') ?? '').includes(
      'resource_metadata=',
    );
  checks.passed = Object.values(checks).every(Boolean);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!checks.passed) process.exitCode = 1;
}
main().catch(() => {
  process.stderr.write('{"code":"STAGING_CHECK_FAILED"}\n');
  process.exitCode = 1;
});
