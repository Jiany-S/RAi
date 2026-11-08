/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { test, expect, type Page } from '@playwright/test';
import { login, navigation, resetFixture } from './support.js';
import {
  API,
  describeFocus,
  pageCsrf,
  projectsOf,
  writeHeaders,
} from './security-support.js';

// S3-07 / S3-10 browser journeys: reconnect-required and revoked sources, the no-send and
// no-proof boundary, and a keyboard-only research journey. The existing workspace spec covers a
// disconnect blocking Collaborator Scout through accepted Context; this file covers the visible
// reconnect-required states, the other workflows, review controls, memory search and the source API.

test.beforeEach(async ({ request }) => {
  await resetFixture(request);
});

const blocked =
  'Accepted context has an unavailable source. Review it before running a workflow.';

async function openProject(page: Page) {
  await navigation(page, 'Projects').click();
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(
    page.getByRole('heading', { name: 'Research workflows' }),
  ).toBeVisible();
}

async function connectFirstSource(page: Page) {
  await navigation(page, 'Connections').click();
  await page
    .getByRole('button', { name: /^(Reconnect|Connect) Google Drive$/ })
    .click();
  await expect(
    page.locator('main').getByText('Connected', { exact: true }),
  ).toBeVisible();
}

async function runAll(page: Page) {
  const results: Record<string, string> = {};
  for (const [label, kind, heading] of [
    ['Run Research Radar', 'radar', 'Research Radar results'],
    ['Run Academic Inbox', 'inbox', 'Academic Inbox results'],
    ['Run Collaborator Scout', 'scout', 'Collaborator Scout results'],
  ] as const) {
    if (label === 'Run Academic Inbox') {
      await page
        .getByRole('textbox', { name: 'Authorized manual EML for Inbox' })
        .fill('Subject: synthetic\n\nA permitted fixture message');
      const consent = page.getByRole('checkbox', {
        name: 'I am authorized to import this EML.',
      });
      if (!(await consent.isChecked())) await consent.check();
    }
    const answer = page.waitForResponse('**/run/' + kind);
    await page.getByRole('button', { name: label }).click();
    if ((await answer).ok()) {
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      results[label] = 'ran';
    } else {
      const notice = page.locator('main .notice-error');
      await expect(notice).toBeVisible();
      await expect(page.getByRole('alert')).toHaveText(
        (await notice.textContent()) ?? '',
      );
      results[label] = (await notice.textContent()) ?? '';
    }
  }
  return results;
}

