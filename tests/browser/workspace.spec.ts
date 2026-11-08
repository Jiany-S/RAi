import { test, expect, type Page } from '@playwright/test';
import type { FactProposal } from '../../src/domain/project-memory/contracts.js';

test.beforeEach(async ({ request }) => {
  const reset = await request.post('/fixture/reset', {
    headers: { origin: 'http://127.0.0.1:4317' },
    data: {},
  });
  expect(reset.ok()).toBe(true);
});

test('sign-out follows the server-provided HTTPS identity-provider logout', async ({
  page,
}) => {
  await login(page);
  await page.route('**/workspace-api/logout', async (route) => {
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.fulfill({
      response,
      json: { loggedOut: true, redirect: 'https://id.example/logout' },
    });
  });
  await page.route('https://id.example/logout', async (route) => {
    await route.fulfill({
      contentType: 'text/html',
      body: '<h1>Identity-provider logout fixture</h1>',
    });
  });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('https://id.example/logout');
  await expect(page.getByRole('heading')).toHaveText(
    'Identity-provider logout fixture',
  );
});

test('readable results retain partial retrieval and never execute unsafe titles or links', async ({
  page,
}) => {
  let dialogs = 0;
  page.on('dialog', (dialog) => {
    dialogs++;
    void dialog.dismiss();
  });
  await login(page);
  await page.getByRole('button', { name: 'Open project' }).click();
  await page.route('**/workspace-api/projects/*/run/radar', (route) =>
    route.fulfill({
      json: {
        mode: 'offline',
        status: 'partial',
        retrieval: { status: 'partial', warnings: ['PARTIAL_RETRIEVAL'] },
        recommendations: [
          {
            paper: {
              title: '<img src=x onerror=alert(1)>',
              url: 'javascript:alert(1)',
            },
            explanation: {
              text: 'A source-backed explanation with incomplete retrieval',
            },
          },
        ],
      },
    }),
  );
  await page.getByRole('button', { name: 'Run Research Radar' }).click();
  await expect(
    page.getByText('Retrieval: partial', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('PARTIAL_RETRIEVAL', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: '<img src=x onerror=alert(1)>' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /View source/ })).toHaveCount(0);
  expect(dialogs).toBe(0);
});

test('late responses cannot repopulate a prior account after logout and account switch', async ({
  page,
}) => {
  await login(page);
  let release!: () => void, started!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    started = resolve;
  });
  let first = true;
  await page.route('**/workspace-api/projects', async (route) => {
    if (!first) {
      await route.continue();
      return;
    }
    first = false;
    const response = await route.fetch();
    started();
    await held;
    await route.fulfill({ response }).catch(() => undefined);
  });
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await pending;
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Use synthetic Bob' }).click();
  await expect(
    page.getByRole('heading', { name: 'Bob microscopy study' }),
  ).toBeVisible();
  release();
  await expect(
    page.getByRole('heading', { name: 'Alice microscopy study' }),
  ).toHaveCount(0);
  expect((await page.context().storageState()).origins).toEqual([]);
});

async function login(page: Page, user = 'Alice') {
  await page.goto('/workspace');
  await page.getByRole('button', { name: 'Use synthetic ' + user }).click();
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true }),
  ).toBeVisible();
}

test('changed facts offer an unchecked replacement choice and submit only the chosen older fact', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await page
    .getByRole('button', { name: 'Reconnect Google Drive' })
    .first()
    .click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  const olderId = '00000000-0000-4000-8000-000000000042';
  await page.route('**/workspace-api/projects/*/proposals', async (route) => {
    const response = await route.fetch();
    const rows: FactProposal[] = await response.json();
    const aim = rows.find((row) => row.field === 'aims');
    await route.fulfill({
      response,
      json: aim
        ? [
            ...rows,
            {
              ...aim,
              id: olderId,
              text: 'Earlier microscopy aim',
              state: 'accepted',
              available: false,
            },
          ]
        : rows,
    });
  });
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'Open project' }).click();
  await page
    .getByRole('checkbox', { name: 'Select Synthetic research notes' })
    .check();
  await page.getByRole('button', { name: 'Extract suggestions' }).click();
  const choice = page.getByRole('checkbox', {
    name: 'Replace Earlier microscopy aim',
  });
  await expect(choice).not.toBeChecked();
  await choice.check();
  // UI intent only; the service/route/PostgreSQL tests exercise actual replacement.
  await page.route('**/workspace-api/projects/*/reviews', (route) =>
    route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT' } }),
  );
  const request = page.waitForRequest('**/workspace-api/projects/*/reviews');
  await page
    .locator('article.proposal')
    .filter({ hasText: 'Map microscopy changes' })
    .getByRole('button', { name: 'Accept fact' })
    .click();
  expect((await request).postDataJSON()).toMatchObject({
    decision: 'accept',
    replaces: [olderId],
  });
});

