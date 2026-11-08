import {
  test,
  expect,
  type BrowserContext,
  type Page,
  type Route,
} from '@playwright/test';
import type { ConnectionView } from '../../src/workspace/backend.js';
import {
  createProject,
  login,
  navigation,
  resetFixture,
  unknownProjectId,
  views,
} from './support.js';

// Workspace UX states: display names, state-aware actions, disabled reasons, error mapping,
// live-region announcements and URL routing.

test.beforeEach(async ({ request }) => {
  await resetFixture(request);
});

const card = (page: Page, provider: string) =>
  page.getByRole('region', { name: provider, exact: true });
const statusRegion = (page: Page) => page.locator('#status-region');
const alertRegion = (page: Page) => page.locator('#alert-region');

async function openConnections(page: Page) {
  await navigation(page, 'Connections').click();
  await expect(
    page.getByRole('heading', { name: 'Connections', level: 1 }),
  ).toBeVisible();
}
async function openProject(page: Page) {
  await navigation(page, 'Projects').click();
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(
    page.getByRole('heading', { name: 'Research workflows' }),
  ).toBeVisible();
}
/** Rewrites the connection list the browser receives, keeping the server's real IDs. */
async function withConnections(
  page: Page,
  change: (rows: ConnectionView[]) => ConnectionView[],
) {
  await page.route('**/workspace-api/connections', async (route: Route) => {
    const response = await route.fetch();
    const rows = (await response.json()) as ConnectionView[];
    await route.fulfill({ response, json: change(rows) });
  });
}

test.describe('connections', () => {
  test('show provider display names, sentence-case states and plain sync text', async ({
    page,
  }) => {
    await login(page);
    await openConnections(page);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'Google Drive',
      'Overleaf',
    ]);
    for (const provider of ['Google Drive', 'Overleaf']) {
      const c = card(page, provider);
      await expect(
        c.getByText('Reconnect required', { exact: true }),
      ).toBeVisible();
      await expect(c.getByText('Sync off', { exact: true })).toBeVisible();
      await expect(c.getByText('Never synced', { exact: true })).toBeVisible();
      await expect(c.getByText('Simulated', { exact: true })).toBeVisible();
    }
    const text = await page.locator('main').innerText();
    for (const raw of [
      'google-drive',
      'overleaf',
      'reconnect_required',
      'paused',
      'synthetic:selected-read',
    ])
      expect(text).not.toContain(raw);
  });

  test('offer only the actions valid for each state, with visible reasons for disabled ones', async ({
    page,
  }) => {
    await login(page);
    await openConnections(page);
    const drive = card(page, 'Google Drive');
    await expect(
      drive.getByRole('button', { name: 'Reconnect Google Drive' }),
    ).toBeEnabled();
    const enable = drive.getByRole('button', { name: 'Enable sync' });
    await expect(enable).toBeDisabled();
    await expect(enable).toHaveAccessibleDescription(
      'Reconnect Google Drive first.',
    );
    await expect(
      drive.getByText('Reconnect Google Drive first.', { exact: true }),
    ).toBeVisible();
    await expect(
      drive.getByRole('button', { name: 'Retry failed sync' }),
    ).toHaveCount(0);
    await expect(drive.getByRole('button', { name: 'Pause sync' })).toHaveCount(
      0,
    );

    await drive.getByRole('button', { name: 'Reconnect Google Drive' }).click();
    await expect(drive.getByText('Connected', { exact: true })).toBeVisible();
    await expect(
      drive.getByRole('button', { name: 'Reconnect Google Drive' }),
    ).toHaveCount(0);
    await expect(enable).toBeEnabled();
    await expect(
      drive.getByRole('button', { name: 'Disconnect', exact: true }),
    ).toBeEnabled();

    await enable.click();
    await expect(drive.getByText('Sync queued', { exact: true })).toBeVisible();
    await expect(
      drive.getByRole('button', { name: 'Pause sync' }),
    ).toBeEnabled();
    await expect(
      drive.getByRole('button', { name: 'Enable sync' }),
    ).toHaveCount(0);

    await drive
      .getByRole('button', { name: 'Disconnect', exact: true })
      .click();
    await expect(
      drive.getByText('Disconnected', { exact: true }),
    ).toBeVisible();
    await expect(
      drive.getByRole('button', { name: 'Connect Google Drive' }),
    ).toBeEnabled();
    await expect(
      drive.getByRole('button', { name: 'Disconnect', exact: true }),
    ).toHaveCount(0);
    await expect(
      drive.getByRole('button', { name: 'Enable sync' }),
    ).toHaveAccessibleDescription('Connect Google Drive first.');
  });

  test('show failed and partial sync with the retry action and readable problems only', async ({
    page,
  }) => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    await withConnections(page, (rows) =>
      rows.map((row, i) => ({
        ...row,
        status: 'active',
        syncEnabled: true,
        jobState: i === 0 ? 'failed' : 'partial',
        lastSuccessAt: i === 0 ? null : fiveMinutesAgo,
        errorCode: i === 0 ? 'RETRIES_EXHAUSTED' : 'UNMAPPED_INTERNAL_CODE',
      })),
    );
    await login(page);
    await openConnections(page);
    const drive = card(page, 'Google Drive'),
      overleaf = card(page, 'Overleaf');
    await expect(drive.getByText('Sync failed', { exact: true })).toBeVisible();
    await expect(
      drive.getByText('Last problem: Sync stopped after repeated failures.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      drive.getByRole('button', { name: 'Retry failed sync' }),
    ).toBeEnabled();
    await expect(
      overleaf.getByText('Last sync partly failed', { exact: true }),
    ).toBeVisible();
    await expect(overleaf.getByText('Last synced 5 minutes ago')).toBeVisible();
    await expect(
      overleaf.locator('time[datetime="' + fiveMinutesAgo + '"]'),
    ).toHaveCount(1);
    await expect(
      overleaf.getByText('Last partial failure: Sync reported a problem.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      overleaf.getByRole('button', { name: 'Retry failed sync' }),
    ).toBeEnabled();
    const text = await page.locator('main').innerText();
    expect(text).not.toContain('RETRIES_EXHAUSTED');
    expect(text).not.toContain('UNMAPPED_INTERNAL_CODE');
  });
});