test.describe('reconnect-required and revoked sources', () => {
  test('a source that needs reconnecting is flagged on every view and cannot be used', async ({
    page,
  }) => {
    await login(page);
    // Projects: the summary counts both fixture sources as unavailable and asks for reconnection.
    const summary = page.locator('.summary-row');
    await expect(summary).toContainText('2sources unavailable');
    await expect(summary.getByText('Needs reconnecting')).toBeVisible();
    // Connections: each card shows the state and the sync controls stay disabled.
    await navigation(page, 'Connections').click();
    const main = page.locator('main');
    await expect(
      main.getByText('Reconnect required', { exact: true }),
    ).toHaveCount(2);
    await expect(main).not.toContainText('reconnect_required');
    const enable = page.getByRole('button', {
      name: 'Enable sync',
      exact: true,
    });
    await expect(enable).toHaveCount(2);
    for (const control of await enable.all())
      await expect(control).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Retry failed sync', exact: true }),
    ).toHaveCount(0);
    // Project: the document is marked unavailable and cannot be selected or extracted.
    await openProject(page);
    await expect(page.locator('.source-row .source-title')).toHaveText(
      'Synthetic research notes',
    );
    await expect(page.locator('.source-row .source-meta')).toContainText(
      'Unavailable',
    );
    await expect(
      page.getByRole('checkbox', { name: 'Select Synthetic research notes' }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Extract suggestions' }),
    ).toBeDisabled();
    await expect(page.locator('.glance .attention')).toContainText(
      '1 source unavailable',
    );
    // The server refuses the same actions whatever the UI shows.
    const csrf = await pageCsrf(page);
    const [project] = await projectsOf(page.request);
    const docs = (await (
      await page.request.get(API + '/projects/' + project!.id + '/documents')
    ).json()) as { id: string }[];
    for (const [path, data] of [
      ['/selections', { documentId: docs[0]!.id, selected: true }],
      ['/ingest', { documentId: docs[0]!.id, expectedProjectVersion: 1 }],
    ] as const) {
      const response = await page.request.post(
        API + '/projects/' + project!.id + path,
        { headers: writeHeaders(csrf), data },
      );
      expect(response.status(), path).toBe(409);
      expect(await response.json()).toEqual({ code: 'SOURCE_UNAVAILABLE' });
    }
  });

  test('disconnecting after review withdraws the facts, blocks every workflow and is not undone by reconnecting', async ({
    page,
  }) => {
    await login(page);
    await connectFirstSource(page);
    await openProject(page);
    await page
      .getByRole('checkbox', { name: 'Select Synthetic research notes' })
      .check();
    await page.getByRole('button', { name: 'Extract suggestions' }).click();
    await page
      .locator('article.proposal')
      .filter({ hasText: 'Map microscopy changes' })
      .getByRole('button', { name: 'Accept fact' })
      .click();
    await expect(
      page.getByText(
        'Version 2 · Review sources before they become project context.',
      ),
    ).toBeVisible();
    const csrf = await pageCsrf(page);
    const [project] = await projectsOf(page.request);
    const docId = (
      (await (
        await page.request.get(API + '/projects/' + project!.id + '/documents')
      ).json()) as { id: string }[]
    )[0]!.id;

    await navigation(page, 'Connections').click();
    await page
      .getByRole('button', { name: 'Disconnect', exact: true })
      .first()
      .click();
    await expect(
      page.locator('main').getByText('Disconnected', { exact: true }),
    ).toBeVisible();
    await expect(page.locator('main')).not.toContainText('revoked');
    await expect(
      page.getByRole('button', { name: 'Enable sync', exact: true }).first(),
    ).toBeDisabled();

    await openProject(page);
    const select = page.getByRole('checkbox', {
      name: 'Select Synthetic research notes',
    });
    await expect(select).not.toBeChecked();
    await expect(select).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Extract suggestions' }),
    ).toBeDisabled();
    // Every suggestion is marked unavailable and none can be accepted or rejected.
    const proposals = page.locator('article.proposal');
    expect(await proposals.count()).toBeGreaterThan(0);
    for (const card of await proposals.all())
      await expect(card.locator('.reason')).toContainText('Source unavailable');
    await expect(page.getByRole('button', { name: 'Accept fact' })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole('button', { name: 'Reject suggestion' }),
    ).toHaveCount(0);
    // Reviewed memory no longer returns the withdrawn fact.
    await page
      .getByRole('textbox', { name: 'Search accepted, available facts' })
      .fill('microscopy');
    await page.getByRole('button', { name: 'Search memory' }).click();
    await expect(
      page.getByText('No matching reviewed and available facts.'),
    ).toBeVisible();
    // All three workflows are blocked, not only Scout.
    expect(await runAll(page)).toEqual({
      'Run Research Radar': blocked,
      'Run Academic Inbox': blocked,
      'Run Collaborator Scout': blocked,
    });
    // The source API refuses the revoked document.
    for (const [path, data] of [
      ['/selections', { documentId: docId, selected: true }],
      ['/ingest', { documentId: docId, expectedProjectVersion: 2 }],
    ] as const) {
      const response = await page.request.post(
        API + '/projects/' + project!.id + path,
        { headers: writeHeaders(csrf), data },
      );
      expect(response.status(), path).toBe(409);
    }

    // Reconnecting makes the document selectable again but does not restore the accepted fact.
    await connectFirstSource(page);
    await openProject(page);
    await expect(select).toBeEnabled();
    await expect(select).not.toBeChecked();
    expect(await runAll(page)).toEqual({
      'Run Research Radar': blocked,
      'Run Academic Inbox': blocked,
      'Run Collaborator Scout': blocked,
    });
  });
});

