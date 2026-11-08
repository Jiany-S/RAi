import { test, expect, type Page } from '@playwright/test';

// The live-Radar demo fixture on port 4318. These specs never press "Run Research Radar", so they
// make no outside request; the live search itself is covered by tests/unit/workspace-live-radar.test.ts.
test.use({ baseURL: 'http://127.0.0.1:4318' });

async function open(page: Page) {
  await page.goto('/workspace');
  await page.getByRole('button', { name: 'Use synthetic Alice' }).click();
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true }),
  ).toBeVisible();
}

test('says plainly that papers are real and everything else is fictional', async ({
  page,
}) => {
  await open(page);
  await expect(
    page.getByText('Papers from Research Radar are real'),
  ).toBeVisible();
  await expect(
    page.getByText('Users, projects and documents are fictional'),
  ).toBeVisible();
});

test("Alice's project is the RAG faithfulness profile, Bob keeps the microscopy one", async ({
  page,
}) => {
  await open(page);
  await expect(
    page.getByRole('heading', { name: 'RAG faithfulness study' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.locator('h1')).toHaveText('RAG faithfulness study');
  await expect(
    page.getByRole('button', { name: 'Run Research Radar' }),
  ).toBeEnabled();
});

test('the Evaluation page reports the measured numbers and their limits', async ({
  page,
}) => {
  await open(page);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Evaluation', exact: true }).click();
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(
    nav.getByRole('button', { name: 'Evaluation', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  const table = page.getByRole('table', {
    name: /Ranking quality at the top five results/,
  });
  await expect(table.getByRole('row')).toHaveCount(5);
  const rows = await table.getByRole('row').allInnerTexts();
  expect(rows.join('\n')).toContain('0.3761');
  expect(rows.join('\n')).toContain('0.4959');
  await expect(
    page.getByText('cannot establish general relevance'),
  ).toBeVisible();
});

test('the Evaluation page has its own URL that survives a reload', async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('button', { name: 'Evaluation', exact: true })
    .click();
  await expect(page).toHaveURL(/\/workspace\/evaluation$/);
  await page.reload();
  await expect(page.locator('h1')).toHaveText(
    'How well does Research Radar rank papers?',
  );
  await expect(
    page.getByRole('table', { name: /Ranking quality at the top five/ }),
  ).toBeVisible();
});

test.describe('at a phone width', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test('the Evaluation page does not overflow', async ({ page }) => {
    await open(page);
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('button', { name: 'Evaluation', exact: true })
      .click();
    await expect(page.locator('h1')).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test('the default fixture has no live mode and no Evaluation page', async ({
  page,
  baseURL,
}) => {
  expect(baseURL).toBe('http://127.0.0.1:4318');
  await page.goto('http://127.0.0.1:4317/workspace');
  await page.getByRole('button', { name: 'Use synthetic Alice' }).click();
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Evaluation' })).toHaveCount(0);
  await expect(
    page.getByText('Papers from Research Radar are real'),
  ).toHaveCount(0);
});