test.describe('selected sources', () => {
  test('a disabled extraction explains why and links to the fix', async ({
    page,
  }) => {
    await login(page);
    await openProject(page);
    const reason = 'Source unavailable: reconnect Google Drive.';
    const extract = page.getByRole('button', { name: 'Extract suggestions' });
    await expect(extract).toBeDisabled();
    await expect(extract).toHaveAccessibleDescription(reason);
    const select = page.getByRole('checkbox', {
      name: 'Select Synthetic research notes',
    });
    await expect(select).toBeDisabled();
    await expect(select).toHaveAccessibleDescription(reason);
    await expect(page.getByText(reason, { exact: true })).toBeVisible();
    await expect(page.getByText('Unavailable', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Connection sync: Sync off · Never synced', {
        exact: true,
      }),
    ).toBeVisible();
    await page
      .locator('.source-row')
      .getByRole('button', { name: 'Go to Connections' })
      .click();
    await expect(page).toHaveURL(/\/workspace\/connections$/);
    await card(page, 'Google Drive')
      .getByRole('button', { name: 'Reconnect Google Drive' })
      .click();
    await expect(
      card(page, 'Google Drive').getByText('Connected', { exact: true }),
    ).toBeVisible();
    await openProject(page);
    await expect(extract).toHaveAccessibleDescription(
      'Select this source first.',
    );
    await expect(page.getByText('Available', { exact: true })).toBeVisible();
    await select.check();
    await expect(extract).toBeEnabled();
    await expect(extract).not.toHaveAttribute('aria-describedby', /.+/);
  });

  test('each selected source shows its connection sync state, including failures', async ({
    page,
  }) => {
    await withConnections(page, (rows) =>
      rows.map((row, i) =>
        i === 0
          ? {
              ...row,
              status: 'active',
              syncEnabled: true,
              jobState: 'failed',
              errorCode: 'QUOTA_EXCEEDED',
            }
          : row,
      ),
    );
    await login(page);
    await openProject(page);
    await expect(
      page.getByText('Connection sync: Sync failed · Never synced', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(
        'Last sync problem: The daily sync limit was reached. Sync resumes tomorrow. You can retry the sync. Use Connections to retry.',
        { exact: true },
      ),
    ).toBeVisible();
  });
});