test.describe('no sending and no proof issuance', () => {
  const forbidden =
    /\b(send|sent|e-?mail|mail|deliver|reply|forward|publish|share|issue|proof|approve|sign[ -]?off|review secret)\b/i;

  async function controlNames(page: Page) {
    return page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          'button, a[href], summary, input[type=submit], input[type=button], [role=button], [role=link]',
        ),
      ].map((el) =>
        (el.getAttribute('aria-label') ?? el.textContent ?? '').trim(),
      ),
    );
  }

  test('no control on any view offers sending mail or issuing a review proof', async ({
    page,
  }) => {
    const seen: string[] = [];
    await page.goto('/workspace');
    await expect(
      page.getByRole('button', { name: 'Use synthetic Alice' }),
    ).toBeVisible();
    seen.push(...(await controlNames(page)));
    await login(page);
    seen.push(...(await controlNames(page)));
    for (const view of ['Connections', 'ChatGPT setup'] as const) {
      await navigation(page, view).click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      seen.push(...(await controlNames(page)));
    }
    await openProject(page);
    expect(await runAll(page)).toEqual({
      'Run Research Radar': 'ran',
      'Run Academic Inbox': 'ran',
      'Run Collaborator Scout': 'ran',
    });
    seen.push(...(await controlNames(page)));
    expect(seen.length).toBeGreaterThan(20);
    expect(seen.filter((name) => forbidden.test(name))).toEqual([]);
    await expect(page.locator('a[href^="mailto:" i]')).toHaveCount(0);
    await expect(page.locator('form[action]')).toHaveCount(0);
  });

  test('the Inbox result is labelled as an internal, unsent draft awaiting review', async ({
    page,
  }) => {
    await login(page);
    await openProject(page);
    await expect(
      page.getByText(
        'Results retain evidence, uncertainty and execution mode. Internal drafts cannot send mail.',
      ),
    ).toBeVisible();
    const response = page.waitForResponse('**/run/inbox');
    await page
      .getByRole('textbox', { name: 'Authorized manual EML for Inbox' })
      .fill('Subject: synthetic\n\nPlease reply to confirm the meeting.');
    await page
      .getByRole('checkbox', { name: 'I am authorized to import this EML.' })
      .check();
    await page.getByRole('button', { name: 'Run Academic Inbox' }).click();
    const body = (await (await response).json()) as Record<string, unknown>;
    await expect(
      page.getByRole('heading', { name: 'Academic Inbox results' }),
    ).toBeVisible();
    await expect(
      page.getByText('Simulated result · Pending review', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        'Synthetic internal draft. No human review or delivery occurred.',
        { exact: true },
      ),
    ).toBeVisible();
    expect(body.status).toBe('pending_review');
    expect(JSON.stringify(body)).not.toMatch(/proof|secret|token|sent/i);
  });

  test('no API route sends mail, issues a review proof or exposes a review secret', async ({
    page,
  }) => {
    await login(page);
    const csrf = await pageCsrf(page);
    const [project] = await projectsOf(page.request);
    const p = '/projects/' + project!.id;
    const probes = [
      p + '/run/send',
      p + '/run/email',
      p + '/run/proof',
      p + '/run/review',
      p + '/run/deliver',
      '/scout/proof',
      '/scout/send',
      '/send',
      '/email',
      '/drafts/send',
      p + '/drafts/send',
      p + '/drafts/00000000-0000-4000-8000-000000000001/send',
      p + '/drafts/00000000-0000-4000-8000-000000000001/approve',
      '/reviews/proof',
      '/review-proofs',
      '/proofs',
      p + '/review-proof',
      p + '/reviews/proof',
    ];
    for (const path of probes) {
      const post = await page.request.post(API + path, {
        headers: writeHeaders(csrf),
        data: { expectedProjectVersion: 1, authorized: true, eml: 'x' },
      });
      expect([400, 404], 'POST ' + path).toContain(post.status());
    }
    for (const path of [
      '/review-secret',
      '/review/secret',
      '/proofs',
      p + '/drafts',
      '/config',
      '/env',
    ]) {
      const get = await page.request.get(API + path);
      expect(get.status(), 'GET ' + path).toBe(404);
    }
    // The session and bootstrap payloads carry only what the client needs.
    const session = (await (
      await page.request.get(API + '/session')
    ).json()) as object;
    expect(Object.keys(session).sort()).toEqual(
      ['csrfToken', 'expiresAt', 'mode', 'name'].sort(),
    );
    const bootstrap = (await (
      await page.request.get(API + '/bootstrap')
    ).json()) as object;
    expect(Object.keys(bootstrap).sort()).toEqual(['loginPath', 'mode']);
  });
});

