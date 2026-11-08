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
  /** The navigation item that carries aria-current="page", or null when there is no navigation. */
  readonly current: 'Projects' | 'Connections' | 'ChatGPT setup' | null;
  /** The view's own path, restored by a reload. */
  readonly path: string | RegExp;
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
    // The navigation is private workspace chrome and is not shown before sign-in.
    current: null,
    path: '/workspace',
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
    path: '/workspace',
    async open(page) {
      await login(page);
    },
  },
  {
    name: 'a project',
    h1: 'Alice microscopy study',
    current: 'Projects',
    path: /\/workspace\/projects\/[0-9a-f-]{36}$/,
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
    path: '/workspace/connections',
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
    path: '/workspace/chatgpt',
    async open(page) {
      await login(page);
      await nav(page, 'ChatGPT setup').click();
      await expect(
        page.getByRole('heading', { name: 'Connect RAi to ChatGPT', level: 1 }),
      ).toBeVisible();
    },
  },
];

/** A well-formed project ID that no fixture user owns. */
export const unknownProjectId = '00000000-0000-4000-8000-0000000000aa';

/** Views outside the main navigation that still get the layout and accessibility checks. */
export const extraViews: readonly WorkspaceView[] = [
  {
    name: 'project not found',
    h1: 'Project not found',
    current: 'Projects',
    path: '/workspace/projects/' + unknownProjectId,
    async open(page) {
      await login(page);
      await page.goto('/workspace/projects/' + unknownProjectId);
      await expect(
        page.getByRole('heading', { name: 'Project not found', level: 1 }),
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

/** The API headers a same-origin browser request carries, for setting up data through the fixture. */
export async function writeHeaders(page: Page, baseURL: string) {
  const response = await page.request.get('/workspace-api/session');
  expect(response.ok()).toBe(true);
  const { csrfToken } = (await response.json()) as { csrfToken: string };
  return { origin: baseURL, 'x-csrf-token': csrfToken };
}

/** Creates a project through the fixture's real API and returns its ID. */
export async function createProject(
  page: Page,
  baseURL: string,
  profile: {
    title: string;
    aims: string[];
    methods: string[];
    keywords: string[];
    context?: string[];
  },
): Promise<string> {
  const fact = (text: string) => ({
    text,
    source: {
      kind: 'manual',
      reference: 'browser:test-setup',
      recordedAt: new Date().toISOString(),
    },
  });
  const response = await page.request.post('/workspace-api/projects', {
    headers: await writeHeaders(page, baseURL),
    data: {
      title: profile.title,
      aims: profile.aims.map(fact),
      methods: profile.methods.map(fact),
      keywords: profile.keywords.map(fact),
      context: (profile.context ?? []).map(fact),
    },
  });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { id: string }).id;
}
