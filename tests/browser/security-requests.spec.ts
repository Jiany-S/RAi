/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { randomBytes, randomUUID } from 'node:crypto';
import {
  test,
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { login, navigation, resetFixture } from './support.js';
import {
  API,
  ATTACKER,
  ORIGIN,
  apiUser,
  connectionsOf,
  fact,
  pageCsrf,
  profile,
  projectsOf,
  writeHeaders,
  type ApiUser,
} from './security-support.js';

// S3-07 / S3-10 request-level journeys: CSRF and Origin enforcement, two-user isolation through
// the API, URLs and reused tabs, and the session lifecycle. The workspace and UX specs cover one
// foreign GET returning 404, logout clearing private UI, the basic not-found page and the stale-tab
// triggers; these cover every state-changing route, identical answers for foreign and missing IDs,
// history across an account switch, and what the server answers a stale tab.

test.beforeEach(async ({ request }) => {
  await resetFixture(request);
});

const users: ApiUser[] = [];
async function user(name: 'alice' | 'bob') {
  const created = await apiUser(name);
  users.push(created);
  return created;
}
test.afterEach(async () => {
  for (const u of users.splice(0)) await u.request.dispose();
});

/** Aborts every request that is not for the loopback fixture or the unresolvable attacker host. */
async function loopbackOnly(context: BrowserContext) {
  await context.route(
    (url) =>
      url.hostname !== '127.0.0.1' &&
      url.hostname !== 'attacker.test' &&
      url.protocol !== 'about:' &&
      url.protocol !== 'data:',
    (route) => route.abort('blockedbyclient'),
  );
}

const refused = 'This action was refused. Reload the page and try again.';

/** The failure is on the page and in the assertive region, and is not reported as progress. */
async function expectFailure(page: Page, message: string) {
  await expect(page.locator('main .notice-error')).toHaveText(message);
  await expect(page.getByRole('alert')).toHaveText(message);
  await expect(page.locator('#status-region')).not.toHaveText(message);
}

const privateTitle = 'Alice private title',
  privateAim = 'Alice private aim';

/** Nothing of Alice's is anywhere in the document, including attributes and the live regions. */
async function expectNoAliceData(page: Page) {
  const html = await page.content();
  for (const text of [
    privateTitle,
    privateAim,
    'Alice microscopy study',
    'Synthetic Alice',
  ])
    expect(html, 'the page contains ' + text).not.toContain(text);
  expect(await page.title()).not.toContain('Alice');
}

/** Creates Alice's private project through the page's own session and returns its ID. */
async function createPrivateProject(page: Page) {
  const created = await page.request.post(API + '/projects', {
    headers: writeHeaders(await pageCsrf(page)),
    data: {
      ...profile(privateTitle),
      aims: [fact(privateAim)],
    },
  });
  expect(created.status()).toBe(200);
  return ((await created.json()) as { id: string }).id;
}

async function expectBobSignedIn(page: Page) {
  await expect(page.locator('.account')).toHaveText('Synthetic Bob');
  await expectNoAliceData(page);
}

interface Ids {
  projectId: string;
  connectionId: string;
  documentId: string;
}
async function idsOf(u: ApiUser): Promise<Ids> {
  const [project] = await projectsOf(u.request);
  const [connection] = await connectionsOf(u.request);
  const docs = (await (
    await u.request.get(API + '/projects/' + project!.id + '/documents')
  ).json()) as { id: string }[];
  return {
    projectId: project!.id,
    connectionId: connection!.id,
    documentId: docs[0]!.id,
  };
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
interface Call {
  method: Method;
  path: string;
  data?: object;
}
/** Every state-changing workspace route, with a body the route would accept from its owner. */
function writes(ids: Ids): Call[] {
  const p = '/projects/' + ids.projectId;
  return [
    { method: 'POST', path: '/projects', data: profile('Forged project') },
    {
      method: 'PUT',
      path: p,
      data: { ...profile('Forged rename'), expectedVersion: 1 },
    },
    { method: 'DELETE', path: p, data: { expectedVersion: 1 } },
    {
      method: 'POST',
      path: '/connections/' + ids.connectionId,
      data: { action: 'disconnect' },
    },
    {
      method: 'POST',
      path: p + '/selections',
      data: { documentId: ids.documentId, selected: true },
    },
    {
      method: 'POST',
      path: p + '/ingest',
      data: { documentId: ids.documentId, expectedProjectVersion: 1 },
    },
    {
      method: 'POST',
      path: p + '/reviews',
      data: {
        proposalId: randomUUID(),
        decisionId: randomUUID(),
        expectedProjectVersion: 1,
        decision: 'accept',
      },
    },
    { method: 'POST', path: p + '/search', data: { query: 'microscopy' } },
    {
      method: 'POST',
      path: p + '/run/radar',
      data: { expectedProjectVersion: 1 },
    },
    {
      method: 'POST',
      path: p + '/run/scout',
      data: { expectedProjectVersion: 1 },
    },
    {
      method: 'POST',
      path: '/scout/present',
      data: {
        projectId: ids.projectId,
        runId: randomUUID(),
        expectedProjectVersion: 1,
        eventId: randomUUID(),
        recommendationIds: ['R-1'],
        contentHash: 'a'.repeat(64),
        acknowledged: true,
        provenance: 'synthetic_fixture',
      },
    },
    { method: 'POST', path: '/logout', data: {} },
  ];
}
/** Every read route that takes a project ID. */
function reads(ids: Ids): Call[] {
  const p = '/projects/' + ids.projectId;
  return [
    { method: 'GET', path: p },
    { method: 'GET', path: p + '/documents' },
    { method: 'GET', path: p + '/proposals' },
  ];
}

async function send(
  request: APIRequestContext,
  call: Call,
  headers: Record<string, string>,
) {
  const response = await request.fetch(API + call.path, {
    method: call.method,
    headers,
    ...(call.data ? { data: call.data } : {}),
  });
  const text = await response.text();
  return {
    status: response.status(),
    body: text,
    type: response.headers()['content-type'],
    cache: response.headers()['cache-control'],
  };
}

async function snapshot(u: ApiUser) {
  const projects = await projectsOf(u.request);
  const connections = await connectionsOf(u.request);
  const session = await u.request.get(API + '/session');
  return {
    projects: projects.map((p) => [p.id, p.title, p.version]),
    connections: connections.map((c) => [c.id, c.status]),
    session: session.status(),
  };
}

test.describe('CSRF and Origin', () => {
  test('every state-changing route refuses a missing, wrong or foreign CSRF token and a foreign Origin', async () => {
    const alice = await user('alice');
    const bob = await user('bob');
    const ids = await idsOf(alice);
    const before = await snapshot(alice);
    const variants: [string, Record<string, string>][] = [
      ['no CSRF header', { origin: ORIGIN }],
      [
        'a well-formed wrong token',
        {
          origin: ORIGIN,
          'x-csrf-token': randomBytes(32).toString('base64url'),
        },
      ],
      ['a malformed token', { origin: ORIGIN, 'x-csrf-token': 'x' }],
      ['an empty token', { origin: ORIGIN, 'x-csrf-token': '' }],
      [
        'a token one character short',
        { origin: ORIGIN, 'x-csrf-token': alice.csrf.slice(0, -1) },
      ],
      ["Bob's token", { origin: ORIGIN, 'x-csrf-token': bob.csrf }],
      ['no Origin', { 'x-csrf-token': alice.csrf }],
      ['an attacker Origin', { origin: ATTACKER, 'x-csrf-token': alice.csrf }],
      ['an opaque Origin', { origin: 'null', 'x-csrf-token': alice.csrf }],
      [
        'the live-Radar port',
        { origin: 'http://127.0.0.1:4318', 'x-csrf-token': alice.csrf },
      ],
      [
        'a host alias of the same server',
        { origin: 'http://localhost:4317', 'x-csrf-token': alice.csrf },
      ],
      [
        'a trailing slash on the Origin',
        { origin: ORIGIN + '/', 'x-csrf-token': alice.csrf },
      ],
    ];
    for (const call of writes(ids))
      for (const [name, headers] of variants) {
        const result = await send(alice.request, call, headers);
        expect(
          { status: result.status, body: result.body },
          `${call.method} ${call.path} with ${name}`,
        ).toEqual({ status: 403, body: JSON.stringify({ code: 'FORBIDDEN' }) });
      }
    expect(await snapshot(alice), 'no refused request changed state').toEqual(
      before,
    );
    // Positive control: the same request with the right token and Origin is accepted.
    const accepted = await send(alice.request, writes(ids)[0]!, {
      ...writeHeaders(alice.csrf),
    });
    expect(accepted.status).toBe(200);
  });

  test('the fixture session and reset routes refuse a foreign Origin', async ({
    request,
  }) => {
    for (const origin of [ATTACKER, 'null', 'http://localhost:4317']) {
      const session = await request.post('/fixture/session', {
        headers: { origin },
        data: { user: 'alice' },
      });
      expect(session.status()).toBe(403);
      expect(session.headers()['set-cookie']).toBeUndefined();
      const reset = await request.post('/fixture/reset', {
        headers: { origin },
        data: {},
      });
      expect(reset.status()).toBe(403);
    }
  });

  test('the UI shows a refusal, not success, when the CSRF token is stripped or replaced', async ({
    page,
  }) => {
    await login(page);
    const before = (await projectsOf(page.request)).length;
    // Strip the token from project creation; the request still reaches the real server.
    await page.route('**/workspace-api/projects', (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const headers = { ...route.request().headers() };
      delete headers['x-csrf-token'];
      return route.continue({ headers });
    });
    const rejected = page.waitForResponse(
      (r) =>
        r.url().endsWith('/workspace-api/projects') &&
        r.request().method() === 'POST',
    );
    await page.getByRole('textbox', { name: 'Project title' }).fill('Forged');
    await page
      .getByRole('textbox', { name: 'Aims — one per line' })
      .fill('Forged aim');
    await page
      .getByRole('textbox', { name: 'Methods — one per line' })
      .fill('Forged method');
    await page
      .getByRole('textbox', { name: 'Keywords — one per line' })
      .fill('forged');
    await page.getByRole('button', { name: 'Create project' }).click();
    expect((await rejected).status()).toBe(403);
    await expectFailure(page, refused);
    await expect(page.getByRole('heading', { name: 'Forged' })).toHaveCount(0);
    expect((await projectsOf(page.request)).length).toBe(before);

    // Replace the token on a connection change.
    await navigation(page, 'Connections').click();
    await page.route('**/workspace-api/connections/*', (route) =>
      route.continue({
        headers: {
          ...route.request().headers(),
          'x-csrf-token': randomBytes(32).toString('base64url'),
        },
      }),
    );
    await page
      .getByRole('button', { name: 'Disconnect', exact: true })
      .first()
      .click();
    await expectFailure(page, refused);
    await expect(
      page.locator('main').getByText('Disconnected', { exact: true }),
    ).toHaveCount(0);
    expect(
      (await connectionsOf(page.request)).map((c) => c.status),
    ).not.toContain('revoked');
  });

  test('the UI shows a refusal when a workflow request carries a foreign Origin', async ({
    page,
  }) => {
    await login(page);
    await page.getByRole('button', { name: 'Open project' }).click();
    // Browsers do not let a page or route.continue rewrite Origin, so the request is replayed to the
    // real server from the test runner with a foreign Origin and its answer is handed to the page.
    await page.route('**/workspace-api/projects/*/run/*', async (route) => {
      const response = await route.fetch({
        headers: { ...route.request().headers(), origin: ATTACKER },
      });
      await route.fulfill({ response });
    });
    const rejected = page.waitForResponse('**/workspace-api/projects/*/run/*');
    await page.getByRole('button', { name: 'Run Collaborator Scout' }).click();
    expect((await rejected).status()).toBe(403);
    await expectFailure(page, refused);
    await expect(
      page.getByRole('heading', { name: 'Collaborator Scout results' }),
    ).toHaveCount(0);
  });

  test('a page on another origin cannot change or end the signed-in session', async ({
    page,
    context,
  }) => {
    await loopbackOnly(context);
    await login(page);
    const before = await projectsOf(page.request);
    const id = before[0]!.id;
    const responses: number[] = [];
    page.on('response', (r) => {
      if (r.url().startsWith(ORIGIN)) responses.push(r.status());
    });
    await context.route(ATTACKER + '/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><title>attacker</title>
<form id="f" method="POST" action="${ORIGIN}/workspace-api/logout" enctype="text/plain" target="sink">
  <input name='{"a":"' value='"}'>
</form>
<iframe name="sink"></iframe>
<script>
  const body = JSON.stringify(${JSON.stringify({ ...profile('Cross-site project'), expectedVersion: 1 })});
  window.done = Promise.allSettled([
    fetch('${ORIGIN}/workspace-api/projects', { method: 'POST', mode: 'no-cors', credentials: 'include', headers: { 'content-type': 'text/plain' }, body }),
    fetch('${ORIGIN}/workspace-api/projects/${id}', { method: 'POST', mode: 'no-cors', credentials: 'include', body }),
    fetch('${ORIGIN}/workspace-api/projects/${id}/run/scout', { method: 'POST', mode: 'no-cors', credentials: 'include', body: '{"expectedProjectVersion":1}' }),
  ]).then(() => document.getElementById('f').submit());
</script>`,
      }),
    );
    await page.goto(ATTACKER + '/');
    await page.evaluate(
      () => (window as unknown as { done: Promise<unknown> }).done,
    );
    await page.waitForTimeout(500);
    // Whatever reached the server was refused; nothing succeeded.
    for (const status of responses) expect(status).toBeGreaterThanOrEqual(400);
    const after = await projectsOf(page.request);
    expect(after.map((p) => [p.id, p.title, p.version])).toEqual(
      before.map((p) => [p.id, p.title, p.version]),
    );
    await page.goto('/workspace');
    await expect(
      page.getByRole('heading', { name: 'Projects', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Alice microscopy study' }),
    ).toBeVisible();
  });
});

test.describe('cross-user isolation', () => {
  test("Bob gets the same answer for Alice's IDs as for IDs that do not exist, on every route", async () => {
    const alice = await user('alice');
    const bob = await user('bob');
    const real = await idsOf(alice);
    const missing: Ids = {
      projectId: randomUUID(),
      connectionId: randomUUID(),
      documentId: randomUUID(),
    };
    const before = await snapshot(alice);
    const calls = (ids: Ids) => [
      ...reads(ids),
      // Logout is excluded: it ends Bob's own session whatever the IDs.
      ...writes(ids).filter((c) => c.path !== '/logout'),
    ];
    const foreign = calls(real);
    const absent = calls(missing);
    for (let i = 0; i < foreign.length; i++) {
      const call = foreign[i]!;
      if (call.path === '/projects') continue; // takes no ID
      const a = await send(bob.request, call, writeHeaders(bob.csrf));
      const b = await send(bob.request, absent[i]!, writeHeaders(bob.csrf));
      const label = `${call.method} ${call.path.replace(real.projectId, ':alice')}`;
      expect(a, label).toEqual(b);
      expect(a.status, label).toBeGreaterThanOrEqual(400);
      expect(a.body, label).not.toContain(real.projectId);
      expect(a.body, label).not.toContain('Alice');
    }
    // Bob's foreign writes changed nothing that Alice owns.
    expect(await snapshot(alice)).toEqual(before);
  });

  test("Bob cannot record Scout events against Alice's run", async () => {
    const alice = await user('alice');
    const bob = await user('bob');
    const { projectId } = await idsOf(alice);
    const run = await alice.request.post(
      API + '/projects/' + projectId + '/run/scout',
      {
        headers: writeHeaders(alice.csrf),
        data: { expectedProjectVersion: 1 },
      },
    );
    expect(run.status()).toBe(200);
    const { runId, contentHash } = (await run.json()) as {
      runId: string;
      contentHash: string;
    };
    const event = (id: string, project: string) => ({
      projectId: project,
      runId: id,
      expectedProjectVersion: 1,
      eventId: randomUUID(),
      recommendationIds: ['R-1'],
      contentHash,
      acknowledged: true,
      provenance: 'synthetic_fixture',
    });
    const bobProject = (await projectsOf(bob.request))[0]!.id;
    const results = [];
    for (const data of [
      event(runId, projectId),
      event(runId, bobProject),
      event(randomUUID(), projectId),
      event(randomUUID(), bobProject),
    ]) {
      const r = await bob.request.post(API + '/scout/present', {
        headers: writeHeaders(bob.csrf),
        data,
      });
      results.push({ status: r.status(), body: await r.text() });
    }
    for (const r of results)
      expect(r).toEqual({
        status: 404,
        body: JSON.stringify({ code: 'NOT_FOUND' }),
      });
    // Alice can still record her own presentation: Bob's attempts did not consume it.
    const own = await alice.request.post(API + '/scout/present', {
      headers: writeHeaders(alice.csrf),
      data: event(runId, projectId),
    });
    expect(own.status()).toBe(200);
  });

  test("Bob cannot reach Alice's project through a fragment, query or unknown path", async ({
    browser,
  }) => {
    const alice = await user('alice');
    const { projectId, documentId } = await idsOf(alice);
    const context = await browser.newContext();
    try {
      await loopbackOnly(context);
      const bob = await context.newPage();
      const bodies: string[] = [];
      bob.on('response', async (r) => {
        if (r.url().includes('/workspace-api/'))
          bodies.push(await r.text().catch(() => ''));
      });
      await login(bob, 'Bob');
      for (const path of [
        '/workspace#' + projectId,
        '/workspace#/projects/' + projectId,
        '/workspace?project=' + projectId,
        '/workspace?projectId=' + projectId + '&view=project',
        '/workspace/' + projectId,
      ]) {
        const response = await bob.goto(path);
        if (response && response.ok())
          await expect(
            bob.getByRole('heading', { level: 1 }).first(),
          ).toBeVisible();
        await expect(bob.locator('body')).not.toContainText('Alice');
        await expect(
          bob.getByRole('heading', { name: 'Alice microscopy study' }),
        ).toHaveCount(0);
      }
      // Direct API URLs typed into the address bar: same answer as an ID that does not exist.
      const missing = randomUUID();
      for (const [foreign, absent] of [
        ['/projects/' + projectId, '/projects/' + missing],
        [
          '/projects/' + projectId + '/documents',
          '/projects/' + missing + '/documents',
        ],
        [
          '/projects/' + projectId + '/proposals',
          '/projects/' + missing + '/proposals',
        ],
      ] as const) {
        const a = await bob.goto(API + foreign);
        const aText = await a!.text();
        const b = await bob.goto(API + absent);
        expect({ status: a!.status(), body: aText }).toEqual({
          status: b!.status(),
          body: await b!.text(),
        });
        expect(aText).not.toContain(projectId);
      }
      expect(documentId).not.toBe('');
      for (const body of bodies) {
        expect(body).not.toContain(projectId);
        expect(body).not.toContain('Alice microscopy study');
      }
    } finally {
      await context.close();
    }
  });

  test("Bob's deep link to Alice's project shows exactly the page a missing ID shows", async ({
    browser,
    context,
  }) => {
    const owner = await context.newPage();
    await login(owner);
    const projectId = await createPrivateProject(owner);
    const bobContext = await browser.newContext();
    try {
      await loopbackOnly(bobContext);
      const bob = await bobContext.newPage();
      const reads: { url: string; status: number; body: string }[] = [];
      bob.on('response', async (r) => {
        if (r.url().includes('/workspace-api/'))
          reads.push({
            url: new URL(r.url()).pathname,
            status: r.status(),
            body: await r.text().catch(() => ''),
          });
      });
      await login(bob, 'Bob');
      const view = async (id: string) => {
        const shell = await bob.goto('/workspace/projects/' + id);
        expect(shell!.status()).toBe(200);
        expect(await shell!.text()).not.toContain('Alice');
        await expect(bob.locator('h1')).toHaveText('Project not found');
        await expectBobSignedIn(bob);
        return {
          title: await bob.title(),
          main: await bob.locator('main').innerText(),
          buttons: await bob.locator('main button').allInnerTexts(),
          notices: await bob.locator('main .notice').count(),
          alert: await bob.getByRole('alert').textContent(),
        };
      };
      const foreign = await view(projectId);
      const absent = await view(randomUUID());
      expect(foreign).toEqual(absent);
      expect(foreign.alert).toBe('');
      expect(foreign.buttons).toEqual(['Go to all projects']);
      // An ID in another case is the same lookup key and reveals no more.
      expect(await view(projectId.toUpperCase())).toEqual(absent);
      // Every read naming Alice's project was refused with the bare code.
      const named = reads.filter((r) =>
        r.url.toLowerCase().includes(projectId),
      );
      expect(named.length).toBeGreaterThanOrEqual(3);
      for (const r of named)
        expect({ status: r.status, body: r.body }, r.url).toEqual({
          status: 404,
          body: JSON.stringify({ code: 'NOT_FOUND' }),
        });
      for (const r of reads) {
        expect(r.body, r.url).not.toContain(projectId);
        expect(r.body, r.url).not.toContain(privateTitle);
        expect(r.body, r.url).not.toContain(privateAim);
      }
    } finally {
      await bobContext.close();
    }
  });

  test('a deep link opened while signed out reveals nothing and stays closed to a different user', async ({
    page,
  }) => {
    await login(page);
    const projectId = await createPrivateProject(page);
    const projectPath = '/workspace/projects/' + projectId;
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(
      page.getByRole('button', { name: 'Use synthetic Bob' }),
    ).toBeVisible();

    await page.goto(projectPath);
    await expect(
      page.getByRole('button', { name: 'Use synthetic Bob' }),
    ).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Main navigation' }),
    ).toHaveCount(0);
    await expectNoAliceData(page);

    await page.getByRole('button', { name: 'Use synthetic Bob' }).click();
    await expect(page.locator('h1')).toHaveText('Project not found');
    await expect(page).toHaveURL(new RegExp(projectPath + '$'));
    await expectBobSignedIn(page);

    await page.getByRole('button', { name: 'Go to all projects' }).click();
    await expect(
      page.getByRole('heading', { name: 'Bob microscopy study' }),
    ).toBeVisible();
    await expectBobSignedIn(page);
    await expect(page.locator('.project-card')).toHaveCount(1);

    // The same link still opens for its owner, so the refusal above was about the account.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.goto(projectPath);
    await page.getByRole('button', { name: 'Use synthetic Alice' }).click();
    await expect(page.locator('h1')).toHaveText(privateTitle);
  });

  test('Back and Forward across an account switch never bring back the previous account', async ({
    page,
  }) => {
    await login(page);
    const projectId = await createPrivateProject(page);
    const projectUrl = new RegExp('/workspace/projects/' + projectId + '$');
    await page.reload();
    // History: the list, then Alice's project, then Connections.
    await page
      .locator('.project-card')
      .filter({ hasText: privateTitle })
      .getByRole('button', { name: 'Open project' })
      .click();
    await expect(page.locator('h1')).toHaveText(privateTitle);
    await navigation(page, 'Connections').click();
    await expect(page.locator('h1')).toHaveText('Connections');
    await page.getByRole('button', { name: 'Sign out' }).click();
    const landing = page.getByRole('button', { name: 'Use synthetic Bob' });
    await expect(landing).toBeVisible();
    await expect(page).toHaveURL(/\/workspace$/);

    // While signed out, moving through the old entries shows only the landing page.
    await page.goBack();
    await expect(page).toHaveURL(projectUrl);
    await expect(landing).toBeVisible();
    await expectNoAliceData(page);
    await page.goForward();
    await expect(page).toHaveURL(/\/workspace$/);
    await expect(landing).toBeVisible();
    await expectNoAliceData(page);

    await landing.click();
    await expect(
      page.getByRole('heading', { name: 'Bob microscopy study' }),
    ).toBeVisible();
    await expectBobSignedIn(page);

    // Alice's project is still in this tab's history, and for Bob it does not exist.
    await page.goBack();
    await expect(page).toHaveURL(projectUrl);
    await expect(page.locator('h1')).toHaveText('Project not found');
    await expectBobSignedIn(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/workspace$/);
    await expect(
      page.getByRole('heading', { name: 'Bob microscopy study' }),
    ).toBeVisible();
    await expectBobSignedIn(page);
    await page.goForward();
    await expect(page.locator('h1')).toHaveText('Project not found');
    await expectBobSignedIn(page);
    await page.reload();
    await expect(page.locator('h1')).toHaveText('Project not found');
    await expectBobSignedIn(page);
    await page.goForward();
    await expect(
      page.getByRole('heading', { name: 'Bob microscopy study' }),
    ).toBeVisible();
    await expectBobSignedIn(page);
  });

  /** A second tab showing Alice's private project while the first tab switches to Bob. */
  async function staleTab(page: Page, context: BrowserContext) {
    await login(page);
    const projectId = await createPrivateProject(page);
    const stale = await context.newPage();
    await stale.goto('/workspace/projects/' + projectId);
    await expect(stale.locator('h1')).toHaveText(privateTitle);
    return { stale, projectId };
  }
  async function switchToBob(page: Page) {
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('button', { name: 'Use synthetic Bob' }).click();
    await expect(
      page.getByRole('heading', { name: 'Bob microscopy study' }),
    ).toBeVisible();
  }
  async function expectAdoptedBob(stale: Page) {
    await expect(
      stale.getByRole('heading', { name: 'Bob microscopy study' }),
    ).toBeVisible();
    await expect(stale).toHaveURL(/\/workspace$/);
    await expectBobSignedIn(stale);
  }

  test("the server refuses every read a stale tab makes for Alice's project under Bob's cookie", async ({
    page,
    context,
  }) => {
    const { stale, projectId } = await staleTab(page, context);
    await switchToBob(page);
    const reads: { url: string; status: number; body: string }[] = [];
    stale.on('response', async (r) => {
      if (r.url().includes('/workspace-api/projects/' + projectId))
        reads.push({
          url: r.url(),
          status: r.status(),
          body: await r.text().catch(() => ''),
        });
    });
    await stale.getByRole('button', { name: 'Reload current version' }).click();
    await expectAdoptedBob(stale);
    expect(reads.length).toBeGreaterThan(0);
    for (const r of reads)
      expect({ status: r.status, body: r.body }, r.url).toEqual({
        status: 404,
        body: JSON.stringify({ code: 'NOT_FOUND' }),
      });
  });

  test("a stale tab's write carries the old CSRF token, is refused and changes nothing for Bob", async ({
    page,
    context,
  }) => {
    const { stale } = await staleTab(page, context);
    const aliceCsrf = await pageCsrf(page);
    await switchToBob(page);
    expect(await pageCsrf(page)).not.toBe(aliceCsrf);
    const before = await projectsOf(page.request);
    const write = stale.waitForResponse('**/workspace-api/projects/*/run/*');
    await stale.getByRole('button', { name: 'Run Collaborator Scout' }).click();
    const answer = await write;
    expect(answer.request().headers()['x-csrf-token']).toBe(aliceCsrf);
    expect(answer.status()).toBe(403);
    expect(await answer.json()).toEqual({ code: 'FORBIDDEN' });
    await expectAdoptedBob(stale);
    await expect(
      stale.getByRole('heading', { name: 'Collaborator Scout results' }),
    ).toHaveCount(0);
    expect(await projectsOf(page.request)).toEqual(before);
  });

  test("Back to Alice's project in a stale tab replaces it with the current account", async ({
    page,
    context,
  }) => {
    const { stale, projectId } = await staleTab(page, context);
    // The stale tab's history: Alice's project, then the list.
    await stale.getByRole('button', { name: '← All projects' }).click();
    await expect(stale.locator('h1')).toHaveText('Projects');
    await switchToBob(page);
    await stale.goBack();
    await expectAdoptedBob(stale);
    await expect(stale).not.toHaveURL(new RegExp(projectId));
  });

  test('signing out from a stale tab ends nothing and says who is still signed in', async ({
    page,
    context,
  }) => {
    const { stale } = await staleTab(page, context);
    const aliceCsrf = await pageCsrf(stale);
    await switchToBob(page);
    const logout = stale.waitForResponse('**/workspace-api/logout');
    await stale.getByRole('button', { name: 'Sign out' }).click();
    const answer = await logout;
    expect(answer.request().headers()['x-csrf-token']).toBe(aliceCsrf);
    expect(answer.status()).toBe(403);
    await expectAdoptedBob(stale);
    await expectFailure(
      stale,
      'This tab was out of date, so nothing was signed out. Synthetic Bob is still signed in. Use Sign out to end that session.',
    );
    await expectNoAliceData(stale);
    expect((await page.request.get(API + '/session')).status()).toBe(200);
  });

  test('a stale tab never shows the current account under the previous account name', async ({
    page,
    context,
  }) => {
    await login(page);
    const stale = await context.newPage();
    await stale.goto('/workspace/connections');
    await expect(stale.locator('h1')).toHaveText('Connections');
    await switchToBob(page);
    await navigation(stale, 'Projects').click();
    await expect(
      stale.getByRole('heading', { name: 'Bob microscopy study' }),
    ).toBeVisible();
    await expect(stale.locator('.account')).toHaveText('Synthetic Bob');
  });

  test('an ID shaped like a UUID that is not valid shows not-found, not a stuck loading page', async ({
    page,
  }) => {
    await login(page);
    await page.goto('/workspace/projects/12345678-1234-1234-1234-123456789012');
    await expect(page.locator('h1')).toHaveText('Project not found');
  });
});

/** Counts workspace API requests the page makes from now on. */
function apiCounter(page: Page) {
  const seen: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/workspace-api/'))
      seen.push(new URL(r.url()).pathname);
  });
  return seen;
}

test.describe('session lifecycle', () => {
  test('after sign-out, back, forward and reload show the signed-out page and no private data', async ({
    page,
  }) => {
    await login(page);
    await page.getByRole('button', { name: 'Open project' }).click();
    await expect(
      page.getByRole('heading', { name: 'Alice microscopy study' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(
      page.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    await page.goto(API + '/bootstrap');
    const signedOut = async () => {
      await expect(
        page.getByRole('button', { name: 'Use synthetic Alice' }),
      ).toBeVisible();
      await expect(page.locator('body')).not.toContainText(
        'Alice microscopy study',
      );
      await expect(page.locator('body')).not.toContainText(
        'Understand cell morphology',
      );
      await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(
        0,
      );
      await expect(
        page.getByRole('navigation', { name: 'Main navigation' }),
      ).toHaveCount(0);
    };
    await page.goBack();
    await signedOut();
    await page.goForward();
    await page.goBack();
    await signedOut();
    await page.reload();
    await signedOut();
  });

  test('a page left in history before a sign-out in another tab does not come back signed in', async ({
    page,
    context,
  }) => {
    await login(page);
    await page.getByRole('button', { name: 'Open project' }).click();
    await expect(
      page.getByRole('heading', { name: 'Alice microscopy study' }),
    ).toBeVisible();
    await page.goto(API + '/bootstrap');
    const other = await context.newPage();
    await other.goto('/workspace');
    await other.getByRole('button', { name: 'Sign out' }).click();
    await expect(
      other.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    await page.goBack();
    await expect(
      page.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    await expect(page.locator('body')).not.toContainText(
      'Alice microscopy study',
    );
  });

  test('every API route answers 401 with the old cookie and CSRF token after sign-out', async ({
    page,
  }) => {
    await login(page);
    const csrf = await pageCsrf(page);
    const ids: Ids = {
      projectId: (await projectsOf(page.request))[0]!.id,
      connectionId: (await connectionsOf(page.request))[0]!.id,
      documentId: randomUUID(),
    };
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(
      page.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    const calls: Call[] = [
      { method: 'GET', path: '/session' },
      { method: 'GET', path: '/projects' },
      { method: 'GET', path: '/connections' },
      ...reads(ids),
      ...writes(ids),
    ];
    await expect
      .poll(async () => (await page.request.get(API + '/session')).status())
      .toBe(401);
    for (const call of calls) {
      const result = await send(page.request, call, writeHeaders(csrf));
      expect(
        { status: result.status, body: result.body },
        `${call.method} ${call.path}`,
      ).toEqual({
        status: 401,
        body: JSON.stringify({ code: 'UNAUTHORIZED' }),
      });
    }
  });

  for (const [name, value] of [
    ['garbage', 'not-a-session'],
    ['empty', ''],
    ['very long', 'A'.repeat(3000)],
    ['percent-encoded', '%00%0d%0aSet-Cookie%3A%20x%3D1'],
  ] as const)
    test(`an invalid (${name}) session cookie shows the signed-out page without a request loop`, async ({
      page,
      context,
    }) => {
      await context.addCookies([{ name: 'rai_fixture', value, url: ORIGIN }]);
      const requests = apiCounter(page);
      await page.goto('/workspace');
      await expect(
        page.getByRole('button', { name: 'Use synthetic Alice' }),
      ).toBeVisible();
      await page.waitForTimeout(1500);
      expect(requests).toEqual([API + '/bootstrap', API + '/session']);
      await expect(page.locator('main .notice')).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveText('');
      await expect(page.locator('body')).not.toContainText('unavailable');
      // Signing in replaces the bad cookie and works normally.
      await page.getByRole('button', { name: 'Use synthetic Alice' }).click();
      await expect(
        page.getByRole('heading', { name: 'Alice microscopy study' }),
      ).toBeVisible();
    });

  test('a session ended on the server returns an open page to signed-out once, without a loop', async ({
    page,
  }) => {
    await login(page);
    await page.getByRole('button', { name: 'Open project' }).click();
    await expect(
      page.getByRole('heading', { name: 'Alice microscopy study' }),
    ).toBeVisible();
    // End the session behind the page's back, as an expiry or a revocation would.
    const csrf = await pageCsrf(page);
    const ended = await page.request.post(API + '/logout', {
      headers: writeHeaders(csrf),
      data: {},
    });
    expect(ended.status()).toBe(200);
    const requests = apiCounter(page);
    await page.getByRole('button', { name: 'Reload current version' }).click();
    await expectFailure(
      page,
      'Your session expired. Sign in again to continue.',
    );
    await expect(
      page.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Alice microscopy study' }),
    ).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(
      'Understand cell morphology',
    );
    const settled = requests.length;
    await page.waitForTimeout(1500);
    expect(requests.length, 'no retry loop after the 401').toBe(settled);
    expect(settled).toBeLessThanOrEqual(2);
    // The private navigation and the connection data are gone with the session.
    await expect(
      page.getByRole('navigation', { name: 'Main navigation' }),
    ).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Google Drive');
  });
});