/** Presses Tab (or Shift+Tab) until the focused element's name matches, checking each stop. */
async function tabTo(
  page: Page,
  name: string,
  browserName: string,
  key: 'Tab' | 'Shift+Tab' = 'Tab',
) {
  const stops: string[] = [];
  for (let i = 0; i < 120; i++) {
    await page.keyboard.press(key);
    const focus = await page.evaluate(describeFocus);
    if (focus.name === '(body)') continue;
    stops.push(focus.name);
    expect(
      focus.visibleRing,
      `no visible focus indicator on "${focus.name}"`,
    ).toBe(true);
    // WebKit does not scroll a focused control into view during a Tab walk (see a11y.spec.ts).
    if (browserName !== 'webkit')
      expect(focus.inViewport, `"${focus.name}" is focused off screen`).toBe(
        true,
      );
    if (focus.name === name) return stops;
  }
  throw new Error(
    `"${name}" was not reached by ${key}; stops: ${stops.join(' | ')}`,
  );
}

test('keyboard only: sign in, open a project, run a workflow, read the result and sign out', async ({
  page,
  browserName,
}) => {
  await page.goto('/workspace');
  await expect(
    page.getByRole('button', { name: 'Use synthetic Alice' }),
  ).toBeVisible();
  await tabTo(page, 'Use synthetic Alice', browserName);
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true }),
  ).toBeVisible();

  await tabTo(page, 'Open project', browserName);
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Research workflows' }),
  ).toBeVisible();

  await tabTo(page, 'Run Research Radar', browserName);
  await page.keyboard.press('Enter');
  const heading = page.getByRole('heading', { name: 'Research Radar results' });
  await expect(heading).toBeVisible();
  // Focus moves to the results heading so the result is announced and read from its start.
  await expect(heading).toBeFocused();
  expect((await page.evaluate(describeFocus)).inViewport).toBe(true);
  await expect(
    page.getByText('Simulated result · Completed', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      'Synthetic paper-ranking UI example. No live retrieval occurred.',
      { exact: true },
    ),
  ).toBeVisible();

  // The next Tab stop is inside the results: the execution details disclosure.
  const stops = await tabTo(page, 'Execution details', browserName);
  expect(stops).toEqual(['Execution details']);
  await page.keyboard.press('Enter');
  await expect(page.locator('#project-workflows pre')).toBeVisible();
  await expect(page.locator('#project-workflows pre')).toContainText(
    '"mode": "synthetic_fixture"',
  );

  await tabTo(page, 'Sign out', browserName, 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Use synthetic Alice' }),
  ).toBeVisible();
  await expect(page.locator('body')).not.toContainText(
    'Alice microscopy study',
  );
  await expect(
    page.getByRole('navigation', { name: 'Main navigation' }),
  ).toHaveCount(0);
});
