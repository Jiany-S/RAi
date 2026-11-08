/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { test, expect, type Page } from '@playwright/test';
import { login, resetFixture } from './support.js';
import {
  API,
  ORIGIN,
  countDialogs,
  expectContained,
  expectInert,
  fact,
  hasExactText,
  pageCsrf,
  writeHeaders,
} from './security-support.js';

// S3-07 / S3-10: untrusted text (profiles, source names, extracted facts, paper metadata, drafts)
// must render as inert text. Each payload writes to window.__xss if it ever runs, so execution is
// detected even when no dialog would fire. The existing workspace spec already checks one <img>
// paper title, one javascript: paper URL and the fixture's <img> source line; these extend that.

test.beforeEach(async ({ request }) => {
  await resetFixture(request);
});

const payload = {
  script: '<script>window.__xss = "script"</script>',
  img: '<img src=x onerror="window.__xss = \'img\'">',
  svg: '<svg/onload="window.__xss = \'svg\'">',
  iframe: '<iframe srcdoc="<script>parent.__xss = 1</script>"></iframe>',
  js: 'javascript:window.__xss = "js"',
  anchor: '<a href="javascript:window.__xss = \'a\'">open</a>',
  entity: '&lt;b&gt;not bold&lt;/b&gt; &amp; &#60;i&#62;',
  // Right-to-left override, isolates and a right-to-left mark, written as escapes.
  bidi: 'invoice\u202Etxt.exe\u202C \u2066isolate\u2069 \u200Fmark',
  form: '</ul><form action="http://attacker.test"><button>Submit</button></form>',
} as const;
// Hostile markup with no break opportunity, right-to-left override included. layout.spec.ts checks
// containment for plain long text; these also have to stay inert.
const unbroken = (length: number) =>
  '<img/src=x/onerror=window.__xss=1>\u202E'.repeat(length).slice(0, length);
const longTitle = unbroken(200);
const longFact = unbroken(4000);

const sizes = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 375, height: 812 },
] as const;

const documentId = '00000000-0000-4000-8000-0000000000d1';
const connectionId = '00000000-0000-4000-8000-0000000000c1';

async function createProject(
  page: Page,
  body: {
    title: string;
    aims: string[];
    methods: string[];
    keywords: string[];
    context: string[];
  },
) {
  const csrf = await pageCsrf(page);
  const created = await page.request.post(API + '/projects', {
    headers: writeHeaders(csrf),
    data: {
      title: body.title,
      aims: body.aims.map((t) => fact(t)),
      methods: body.methods.map((t) => fact(t)),
      keywords: body.keywords.map((t) => fact(t)),
      context: body.context.map((t) => fact(t, payload.js)),
    },
  });
  expect(created.status()).toBe(200);
}

/** Serves one selected document and one proposed fact per text, all with hostile provenance. */
async function serveHostileSources(page: Page, title: string, texts: string[]) {
  await page.route('**/workspace-api/projects/*/documents', (route) =>
    route.fulfill({
      json: [
        {
          id: documentId,
          connectionId,
          title,
          revision: payload.script,
          selected: true,
          available: true,
        },
      ],
    }),
  );
  await page.route('**/workspace-api/projects/*/proposals', (route) =>
    route.fulfill({
      json: texts.map((text, i) => ({
        id: '00000000-0000-4000-8000-00000000000' + i,
        ownerId: '10000000-0000-4000-8000-000000000001',
        projectId: '00000000-0000-4000-8000-0000000000a1',
        documentId,
        sourceRevision: 'r1',
        sourceEpoch: 1,
        contentHash: 'a'.repeat(64),
        fingerprint: 'b'.repeat(64),
        field: 'aims',
        text,
        classification: 'source',
        source: {
          kind: 'document',
          reference: payload.js,
          locator: payload.iframe,
          recordedAt: new Date().toISOString(),
        },
        extractorVersion: 'structured-text@1',
        modelVersion: null,
        expectedProjectVersion: 1,
        state: 'proposed',
        createdAt: new Date().toISOString(),
        reviewedAt: null,
        available: true,
      })),
    }),
  );
}