test.describe('error mapping', () => {
  const cases = [
    {
      name: '403 refusal',
      status: 403,
      body: { code: 'FORBIDDEN' },
      message: 'This action was refused. Reload the page and try again.',
    },
    {
      name: '404',
      status: 404,
      body: { code: 'NOT_FOUND' },
      message:
        'This item was not found. It may have been deleted, or it is not available to your account.',
    },
    {
      name: '429',
      status: 429,
      body: {},
      message: 'Too many requests right now. Wait a moment and try again.',
    },
    {
      name: '503 with raw server text',
      status: 503,
      body: 'Internal failure DO_NOT_SHOW_THIS_DETAIL at line 12',
      message:
        'The workspace service is unavailable. Check your connection and try again in a moment.',
    },
    {
      name: '500 with an unknown code',
      status: 500,
      body: { code: 'DO_NOT_SHOW_THIS_CODE' },
      message:
        'The workspace service is unavailable. Check your connection and try again in a moment.',
    },
  ] as const;
  for (const c of cases)
    test(`a ${c.name} is shown as a specific, safe message`, async ({
      page,
    }) => {
      await login(page);
      await openConnections(page);
      await page.route('**/workspace-api/connections/*', (route) =>
        typeof c.body === 'string'
          ? route.fulfill({
              status: c.status,
              contentType: 'text/plain',
              body: c.body,
            })
          : route.fulfill({ status: c.status, json: c.body }),
      );
      await card(page, 'Google Drive')
        .getByRole('button', { name: 'Reconnect Google Drive' })
        .click();
      await expect(alertRegion(page)).toHaveText(c.message);
      await expect(
        page.locator('main').getByText(c.message, { exact: true }),
      ).toBeVisible();
      const text = await page.locator('body').innerText();
      expect(text).not.toContain('DO_NOT_SHOW_THIS');
      if (c.status === 403)
        expect(text).not.toContain('The workspace service is unavailable');
    });

  test('a network failure is reported as unavailable', async ({ page }) => {
    await login(page);
    await openConnections(page);
    await page.route('**/workspace-api/connections/*', (route) =>
      route.abort('failed'),
    );
    await card(page, 'Google Drive')
      .getByRole('button', { name: 'Reconnect Google Drive' })
      .click();
    await expect(alertRegion(page)).toHaveText(
      'The workspace service is unavailable. Check your connection and try again in a moment.',
    );
  });

  test('an expired session clears private data and asks to sign in again', async ({
    page,
  }) => {
    await login(page);
    await openConnections(page);
    await page.route('**/workspace-api/connections/*', (route) =>
      route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED' } }),
    );
    await card(page, 'Google Drive')
      .getByRole('button', { name: 'Reconnect Google Drive' })
      .click();
    const message = 'Your session expired. Sign in again to continue.';
    await expect(
      page.locator('main').getByText(message, { exact: true }),
    ).toBeVisible();
    await expect(alertRegion(page)).toHaveText(message);
    await expect(
      page.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Main navigation' }),
    ).toHaveCount(0);
    await expect(page.getByText('Google Drive')).toHaveCount(0);
  });
});

