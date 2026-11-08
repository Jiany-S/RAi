/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { test, expect } from '@playwright/test';
import {
  extraViews,
  navigation,
  resetFixture,
  viewports,
  views,
} from './support.js';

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
          const overflow = await page.evaluate(() => {
            const scrolls = (el: Element): boolean => {
              for (let p = el.parentElement; p; p = p.parentElement)
                if (/(auto|scroll)/.test(getComputedStyle(p).overflowX))
                  return true;
              return false;
            };
            return {
              document:
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth,
              body:
                document.body.scrollWidth -
                document.documentElement.clientWidth,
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
          expect(
            overflow.body,
            'body is wider than the viewport',
          ).toBeLessThanOrEqual(0);
          expect(overflow.wide, 'elements extend past the right edge').toEqual(
            [],
          );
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