/** Serves a Radar result whose recommendations carry the given titles and URLs. */
async function serveHostileRadar(
  page: Page,
  papers: { title: string; url: string }[],
) {
  await page.route('**/workspace-api/projects/*/run/radar', (route) =>
    route.fulfill({
      json: {
        mode: 'offline',
        status: payload.script,
        summary: payload.img + ' ' + payload.bidi,
        retrieval: { status: 'partial', warnings: [payload.svg] },
        evidence: [
          {
            id: payload.anchor,
            source: { reference: payload.js, locator: payload.iframe },
          },
        ],
        recommendations: papers.map((paper) => ({
          paper: {
            title: paper.title,
            authors: [payload.script, payload.bidi],
            year: 2026,
            url: paper.url,
          },
          explanation: { text: payload.entity },
          evidence: [{ reference: payload.anchor }],
          uncertainty: [payload.form],
          score: 1,
        })),
      },
    }),
  );
}

const profileTexts = {
  aims: [
    payload.script,
    payload.img,
    payload.svg,
    payload.entity,
    payload.bidi,
  ],
  methods: [payload.anchor, payload.iframe],
  keywords: [payload.js],
  context: [payload.form],
};

for (const size of sizes)
  test.describe(`${size.name} width`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('hostile project profile text stays inert in the list, the project and the edit form', async ({
      page,
    }) => {
      const dialogs = countDialogs(page);
      await login(page);
      const title = payload.img + ' ' + payload.bidi;
      await createProject(page, { title, ...profileTexts });
      await page.reload();
      await expect(
        page.getByRole('heading', { name: 'Projects', exact: true }),
      ).toBeVisible();
      expect(await hasExactText(page, '.project-card h2', title)).toBe(true);
      expect(await hasExactText(page, '.project-card p', payload.script)).toBe(
        true,
      );
      await expectInert(page, dialogs);
      await expectContained(page);

      await page
        .locator('.project-card')
        .filter({ hasText: 'invoice' })
        .getByRole('button', { name: 'Open project' })
        .click();
      await expect(
        page.getByRole('heading', { name: 'Research workflows' }),
      ).toBeVisible();
      expect(await hasExactText(page, 'h1', title)).toBe(true);
      expect(await page.title()).toContain('<img src=x onerror=');
      for (const text of [
        ...profileTexts.aims,
        ...profileTexts.methods,
        ...profileTexts.keywords,
        ...profileTexts.context,
      ])
        expect(
          await hasExactText(page, '#project-profile li', text),
          'profile shows the literal text ' + text.slice(0, 40),
        ).toBe(true);
      await expectInert(page, dialogs);
      await expectContained(page);

      // The edit form round-trips the same characters as control values, not markup.
      await page.getByText('Edit project profile', { exact: true }).click();
      await expect(
        page.getByRole('textbox', { name: 'Project title' }),
      ).toHaveValue(title);
      await expect(
        page.getByRole('textbox', { name: 'Aims — one per line' }),
      ).toHaveValue(profileTexts.aims.join('\n'));
      await expectInert(page, dialogs);
      await expectContained(page);
    });

    test('hostile source names, extracted facts and provenance stay inert', async ({
      page,
    }) => {
      const dialogs = countDialogs(page);
      await login(page);
      const sourceName = payload.img + ' ' + payload.bidi;
      const facts = [payload.svg, payload.entity, payload.bidi, payload.anchor];
      await serveHostileSources(page, sourceName, facts);
      await page.getByRole('button', { name: 'Open project' }).click();
      await expect(
        page.getByRole('heading', { name: 'Review suggested facts' }),
      ).toBeVisible();
      await expect(
        page.getByRole('checkbox', { name: 'Select ' + sourceName }),
      ).toBeChecked();
      expect(
        await hasExactText(page, '.source-row .source-title', sourceName),
      ).toBe(true);
      expect(await hasExactText(page, '.source-meta bdi', payload.script)).toBe(
        true,
      );
      for (const text of facts)
        expect(await hasExactText(page, 'article.proposal p', text)).toBe(true);
      expect(
        await hasExactText(
          page,
          'article.proposal small',
          payload.js + ' · ' + payload.iframe + ' · structured-text@1',
        ),
      ).toBe(true);
      await expectInert(page, dialogs);
      await expectContained(page);

      // Memory search results come back through the same untrusted path.
      await page.route('**/workspace-api/projects/*/search', (route) =>
        route.fulfill({
          json: [{ text: payload.script, source: { locator: payload.img } }],
        }),
      );
      await page
        .getByRole('textbox', { name: 'Search accepted, available facts' })
        .fill(payload.script);
      await page.getByRole('button', { name: 'Search memory' }).click();
      await expect(
        page.getByText(payload.script + ' · ' + payload.img, { exact: true }),
      ).toBeVisible();
      await expectInert(page, dialogs);
      await expectContained(page);
    });

    test('hostile connection metadata stays inert on the Connections page', async ({
      page,
    }) => {
      const dialogs = countDialogs(page);
      await login(page);
      await page.route('**/workspace-api/connections', (route) =>
        route.fulfill({
          json: [
            {
              id: '00000000-0000-4000-8000-0000000000c2',
              provider: payload.img,
              status: payload.script,
              scopes: [payload.js, payload.bidi],
              syncEnabled: false,
              jobState: payload.svg,
              lastSuccessAt: payload.anchor,
              errorCode: payload.iframe,
            },
          ],
        }),
      );
      await page
        .getByRole('navigation', { name: 'Main navigation' })
        .getByRole('button', { name: 'Connections', exact: true })
        .click();
      // Connection metadata is looked up in fixed tables, so hostile values are not even echoed.
      const main = page.locator('main');
      await expect(
        page.getByRole('heading', { name: 'Connected service', exact: true }),
      ).toBeVisible();
      await expect(
        main.getByText('Status unknown', { exact: true }),
      ).toBeVisible();
      await expect(
        main.getByText('Access: 2 other permissions', { exact: true }),
      ).toBeVisible();
      await expect(
        main.getByText('Last problem: Sync reported a problem.', {
          exact: true,
        }),
      ).toBeVisible();
      const text = (await main.textContent()) ?? '';
      for (const value of Object.values(payload))
        expect(text, 'echoed ' + value.slice(0, 30)).not.toContain(value);
      expect(text).not.toContain('__xss');
      await expectInert(page, dialogs);
      await expectContained(page);
    });

    test('hostile paper metadata, evidence and draft text stay inert and only safe https links render', async ({
      page,
    }) => {
      const dialogs = countDialogs(page);
      await login(page);
      await page.getByRole('button', { name: 'Open project' }).click();
      const urls = [
        'javascript:window.__xss = "u1"',
        'JaVaScRiPt:window.__xss = "u2"',
        ' javascript:window.__xss = "u3"',
        'data:text/html,<script>window.__xss = "u4"</script>',
        'vbscript:msgbox(1)',
        'http://insecure.example/paper',
        'https://user:secret@credentials.example/paper',
        'https://tokens.example/paper?access_token=abc',
        '//attacker.test/protocol-relative',
        'file:///C:/Windows/win.ini',
        'https://safe.example/paper/1',
      ];
      await serveHostileRadar(
        page,
        urls.map((url, i) => ({ title: payload.img + ' #' + i, url })),
      );
      await page.getByRole('button', { name: 'Run Research Radar' }).click();
      await expect(
        page.getByRole('heading', { name: 'Research Radar results' }),
      ).toBeVisible();
      expect(
        await hasExactText(page, 'article.proposal h3', payload.img + ' #0'),
      ).toBe(true);
      expect(
        await hasExactText(
          page,
          'p',
          'Why this was suggested: ' + payload.entity,
        ),
      ).toBe(true);
      expect(
        await hasExactText(page, 'p', payload.img + ' ' + payload.bidi),
      ).toBe(true);
      const links = page.locator('#project-workflows a');
      await expect(links).toHaveCount(1);
      await expect(links).toHaveAttribute(
        'href',
        'https://safe.example/paper/1',
      );
      await expect(links).toHaveAttribute('target', '_blank');
      await expect(links).toHaveAttribute('rel', 'noopener noreferrer');
      await page.getByText('Source evidence (1)', { exact: true }).click();
      expect(
        await hasExactText(
          page,
          'details p',
          [payload.anchor, payload.js, payload.iframe].join(' · '),
        ),
      ).toBe(true);
      await page.getByText('Execution details', { exact: true }).click();
      await expect(page.locator('#project-workflows pre')).toContainText(
        '<script>window.__xss',
      );
      await expectInert(page, dialogs);

      // An internal draft body is untrusted too, and it is labelled internal with no send control.
      await page.route('**/workspace-api/projects/*/run/inbox', (route) =>
        route.fulfill({
          json: {
            mode: 'synthetic_fixture',
            status: 'pending_review',
            draft: {
              content:
                'mailto:someone@example.com ' +
                payload.img +
                ' ' +
                payload.bidi,
            },
          },
        }),
      );
      await page
        .getByRole('textbox', { name: 'Authorized manual EML for Inbox' })
        .fill('Subject: synthetic\n\n' + payload.script);
      await page
        .getByRole('checkbox', { name: 'I am authorized to import this EML.' })
        .check();
      await page.getByRole('button', { name: 'Run Academic Inbox' }).click();
      await expect(
        page.getByRole('heading', { name: 'Internal draft — pending review' }),
      ).toBeVisible();
      await expect(
        page.getByText(
          'Use the trusted review channel for an internal decision. No email has been sent.',
        ),
      ).toBeVisible();
      expect(
        await hasExactText(
          page,
          'p',
          'mailto:someone@example.com ' + payload.img + ' ' + payload.bidi,
        ),
      ).toBe(true);
      await expect(page.locator('a[href^="mailto:" i]')).toHaveCount(0);
      await expectInert(page, dialogs);
    });
  });

