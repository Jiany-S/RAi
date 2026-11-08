/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { test, expect, type Page } from '@playwright/test';
import { extraViews, navigation, resetFixture, views } from './support.js';

// Lightweight in-page accessibility checks with no extra dependency. They characterize what the
// workspace does today; they are not a substitute for an automated rule engine (see the report).

test.beforeEach(async ({ request }) => {
  await resetFixture(request);
});

const CONTROLS = 'input:not([type="hidden"]), textarea, select';
const BUTTONS =
  'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"]';

async function visibleCount(page: Page, selector: string): Promise<number> {
  return page.evaluate(
    (sel) =>
      [...document.querySelectorAll<HTMLElement>(sel)].filter(
        (el) =>
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility !== 'hidden',
      ).length,
    selector,
  );
}

for (const view of [...views, ...extraViews]) {
  test.describe(view.name, () => {
    test('every input, textarea and select has an accessible name', async ({
      page,
    }) => {
      await view.open(page);
      const controls = page.locator(CONTROLS);
      const total = await controls.count();
      for (let i = 0; i < total; i++) {
        const control = controls.nth(i);
        if (!(await control.isVisible())) continue;
        // The browser's own accessible-name computation: label, aria-label, aria-labelledby or title.
        await expect(
          control,
          `control ${i} (${await control.evaluate((el) => el.outerHTML.slice(0, 80))})`,
        ).toHaveAccessibleName(/\S/);
      }
    });

    test('every button has an accessible name', async ({ page }) => {
      await view.open(page);
      const buttons = page.locator(BUTTONS);
      const total = await buttons.count();
      expect(total, 'the view has buttons').toBeGreaterThan(0);
      for (let i = 0; i < total; i++) {
        const button = buttons.nth(i);
        if (!(await button.isVisible())) continue;
        await expect(button, `button ${i}`).toHaveAccessibleName(/\S/);
      }
    });

    test('images and graphics have text alternatives', async ({ page }) => {
      await view.open(page);
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        for (const img of document.querySelectorAll('img'))
          if (!img.hasAttribute('alt'))
            out.push('img without alt: ' + (img.getAttribute('src') ?? ''));
        for (const el of document.querySelectorAll('svg, [role="img"]')) {
          const decorative =
            el.getAttribute('aria-hidden') === 'true' ||
            el.getAttribute('role') === 'presentation';
          const named =
            el.getAttribute('aria-label') ||
            el.getAttribute('aria-labelledby') ||
            el.querySelector('title');
          if (!decorative && !named)
            out.push('unnamed graphic: ' + el.tagName.toLowerCase());
        }
        return out;
      });
      expect(problems).toEqual([]);
    });

    for (const size of [
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'phone', width: 375, height: 812 },
    ])
      for (const scheme of ['light', 'dark'] as const) {
        test.describe(`${size.name} width, ${scheme} scheme`, () => {
          test.use({
            viewport: { width: size.width, height: size.height },
            colorScheme: scheme,
          });
          test('visible text meets WCAG AA contrast', async ({ page }) => {
            await view.open(page);
            const result = await measureContrast(page);
            expect(
              result.checked,
              'text elements were measured',
            ).toBeGreaterThan(3);
            expect(
              result.failures,
              `contrast failures at ${size.width}px`,
            ).toEqual([]);
          });
        });
      }

    test('Tab moves a visible focus ring through the navigation and the main actions', async ({
      page,
      browserName,
    }) => {
      await view.open(page);
      await resetTabStart(page);
      const stops: {
        name: string;
        visibleRing: boolean;
        inViewport: boolean;
      }[] = [];
      for (let i = 0; i < 16; i++) {
        await page.keyboard.press('Tab');
        const stop = await page.evaluate(describeFocus);
        // Focus has left the page (browser chrome) once nothing is active or the last control stays active.
        if (
          stop.name === '(body)' ||
          stop.name === stops[stops.length - 1]?.name
        )
          break;
        stops.push(stop);
      }
      const names = stops.map((s) => s.name);
      // The skip link is first, then the three navigation items in order (no navigation is shown
      // before sign-in). WebKit does not put links in the Tab order by default, so the skip link is
      // absent there (see the report).
      const navOrder =
        view.current === null
          ? []
          : ['Projects', 'Connections', 'ChatGPT setup'];
      const lead =
        browserName === 'webkit'
          ? navOrder
          : ['Skip to workspace', ...navOrder];
      expect(names.slice(0, lead.length)).toEqual(lead);
      expect(
        stops.length,
        'a main action is reachable after the navigation',
      ).toBeGreaterThan(lead.length);
      for (const stop of stops) {
        expect(
          stop.visibleRing,
          `no visible focus indicator on "${stop.name}"`,
        ).toBe(true);
        // WebKit does not scroll a focused control into view during this walk (see the report).
        if (browserName !== 'webkit')
          expect(
            stop.inViewport,
            `"${stop.name}" is focused outside the viewport`,
          ).toBe(true);
      }
    });
  });
}

test('Shift+Tab walks back through the navigation in reverse order', async ({
  page,
}) => {
  await views[1]!.open(page);
  await navigation(page, 'ChatGPT setup').focus();
  await page.keyboard.press('Shift+Tab');
  expect((await page.evaluate(describeFocus)).name).toBe('Connections');
  await page.keyboard.press('Shift+Tab');
  expect((await page.evaluate(describeFocus)).name).toBe('Projects');
});