test('an active Google source can be selected again when deselection reports it unavailable', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await page
    .getByRole('button', { name: 'Reconnect Google Drive' })
    .first()
    .click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await page.route('**/workspace-api/projects/*/documents', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: body.map((doc: { selected: boolean }) => ({
        ...doc,
        ...(!doc.selected ? { available: false } : {}),
      })),
    });
  });
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'Open project' }).click();
  const select = page.getByRole('checkbox', {
    name: 'Select Synthetic research notes',
  });
  const extract = page.getByRole('button', { name: 'Extract suggestions' });
  await expect(select).toBeEnabled();
  await select.check();
  await expect(extract).toBeEnabled();
  await select.uncheck();
  await expect(extract).toBeDisabled();
  await expect(select).not.toBeChecked();
  await expect(select).toBeEnabled();
  await select.check();
  await expect(extract).toBeEnabled();
});
test('removing unavailable source-backed Context restores workflow access', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await page
    .getByRole('button', { name: 'Reconnect Google Drive' })
    .first()
    .click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'Open project' }).click();
  await page
    .getByRole('checkbox', { name: 'Select Synthetic research notes' })
    .check();
  await page.getByRole('button', { name: 'Extract suggestions' }).click();
  await page
    .locator('article.proposal')
    .filter({
      hasText: '<img src=x onerror=alert(1)> is untrusted source text',
    })
    .getByRole('button', { name: 'Accept fact' })
    .click();
  await expect(
    page.getByText(
      'Version 2 · Review sources before they become project context.',
    ),
  ).toBeVisible();
  await page
    .getByRole('checkbox', { name: 'Select Synthetic research notes' })
    .uncheck();
  await expect(
    page.getByRole('checkbox', { name: 'Select Synthetic research notes' }),
  ).not.toBeChecked();
  await page.getByRole('button', { name: 'Run Research Radar' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Accepted context has an unavailable source',
  );
  await page.getByText('Edit project profile', { exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Context — optional, one fact per line' })
    .fill('');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(
    page.getByText(
      'Version 3 · Review sources before they become project context.',
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Run Research Radar' }).click();
  await expect(
    page.getByRole('heading', { name: 'radar results' }),
  ).toBeVisible();
});
test('selected source → explicit review → authorized memory → workflows and feedback', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await page
    .getByRole('button', { name: 'Reconnect Google Drive' })
    .first()
    .click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'Open project' }).click();
  await page
    .getByRole('checkbox', { name: 'Select Synthetic research notes' })
    .check();
  await expect(
    page.getByRole('button', { name: 'Extract suggestions' }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Extract suggestions' }).click();
  await expect(
    page.getByText('Map microscopy changes', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Accept fact' }).first().click();
  await expect(
    page.getByText(
      'Version 2 · Review sources before they become project context.',
    ),
  ).toBeVisible();
  await page
    .getByRole('textbox', { name: 'Search accepted, available facts' })
    .fill('microscopy');
  await page.getByRole('button', { name: 'Search memory' }).click();
  await expect(
    page.getByText('Map microscopy changes · L2', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Run Research Radar' }).click();
  await expect(
    page.getByRole('heading', { name: 'radar results' }),
  ).toBeVisible();
  await page
    .getByRole('textbox', { name: 'Authorized manual EML for Inbox' })
    .fill('Subject: synthetic\n\nA permitted fixture message');
  await page
    .getByRole('checkbox', { name: 'I am authorized to import this EML.' })
    .check();
  await page.getByRole('button', { name: 'Run Academic Inbox' }).click();
  await expect(
    page.getByRole('heading', { name: 'inbox results' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Run Collaborator Scout' }).click();
  await expect(
    page.getByRole('heading', { name: 'scout results' }),
  ).toBeVisible();
  await page
    .getByRole('button', {
      name: 'Acknowledge these recommendations are shown',
    })
    .click();
  await expect(
    page.getByRole('button', { name: 'Display acknowledged' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Save rating' }).click();
  await expect(
    page.getByText(
      'Feedback recorded. A rating is not a verified research outcome.',
    ),
  ).toBeVisible();
  await page.screenshot({
    path: 'results/workspace-desktop.png',
    fullPage: true,
  });
});
test('two browser contexts cannot read another user’s projects and logout clears private UI', async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext();
  try {
    const alice = await a.newPage(),
      bob = await b.newPage();
    await login(alice);
    await login(bob, 'Bob');
    await expect(
      bob.getByRole('heading', { name: 'Alice microscopy study' }),
    ).toHaveCount(0);
    const projects = (await (
      await a.request.get('/workspace-api/projects')
    ).json()) as { id: string }[];
    expect(
      (
        await b.request.get('/workspace-api/projects/' + projects[0]!.id)
      ).status(),
    ).toBe(404);
    await alice.getByRole('button', { name: 'Sign out' }).click();
    await expect(
      alice.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    await expect(
      alice.getByRole('heading', { name: 'Alice microscopy study' }),
    ).toHaveCount(0);
    await expect
      .poll(async () =>
        (await a.request.get('/workspace-api/projects')).status(),
      )
      .toBe(401);
    expect((await a.storageState()).origins).toEqual([]);
  } finally {
    await a.close();
    await b.close();
  }
});
test.describe('mobile viewport', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('mobile navigation, valid project creation and deletion are usable with keyboard', async ({
    page,
  }) => {
    await login(page);
    await page
      .getByRole('textbox', { name: 'Project title' })
      .fill('Mobile fixture project');
    await page
      .getByRole('textbox', { name: 'Aims — one per line' })
      .fill('Track cells');
    await page
      .getByRole('textbox', { name: 'Methods — one per line' })
      .fill('Microscopy');
    await page
      .getByRole('textbox', { name: 'Keywords — one per line' })
      .fill('cells');
    await page.getByRole('button', { name: 'Create project' }).focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('heading', {
        name: 'Mobile fixture project',
        exact: true,
      }),
    ).toBeVisible();
    await page.screenshot({
      path: 'results/workspace-mobile.png',
      fullPage: true,
    });
    await page.getByText('Delete project', { exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Type DELETE to confirm' })
      .fill('DELETE');
    await page.getByRole('button', { name: 'Delete this project' }).click();
    await expect(
      page.getByRole('heading', { name: 'Projects', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Mobile fixture project' }),
    ).toHaveCount(0);
  });
});
test('source instructions stay text and disconnect blocks derived context and workflows', async ({
  page,
}) => {
  let dialogs = 0;
  page.on('dialog', (dialog) => {
    dialogs++;
    void dialog.dismiss();
  });
  await login(page);
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await page
    .getByRole('button', { name: 'Reconnect Google Drive' })
    .first()
    .click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'Open project' }).click();
  await page
    .getByRole('checkbox', { name: 'Select Synthetic research notes' })
    .check();
  await expect(
    page.getByRole('button', { name: 'Extract suggestions' }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Extract suggestions' }).click();
  await expect(
    page.getByText('<img src=x onerror=alert(1)> is untrusted source text', {
      exact: true,
    }),
  ).toBeVisible();
  expect(dialogs).toBe(0);
  await page.getByRole('button', { name: 'Accept fact' }).first().click();
  await expect(
    page.getByText(
      'Version 2 · Review sources before they become project context.',
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Connections', exact: true }).click();
  await page
    .getByRole('button', { name: 'Disconnect', exact: true })
    .first()
    .click();
  await expect(page.getByText('Disconnected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'Open project' }).click();
  await page.getByRole('button', { name: 'Run Collaborator Scout' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Accepted context has an unavailable source',
  );
  expect(dialogs).toBe(0);
});