test.describe('live regions', () => {
  test('the page has exactly one polite status region and one assertive alert region', async ({
    page,
  }) => {
    await login(page);
    await expect(page.getByRole('status')).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(statusRegion(page)).toHaveAttribute('aria-live', 'polite');
    await expect(alertRegion(page)).toHaveAttribute('aria-live', 'assertive');
    await openProject(page);
    await expect(page.getByRole('status')).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(1);
  });

  test('workflow runs announce running and completion; saves and loads are announced', async ({
    page,
  }) => {
    await login(page);
    await openProject(page);
    await expect(statusRegion(page)).toHaveText(
      'Alice microscopy study loaded',
    );
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/workspace-api/projects/*/run/radar', async (route) => {
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await page.getByRole('button', { name: 'Run Research Radar' }).click();
    await expect(statusRegion(page)).toHaveText('Running Research Radar');
    release();
    await expect(statusRegion(page)).toHaveText(
      'Research Radar finished. Completed.',
    );
    await expect(
      page.getByText('Simulated result · Completed', { exact: true }),
    ).toBeVisible();

    await page.getByText('Edit project profile', { exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Context — optional, one fact per line' })
      .fill('A synthetic context line');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(statusRegion(page)).toHaveText('Project saved as version 2');
    await expect(alertRegion(page)).toHaveText('');
  });

  test('errors are announced assertively, not in the status region', async ({
    page,
  }) => {
    await login(page);
    await openProject(page);
    await page.route('**/workspace-api/projects/*/run/scout', (route) =>
      route.fulfill({ status: 409, json: { code: 'REVIEW_REQUIRED' } }),
    );
    await page.getByRole('button', { name: 'Run Collaborator Scout' }).click();
    const message =
      'Accepted context has an unavailable source. Review it before running a workflow.';
    await expect(alertRegion(page)).toHaveText(message);
    await expect(statusRegion(page)).not.toHaveText(message);
  });
});

test.describe('URL routing', () => {
  test('each view has its own URL and Back/Forward restore it', async ({
    page,
  }) => {
    await login(page);
    await expect(page).toHaveURL(/\/workspace$/);
    await navigation(page, 'Connections').click();
    await expect(page).toHaveURL(/\/workspace\/connections$/);
    await navigation(page, 'ChatGPT setup').click();
    await expect(page).toHaveURL(/\/workspace\/chatgpt$/);
    await openProject(page);
    await expect(page).toHaveURL(/\/workspace\/projects\/[0-9a-f-]{36}$/);
    const projectUrl = page.url();
    const h1 = page.locator('h1');

    await page.goBack();
    await expect(page).toHaveURL(/\/workspace$/);
    await expect(h1).toHaveText('Projects');
    await page.goBack();
    await expect(page).toHaveURL(/\/workspace\/chatgpt$/);
    await expect(h1).toHaveText('Connect RAi to ChatGPT');
    await expect(navigation(page, 'ChatGPT setup')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.goBack();
    await expect(h1).toHaveText('Connections');
    await page.goForward();
    await page.goForward();
    await page.goForward();
    await expect(page).toHaveURL(projectUrl);
    await expect(h1).toHaveText('Alice microscopy study');
    await expect(page).toHaveTitle('Alice microscopy study · RAi');
  });

  for (const view of views.slice(1))
    test(`reload restores the ${view.name} view`, async ({ page }) => {
      await view.open(page);
      await expect(page).toHaveURL(
        typeof view.path === 'string'
          ? new RegExp(view.path.replace(/\//g, '\\/') + '$')
          : view.path,
      );
      await page.reload();
      await expect(page.locator('h1')).toHaveText(view.h1);
      if (view.current)
        await expect(navigation(page, view.current)).toHaveAttribute(
          'aria-current',
          'page',
        );
    });

  test('a deep link survives sign-in and the skip link does not change the view', async ({
    page,
  }) => {
    await login(page);
    await openProject(page);
    const projectUrl = page.url();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/workspace$/);
    await page.goto(projectUrl);
    await expect(
      page.getByRole('navigation', { name: 'Main navigation' }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Use synthetic Alice' }).click();
    await expect(page.locator('h1')).toHaveText('Alice microscopy study');
    const skip = page.getByRole('link', { name: 'Skip to workspace' });
    // Focused programmatically: the link sits off-screen until focused, and WebKit leaves links
    // out of the Tab order by default.
    await skip.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(projectUrl + '#content');
    await expect(page.locator('main#content')).toBeFocused();
    await expect(page.locator('h1')).toHaveText('Alice microscopy study');
  });

  test('unknown, malformed and another user’s project IDs show not-found without data', async ({
    browser,
  }) => {
    const a = await browser.newContext(),
      b = await browser.newContext();
    try {
      const alice = await a.newPage(),
        bob = await b.newPage();
      await login(alice);
      await openProject(alice);
      const aliceUrl = alice.url();
      await login(bob, 'Bob');
      const aliceId = aliceUrl.split('/').at(-1)!;
      const lookup = bob.waitForResponse((response) =>
        response.url().endsWith('/workspace-api/projects/' + aliceId),
      );
      await bob.goto(aliceUrl);
      expect((await lookup).status()).toBe(404);
      await expect(
        bob.getByRole('heading', { name: 'Project not found', level: 1 }),
      ).toBeVisible();
      await expect(bob.getByText('Alice microscopy study')).toHaveCount(0);
      await expect(bob.getByText('Understand cell morphology')).toHaveCount(0);

      await bob.goto('/workspace/projects/' + unknownProjectId);
      await expect(bob.locator('h1')).toHaveText('Project not found');
      await bob.goto('/workspace/projects/not-a-project-id');
      await expect(bob.locator('h1')).toHaveText('Page not found');
      // Evaluation exists only in the live-Radar demo.
      await bob.goto('/workspace/evaluation');
      await expect(bob.locator('h1')).toHaveText('Page not found');
      await bob.getByRole('button', { name: 'Go to all projects' }).click();
      await expect(bob).toHaveURL(/\/workspace$/);
      await expect(
        bob.getByRole('heading', { name: 'Bob microscopy study' }),
      ).toBeVisible();
    } finally {
      await a.close();
      await b.close();
    }
  });

  test('view paths serve the same static shell with the workspace security headers', async ({
    request,
  }) => {
    const shell = await (await request.get('/workspace')).text();
    for (const path of [
      '/workspace/connections',
      '/workspace/chatgpt',
      '/workspace/evaluation',
      '/workspace/projects/' + unknownProjectId,
    ]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(await response.text()).toBe(shell);
      const headers = response.headers();
      expect(headers['content-security-policy']).toContain("script-src 'self'");
      expect(headers['cache-control']).toBe('no-store');
      expect(headers['x-content-type-options']).toBe('nosniff');
    }
    expect((await request.get('/workspace/unknown-view')).status()).toBe(404);
  });
});

test.describe('small fixes', () => {
  test('signed-out landing has no navigation, and the account name is capitalised', async ({
    page,
  }) => {
    await page.goto('/workspace');
    await expect(
      page.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Main navigation' }),
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Use synthetic Alice' }).click();
    await expect(
      page.getByText('Synthetic Alice', { exact: true }),
    ).toBeVisible();
  });

  test('an empty Context list says so, and checkboxes are spaced from their labels', async ({
    page,
  }) => {
    await login(page);
    await openProject(page);
    const profile = page.locator('#project-profile');
    await expect(
      profile.getByText('No context yet.', { exact: true }),
    ).toBeVisible();
    const consent = page.locator('label.check').filter({
      hasText: 'I am authorized to import this EML.',
    });
    const gap = await consent.evaluate((label) => {
      const box = label.querySelector('input')!.getBoundingClientRect();
      const text = label.querySelector('span')!.getBoundingClientRect();
      return text.left - box.right;
    });
    expect(gap).toBeGreaterThanOrEqual(8);
  });

  test('the skip link moves focus to the main content', async ({ page }) => {
    await login(page);
    const skip = page.getByRole('link', { name: 'Skip to workspace' });
    await expect(skip).toHaveAttribute('href', '#content');
    // Focused programmatically: the link sits off-screen until focused, and WebKit leaves links
    // out of the Tab order by default.
    await skip.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('main#content')).toBeFocused();
    await expect(page.locator('h1')).toHaveText('Projects');
  });
});

test.describe('a stale tab after the session changes elsewhere', () => {
  // The seeded projects share an aim, so Alice's private text must be unique to prove it is gone.
  const privateTitle = 'Alice private title',
    privateAim = 'Alice private aim';
  const aliceData = [
    privateTitle,
    privateAim,
    'Alice microscopy study',
    'Synthetic Alice',
  ];
  async function expectNoAliceData(page: Page) {
    const html = await page.content();
    for (const text of aliceData) expect(html).not.toContain(text);
  }
  /** Tab B shows Alice's project; tab A is the tab used to change the session. */
  async function twoTabs(context: BrowserContext, baseURL: string) {
    const tabA = await context.newPage();
    await login(tabA);
    const id = await createProject(tabA, baseURL, {
      title: privateTitle,
      aims: [privateAim],
      methods: ['A method'],
      keywords: ['a keyword'],
    });
    const tabB = await context.newPage();
    await tabB.goto('/workspace/projects/' + id);
    await expect(tabB.locator('h1')).toHaveText(privateTitle);
    await expect(tabB.getByText(privateAim, { exact: true })).toBeVisible();
    return { tabA, tabB };
  }
  async function switchToBob(tabA: Page) {
    await tabA.getByRole('button', { name: 'Sign out' }).click();
    await tabA.getByRole('button', { name: 'Use synthetic Bob' }).click();
    await expect(
      tabA.getByRole('heading', { name: 'Bob microscopy study' }),
    ).toBeVisible();
  }
  async function expectShowsBob(tabB: Page) {
    await expect(
      tabB.getByRole('heading', { name: 'Bob microscopy study' }),
    ).toBeVisible();
    await expect(
      tabB.getByText('Synthetic Bob', { exact: true }),
    ).toBeVisible();
    await expect(tabB).toHaveURL(/\/workspace$/);
    await expect(tabB).toHaveTitle('Projects · RAi');
    await expectNoAliceData(tabB);
  }
  const showTab = (page: Page) =>
    page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  test('reloading the open project clears the old account and shows the current one', async ({
    context,
    baseURL,
  }) => {
    const { tabA, tabB } = await twoTabs(context, baseURL!);
    await switchToBob(tabA);
    await tabB.getByRole('button', { name: 'Reload current version' }).click();
    await expectShowsBob(tabB);
    await expect(tabB.locator('#status-region')).toHaveText(
      'The signed-in account changed. Showing its projects.',
    );
    await expect(tabB.locator('#alert-region')).toHaveText('');
  });

  test('a refused write clears the old account', async ({
    context,
    baseURL,
  }) => {
    const { tabA, tabB } = await twoTabs(context, baseURL!);
    await switchToBob(tabA);
    await tabB.getByRole('button', { name: 'Run Research Radar' }).click();
    await expectShowsBob(tabB);
  });

  test('showing the tab clears the old account with no click, using one request', async ({
    context,
    baseURL,
  }) => {
    const { tabA, tabB } = await twoTabs(context, baseURL!);
    await switchToBob(tabA);
    let checks = 0;
    tabB.on('request', (request) => {
      if (request.url().endsWith('/workspace-api/session')) checks++;
    });
    await tabB.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(
        new PageTransitionEvent('pageshow', { persisted: true }),
      );
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expectShowsBob(tabB);
    expect(checks).toBe(1);
  });

  test('a back/forward cache restore clears a tab whose session ended', async ({
    context,
    baseURL,
  }) => {
    const { tabA, tabB } = await twoTabs(context, baseURL!);
    await tabA.getByRole('button', { name: 'Sign out' }).click();
    await expect(
      tabA.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    await tabB.evaluate(() =>
      window.dispatchEvent(
        new PageTransitionEvent('pageshow', { persisted: true }),
      ),
    );
    await expect(
      tabB.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    await expect(
      tabB.getByRole('navigation', { name: 'Main navigation' }),
    ).toHaveCount(0);
    await expect(
      tabB
        .locator('main')
        .getByText('Your session expired. Sign in again to continue.', {
          exact: true,
        }),
    ).toBeVisible();
    await expectNoAliceData(tabB);
  });

  test('a normal page load does not trigger an extra check', async ({
    page,
  }) => {
    await login(page);
    let checks = 0;
    page.on('request', (request) => {
      if (request.url().endsWith('/workspace-api/session')) checks++;
    });
    await page.evaluate(() =>
      window.dispatchEvent(
        new PageTransitionEvent('pageshow', { persisted: false }),
      ),
    );
    await page.waitForTimeout(500);
    expect(checks).toBe(0);
  });

  test('a project deleted elsewhere by the same user shows not-found and stays signed in', async ({
    context,
    baseURL,
  }) => {
    const { tabA, tabB } = await twoTabs(context, baseURL!);
    const id = tabB.url().split('/').at(-1)!;
    const session = (await (
      await tabA.request.get('/workspace-api/session')
    ).json()) as { csrfToken: string };
    const deleted = await tabA.request.delete('/workspace-api/projects/' + id, {
      headers: { origin: baseURL!, 'x-csrf-token': session.csrfToken },
      data: { expectedVersion: 1 },
    });
    expect(deleted.ok()).toBe(true);
    await tabB.getByRole('button', { name: 'Reload current version' }).click();
    await expect(tabB.locator('h1')).toHaveText('Project not found');
    await expect(tabB.getByText(privateAim)).toHaveCount(0);
    await expect(tabB.getByText(privateTitle)).toHaveCount(0);
    await expect(
      tabB.getByText('Synthetic Alice', { exact: true }),
    ).toBeVisible();
    await expect(tabB.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expect(tabB.locator('#alert-region')).toHaveText('');
  });

  for (const failure of [
    {
      name: 'network error',
      fail: (route: Route) => route.abort('failed'),
    },
    {
      name: 'server error',
      fail: (route: Route) => route.fulfill({ status: 503, json: {} }),
    },
  ])
    test(`a session check that fails with a ${failure.name} keeps the view and the sign-in`, async ({
      page,
    }) => {
      await login(page);
      await openProject(page);
      let checks = 0;
      await page.route('**/workspace-api/session', (route) => {
        checks++;
        return failure.fail(route);
      });
      await showTab(page);
      await expect.poll(() => checks).toBe(1);
      await page.waitForTimeout(300);
      expect(checks).toBe(1);
      await expect(page.locator('h1')).toHaveText('Alice microscopy study');
      await expect(
        page.getByRole('button', { name: 'Sign out' }),
      ).toBeVisible();
      await expect(page.locator('#alert-region')).toHaveText('');
    });
});

test.describe('direction isolation of untrusted text', () => {
  test('a right-to-left override in one keyword cannot reorder the rest of the line', async ({
    page,
    baseURL,
  }) => {
    await login(page);
    await createProject(page, baseURL!, {
      title: 'Isolation check',
      aims: ['An aim'],
      methods: ['A method'],
      keywords: ['first\u202Eoverride', 'second', 'third'],
    });
    await page.reload();
    const line = page
      .locator('.project-card')
      .filter({ hasText: 'Isolation check' })
      .locator('.card-keywords');
    await expect(line).toHaveText(
      'Keywords: first\u202Eoverride, second, third',
    );
    const values = line.locator('bdi');
    await expect(values).toHaveCount(3);
    const layout = await values.evaluateAll((nodes) =>
      nodes.map((node) => ({
        bidi: getComputedStyle(node).unicodeBidi,
        left: node.getBoundingClientRect().left,
        top: node.getBoundingClientRect().top,
      })),
    );
    for (const value of layout) expect(value.bidi).toBe('isolate');
    // The values keep their reading order on the line: an override would have flipped it.
    const [first, second, third] = layout;
    expect(second!.top).toBe(first!.top);
    expect(third!.top).toBe(first!.top);
    expect(first!.left).toBeLessThan(second!.left);
    expect(second!.left).toBeLessThan(third!.left);
  });

  test('labels and joined lists isolate each source and result value', async ({
    page,
  }) => {
    await login(page);
    await openProject(page);
    await page.route('**/workspace-api/projects/*/run/radar', (route) =>
      route.fulfill({
        json: {
          mode: 'offline',
          status: 'partial',
          retrieval: { status: 'partial' },
          recommendations: [
            {
              paper: { title: 'A paper', authors: ['One', 'Two'], year: 2026 },
              explanation: 'A reason',
              fit: 'close',
              evidence: [{ reference: 'ref-a' }, { reference: 'ref-b' }],
            },
          ],
          evidence: [{ id: 'E1', source: { reference: 'ref-a' } }],
        },
      }),
    );
    await expect(page.locator('.source-title bdi')).toHaveText(
      'Synthetic research notes',
    );
    await expect(page.locator('.source-meta bdi')).toHaveText('fixture-r1');
    await page.getByRole('button', { name: 'Run Research Radar' }).click();
    const output = page.locator('#project-workflows');
    await expect(output.getByText('Retrieval: partial')).toHaveCount(1);
    for (const value of ['One', 'Two', 'A reason', 'close', 'ref-a', 'ref-b'])
      await expect(
        output.locator('article bdi').filter({ hasText: value }),
      ).toHaveCount(1);
    await expect(output.locator('details bdi').first()).toHaveText('E1');
  });
});
