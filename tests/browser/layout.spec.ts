/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { test, expect, type Page } from '@playwright/test';
import {
  createProject,
  extraViews,
  navigation,
  resetFixture,
  viewports,
  views,
  writeHeaders,
} from './support.js';

async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const scrolls = (el: Element): boolean => {
      for (let p = el.parentElement; p; p = p.parentElement)
        if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) return true;
      return false;
    };
    return {
      document:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
      body: document.body.scrollWidth - document.documentElement.clientWidth,
      wide: [...document.querySelectorAll<HTMLElement>('body *')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.width > 0 &&
            r.right > document.documentElement.clientWidth + 1 &&
            getComputedStyle(el).position !== 'fixed' &&
            // Content inside a deliberate horizontal scroller is not page overflow.
            !scrolls(el)
          );
        })
        .map((el) => el.tagName.toLowerCase() + '.' + el.className)
        .slice(0, 5),
    };
  });
  expect(
    overflow.document,
    'document scrolls horizontally',
  ).toBeLessThanOrEqual(0);
  expect(overflow.body, 'body is wider than the viewport').toBeLessThanOrEqual(
    0,
  );
  expect(overflow.wide, 'elements extend past the right edge').toEqual([]);
}

// Characterization of the current layout: these assertions describe what the workspace does today at
// three viewport sizes. Known UX issues are listed in the report and are NOT encoded as failing tests.

test.beforeEach(async ({ request }) => {
  await resetFixture(request);
});