test.describe('very long hostile strings at phone width', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('stay inert and contained in the project card, profile, review panel and results', async ({
    page,
  }) => {
    const dialogs = countDialogs(page);
    await login(page);
    await createProject(page, {
      title: longTitle,
      aims: [longFact],
      methods: [longFact],
      keywords: [unbroken(100)],
      context: [longFact],
    });
    await page.reload();
    await expect(page.locator('.project-card')).toHaveCount(2);
    expect(await hasExactText(page, '.project-card h2', longTitle)).toBe(true);
    await expectInert(page, dialogs);
    await expectContained(page);

    await serveHostileSources(page, longTitle, [longFact]);
    await serveHostileRadar(page, [
      { title: longFact, url: 'https://safe.example/' + 'p'.repeat(2000) },
    ]);
    await page
      .locator('.project-card')
      .filter({ hasText: longTitle.slice(0, 60) })
      .getByRole('button', { name: 'Open project' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Review suggested facts' }),
    ).toBeVisible();
    expect(await hasExactText(page, 'h1', longTitle)).toBe(true);
    expect(await hasExactText(page, '#project-profile li', longFact)).toBe(
      true,
    );
    expect(await hasExactText(page, 'article.proposal p', longFact)).toBe(true);
    await expectInert(page, dialogs);
    await expectContained(page);

    await page.getByRole('button', { name: 'Run Research Radar' }).click();
    await expect(
      page.getByRole('heading', { name: 'Research Radar results' }),
    ).toBeVisible();
    expect(await hasExactText(page, 'article.proposal h3', longFact)).toBe(
      true,
    );
    await expectInert(page, dialogs);
    await expectContained(page);
  });
});

for (const path of [
  '%3Cimg%20src=x%20onerror=window.__xss=1%3E',
  '%3Cscript%3Ewindow.__xss=1%3C%2Fscript%3E',
  'javascript:window.__xss=1',
  '..%2F..%2Fworkspace-api%2Fsession',
  '%2e%2e%2fconnections',
  '10000000-0000-4000-8000-00000000000Z',
])
  test(`a hostile project path (${path.slice(0, 24)}) is not reflected and shows page-not-found`, async ({
    page,
  }) => {
    const dialogs = countDialogs(page);
    await login(page);
    await page.goto('/workspace/projects/' + path);
    await expect(page.locator('h1')).toHaveText('Page not found');
    expect(await page.locator('main').textContent()).not.toContain('__xss');
    await expectInert(page, dialogs);
  });

test('the workspace document is served with a script-restricting policy', async ({
  request,
}) => {
  const response = await request.get('/workspace');
  const csp = response.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain('unsafe-inline');
  expect(csp).not.toContain('unsafe-eval');
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("base-uri 'none'");
  expect(response.headers()['x-content-type-options']).toBe('nosniff');
  expect(response.headers()['cache-control']).toBe('no-store');
  expect(new URL(response.url()).origin).toBe(ORIGIN);
});
