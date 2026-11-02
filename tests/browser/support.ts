import { expect, type Page } from '@playwright/test';

/** Shared helpers for the browser specs. Not a spec file: Playwright only runs *.spec.ts. */

export async function resetFixture(request: {
  post: (
    url: string,
    options: { headers: Record<string, string>; data: object },
  ) => Promise<{ ok(): boolean }>;
}): Promise<void> {
  const reset = await request.post('/fixture/reset', {
    headers: { origin: 'http://127.0.0.1:4317' },
    data: {},
  });
  expect(reset.ok()).toBe(true);
}

export async function login(page: Page, user = 'Alice'): Promise<void> {
  await page.goto('/workspace');
  await page.getByRole('button', { name: 'Use synthetic ' + user }).click();
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true }),
  ).toBeVisible();
}

export interface WorkspaceView {
  /** Test title fragment. */
  readonly name: string;
  /** The visible h1 text in the current build. */
  readonly h1: string | RegExp;
  /** The navigation item that carries aria-current="page" in the current build. */
  readonly current: 'Projects' | 'Connections' | 'ChatGPT setup';
  open(page: Page): Promise<void>;
}

const nav = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('button', {
      name,
      exact: true,
    });

/** The five main views: signed out, then the four signed-in screens. */
export const views: readonly WorkspaceView[] = [
  {
    name: 'signed-out landing',
    h1: 'Make room for your research.',
    // The navigation is shown before sign-in and defaults to Projects (known UX issue, see report).
    current: 'Projects',
    async open(page) {
      await page.goto('/workspace');
      await expect(
        page.getByRole('button', { name: 'Use synthetic Alice' }),
      ).toBeVisible();
    },
  },
  {
    name: 'projects',
    h1: 'Projects',
    current: 'Projects',
    async open(page) {
      await login(page);
    },
  },
  {
    name: 'a project',
    h1: 'Alice microscopy study',
    current: 'Projects',
    async open(page) {
      await login(page);
      await page.getByRole('button', { name: 'Open project' }).click();
      await expect(
        page.getByRole('heading', { name: 'Research workflows' }),
      ).toBeVisible();
    },
  },
  {
    name: 'connections',
    h1: 'Connections',
    current: 'Connections',
    async open(page) {
      await login(page);
      await nav(page, 'Connections').click();
      await expect(
        page.getByRole('heading', { name: 'Connections', level: 1 }),
      ).toBeVisible();
    },
  },
  {
    name: 'ChatGPT setup',
    h1: 'Connect RAi to ChatGPT',
    current: 'ChatGPT setup',
    async open(page) {
      await login(page);
      await nav(page, 'ChatGPT setup').click();
      await expect(
        page.getByRole('heading', { name: 'Connect RAi to ChatGPT', level: 1 }),
      ).toBeVisible();
    },
  },
];

export const viewports = [
  { name: 'phone', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 800 },
] as const;

export const navigation = nav;