for (const viewport of viewports) {
  test.describe(`${viewport.name} ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const view of [...views, ...extraViews]) {
      test.describe(view.name, () => {
        test('has no horizontal overflow', async ({ page }) => {
          await view.open(page);
          await expectNoOverflow(page);
        });

        test('has exactly one visible h1 with the expected text', async ({
          page,
        }) => {
          await view.open(page);
          const h1 = page.locator('h1');
          await expect(h1).toHaveCount(1);
          await expect(h1).toBeVisible();
          await expect(h1).toHaveText(view.h1);
          // Headings do not skip a level on the way down from the h1.
          const levels = await page.evaluate(() =>
            [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')]
              .filter((h) => (h as HTMLElement).getClientRects().length > 0)
              .map((h) => Number(h.tagName.slice(1))),
          );
          expect(levels[0]).toBe(1);
          for (let i = 1; i < levels.length; i++)
            expect(
              levels[i]! - levels[i - 1]!,
              `heading order ${levels.join(',')}`,
            ).toBeLessThanOrEqual(1);
        });

        test('keeps the navigation reachable and marks the current item', async ({
          page,
        }) => {
          await view.open(page);
          const nav = page.getByRole('navigation', { name: 'Main navigation' });
          if (view.current === null) {
            // Signed out: no private navigation is rendered at all.
            await expect(nav).toHaveCount(0);
            return;
          }
          await expect(nav).toBeVisible();
          const items = ['Projects', 'Connections', 'ChatGPT setup'];
          for (const name of items) {
            const item = navigation(page, name);
            await expect(item).toBeVisible();
            await expect(item).toBeEnabled();
            await item.scrollIntoViewIfNeeded();
            // The control is actually hit at its centre, not covered by another element.
            const covered = await item.evaluate((el) => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(
                r.left + r.width / 2,
                r.top + r.height / 2,
              );
              return !(hit === el || el.contains(hit));
            });
            expect(covered, `${name} is covered`).toBe(false);
          }
          await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
          await expect(navigation(page, view.current)).toHaveAttribute(
            'aria-current',
            'page',
          );
          for (const name of items.filter((n) => n !== view.current))
            await expect(navigation(page, name)).not.toHaveAttribute(
              'aria-current',
              /.+/,
            );
        });
      });
    }
  });
}

test.describe('at a phone width', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the navigation moves between views and keeps exactly one current item', async ({
    page,
  }) => {
    await views[1]!.open(page);
    for (const name of ['Connections', 'ChatGPT setup', 'Projects'] as const) {
      await navigation(page, name).click();
      await expect(navigation(page, name)).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(
        page
          .getByRole('navigation', { name: 'Main navigation' })
          .locator('[aria-current="page"]'),
      ).toHaveCount(1);
      await expect(page.locator('h1')).toHaveCount(1);
    }
  });
});

test('the page declares its language and has a single main landmark', async ({
  page,
}) => {
  await views[1]!.open(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(
    page.getByRole('navigation', { name: 'Main navigation' }),
  ).toHaveCount(1);
});

for (const size of [
  { name: 'phone', width: 375, height: 812 },
  { name: 'desktop', width: 1280, height: 800 },
])
  test.describe(`long unbroken text at ${size.name} width`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });
    const long = (n: number) => 'x'.repeat(n);

    /** The account name is bounded at 200 by the session schema, and the fixture cannot set it. */
    async function longAccountName(page: Page) {
      await page.route('**/workspace-api/session', async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: { ...(await response.json()), name: long(200) },
        });
      });
    }
    async function setup(page: Page, baseURL: string) {
      await longAccountName(page);
      await page.goto('/workspace');
      await page.getByRole('button', { name: 'Use synthetic Alice' }).click();
      await expect(
        page.getByRole('heading', { name: 'Projects', exact: true }),
      ).toBeVisible();
      return createProject(page, baseURL, {
        title: long(200),
        aims: [long(4000)],
        methods: [long(4000)],
        keywords: [long(100), long(100), long(100)],
        context: [long(4000)],
      });
    }

    test('in the project list', async ({ page, baseURL }) => {
      await setup(page, baseURL!);
      await page.reload();
      await expect(page.locator('.project-card')).toHaveCount(2);
      await expectNoOverflow(page);
    });

    test('in sources, facts, memory, evidence, papers and drafts', async ({
      page,
      baseURL,
    }) => {
      const id = await setup(page, baseURL!);
      // The fixture's own document and extractor produce short text, so their responses are
      // lengthened on the way to the browser; the rows themselves are real.
      const headers = await writeHeaders(page, baseURL!);
      const connections = (await (
        await page.request.get('/workspace-api/connections')
      ).json()) as { id: string; provider: string }[];
      const drive = connections.find((c) => c.provider === 'google-drive')!;
      await page.request.post('/workspace-api/connections/' + drive.id, {
        headers,
        data: { action: 'reconnect' },
      });
      const documents = (await (
        await page.request.get(`/workspace-api/projects/${id}/documents`)
      ).json()) as { id: string }[];
      await page.request.post(`/workspace-api/projects/${id}/selections`, {
        headers,
        data: { documentId: documents[0]!.id, selected: true },
      });
      const ingest = await page.request.post(
        `/workspace-api/projects/${id}/ingest`,
        {
          headers,
          data: { documentId: documents[0]!.id, expectedProjectVersion: 1 },
        },
      );
      expect(ingest.ok()).toBe(true);
      await page.route(
        '**/workspace-api/projects/*/documents',
        async (route) => {
          const response = await route.fetch();
          const rows = (await response.json()) as object[];
          await route.fulfill({
            response,
            json: rows.map((row) => ({
              ...row,
              title: long(256),
              revision: long(128),
            })),
          });
        },
      );
      const lengthen = (row: { source: Record<string, unknown> }) => ({
        ...row,
        text: long(4000),
        extractorVersion: long(100),
        source: { ...row.source, reference: long(512), locator: long(256) },
      });
      await page.route(
        '**/workspace-api/projects/*/proposals',
        async (route) => {
          const response = await route.fetch();
          const rows = (await response.json()) as {
            source: Record<string, unknown>;
            state: string;
          }[];
          await route.fulfill({ response, json: rows.map(lengthen) });
        },
      );
      await page.route('**/workspace-api/projects/*/search', (route) =>
        route.fulfill({
          json: [
            {
              text: long(4000),
              source: { reference: long(512), locator: long(256) },
            },
          ],
        }),
      );
      await page.route('**/workspace-api/projects/*/run/radar', (route) =>
        route.fulfill({
          json: {
            mode: 'offline',
            status: 'partial',
            summary: long(1000),
            retrieval: {
              status: long(100),
              warnings: [long(500)],
            },
            recommendations: [
              {
                paper: {
                  title: long(4000),
                  authors: [long(500), long(500)],
                  year: 2026,
                  url: 'https://example.org/' + long(500),
                },
                explanation: long(4000),
                score: 1,
                fit: long(100),
                evidence: [{ reference: long(500) }],
                uncertainty: [long(500)],
              },
            ],
            draft: { content: long(4000) },
            evidence: [
              {
                id: long(200),
                source: { reference: long(512), locator: long(256) },
              },
            ],
          },
        }),
      );
      await page.goto('/workspace/projects/' + id);
      await expect(page.locator('article.proposal').first()).toBeVisible();
      await expect(page.locator('.source-title')).toContainText('xxx');
      await page
        .getByRole('textbox', { name: 'Search accepted, available facts' })
        .fill('x');
      await page.getByRole('button', { name: 'Search memory' }).click();
      await expect(page.locator('#project-memory bdi').first()).toBeVisible();
      await page.getByRole('button', { name: 'Run Research Radar' }).click();
      await expect(
        page.getByRole('heading', { name: 'Internal draft' }),
      ).toBeVisible();
      await page.evaluate(() => {
        for (const details of document.querySelectorAll('details'))
          details.open = true;
      });
      await expectNoOverflow(page);
    });

    test('on connection cards', async ({ page, baseURL }) => {
      await setup(page, baseURL!);
      await page.route('**/workspace-api/connections', async (route) => {
        const response = await route.fetch();
        const rows = (await response.json()) as object[];
        await route.fulfill({
          response,
          json: rows.map((row) => ({
            ...row,
            status: 'active',
            syncEnabled: true,
            jobState: 'partial',
            scopes: [long(128)],
            errorCode: 'X'.repeat(64),
          })),
        });
      });
      await page.goto('/workspace/connections');
      await expect(page.locator('.connection-card')).toHaveCount(2);
      await expectNoOverflow(page);
    });
  });