test('the navigation can be operated with the keyboard alone', async ({
  page,
}) => {
  await views[1]!.open(page);
  await navigation(page, 'Connections').focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Connections', level: 1 }),
  ).toBeVisible();
  await expect(navigation(page, 'Connections')).toHaveAttribute(
    'aria-current',
    'page',
  );
  await navigation(page, 'ChatGPT setup').focus();
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('heading', { name: 'Connect RAi to ChatGPT', level: 1 }),
  ).toBeVisible();
});

test('the skip link is the first tab stop and targets the main region', async ({
  page,
  browserName,
}) => {
  await views[1]!.open(page);
  await resetTabStart(page);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to workspace' });
  // WebKit leaves links out of the Tab order by default, so only the target is checked there.
  if (browserName !== 'webkit') await expect(skip).toBeFocused();
  await expect(skip).toHaveAttribute('href', '#content');
  await expect(page.locator('main#content')).toHaveCount(1);
});

test('the signed-out call to action is reachable by keyboard and shows a focus ring', async ({
  page,
}) => {
  await views[0]!.open(page);
  await resetTabStart(page);
  const seen: string[] = [];
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(describeFocus);
    seen.push(stop.name);
    if (stop.name === 'Use synthetic Alice')
      expect(stop.visibleRing).toBe(true);
  }
  expect(seen).toContain('Use synthetic Alice');
  expect(seen).toContain('Use synthetic Bob');
});

test('form fields keep their visible label text tied to the control', async ({
  page,
}) => {
  await views[1]!.open(page);
  const labelled = await page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLInputElement>(
        'textarea, input[type="text"]',
      ),
    ].map((el) => ({
      hasLabel: (el.labels?.length ?? 0) > 0,
      text: el.labels?.[0]?.textContent?.trim().length ?? 0,
    })),
  );
  expect(labelled.length).toBeGreaterThan(0);
  for (const item of labelled)
    expect(item).toEqual({ hasLabel: true, text: expect.any(Number) });
  expect(await visibleCount(page, CONTROLS)).toBeGreaterThan(0);
});

/** Puts the sequential-focus start point back at the top of the document without reloading the page. */
async function resetTabStart(page: Page): Promise<void> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
    window.scrollTo(0, 0);
  });
}

/** Describes document.activeElement: its accessible name, and whether a focus indicator is rendered. */
function describeFocus() {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body)
    return { name: '(body)', visibleRing: false, inViewport: false };
  const cs = getComputedStyle(el);
  const outline =
    cs.outlineStyle !== 'none' &&
    parseFloat(cs.outlineWidth) > 0 &&
    cs.outlineColor !== 'transparent';
  const shadow = cs.boxShadow !== 'none' && cs.boxShadow !== '';
  const labelledby = el.getAttribute('aria-labelledby');
  const name =
    el.getAttribute('aria-label') ||
    (labelledby
      ? labelledby
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ')
      : '') ||
    (el as HTMLInputElement).labels?.[0]?.textContent ||
    el.textContent ||
    el.getAttribute('title') ||
    '';
  const r = el.getBoundingClientRect();
  return {
    name: name.replace(/\s+/g, ' ').trim(),
    visibleRing: outline || shadow,
    inViewport:
      r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth,
  };
}

/** WCAG 2.x contrast of rendered text against its effective background, computed in the page. */
async function measureContrast(
  page: Page,
): Promise<{ checked: number; failures: string[]; skipped: number }> {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    type Rgba = [number, number, number, number];
    const parse = (css: string): Rgba => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, a! / 255];
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2]
        .map(
          (i) => (top[i]! * top[3] + bottom[i]! * bottom[3] * (1 - top[3])) / a,
        )
        .concat(a) as Rgba;
    };
    const lum = ([r, g, b]: Rgba) => {
      const c = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    };
    let checked = 0;
    let skipped = 0;
    const failures: string[] = [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    const seen = new Set<Element>();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || seen.has(el) || !node.textContent?.trim()) continue;
      seen.add(el);
      if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (
        el.getClientRects().length === 0 ||
        cs.visibility === 'hidden' ||
        rect.width === 0 ||
        rect.height === 0
      )
        continue;
      // Off-screen content such as an unfocused skip link is not rendered to the user.
      if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth)
        continue;
      if ((el as HTMLButtonElement).disabled || el.closest(':disabled'))
        continue; // inactive controls are exempt
      // Effective opacity and background, composited from the page down to the element.
      let opacity = 1;
      const layers: Rgba[] = [];
      let unverifiable = false;
      for (let a: Element | null = el; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        opacity *= parseFloat(s.opacity);
        if (s.backgroundImage !== 'none') unverifiable = true;
        const bg = parse(s.backgroundColor);
        if (bg[3] > 0) layers.push(bg);
      }
      if (unverifiable) {
        skipped++;
        continue;
      }
      let background: Rgba = [255, 255, 255, 1];
      for (const layer of layers.reverse())
        background = over(layer, background);
      const fg = parse(cs.color);
      const text = over([fg[0], fg[1], fg[2], fg[3] * opacity], background);
      const ratio =
        (Math.max(lum(text), lum(background)) + 0.05) /
        (Math.min(lum(text), lum(background)) + 0.05);
      const size = parseFloat(cs.fontSize);
      const bold = parseInt(cs.fontWeight, 10) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      checked++;
      if (ratio < (large ? 3 : 4.5))
        failures.push(
          `${el.tagName.toLowerCase()}.${el.className} "${(node.textContent ?? '').trim().slice(0, 30)}" ${ratio.toFixed(2)}:1 < ${large ? 3 : 4.5}`,
        );
    }
    return { checked, failures, skipped };
  });
}
