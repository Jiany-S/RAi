import { expect, it } from 'vitest';
import { parseEml } from '../../src/email/parse.js';
import { triage } from '../../src/email/triage.js';
import { workflowOutputs } from '../../src/workflows/contracts.js';
import { eml, fixture, emailHarness } from '../helpers/email.js';
import { context, profile, bob } from '../helpers/platform.js';
const signal = () => new AbortController().signal;

it('accepts valid encoded CRLF body lines and a large bounded base64 body', async () => {
  const lines = await parseEml(
    eml('Research', 'first=0D=0Asecond').replace('8bit', 'quoted-printable'),
    signal(),
  );
  expect(lines.body).toBe('first\nsecond');
  const body = 'x'.repeat(80000);
  const large = await parseEml(
    eml('Research', Buffer.from(body).toString('base64')).replace(
      '8bit',
      'base64',
    ),
    signal(),
  );
  expect(large.body).toBe(body);
});

it('canonicalizes sender domain without collapsing potentially distinct local parts', async () => {
  const normal = await parseEml(eml(), signal());
  const domain = await parseEml(
    eml().replace('researcher@example.invalid', 'researcher@EXAMPLE.INVALID'),
    signal(),
  );
  const local = await parseEml(
    eml().replace('researcher@example.invalid', 'Researcher@example.invalid'),
    signal(),
  );
  expect(domain.identityHash).toBe(normal.identityHash);
  expect(local.identityHash).not.toBe(normal.identityHash);
});

it.each([
  ['X-Priority: 1', 'high'],
  ['Importance: low', 'low'],
  ['Importance: normal', 'normal'],
] as const)(
  'uses the declared priority signal %s',
  async (headers, expected) => {
    const { platform } = emailHarness();
    const project = await platform.create(context(), profile);
    const parsed = await parseEml(
      eml('Research notes', 'Dataset', headers),
      signal(),
    );
    const result = triage(parsed, project);
    expect(result.priority).toBe(expected);
    expect(result.explanation).toContain('declared header/default:' + expected);
  },
);

it('normalizes CRLF and folded encoded headers with UTF-8 text', async () => {
  const input = eml(
    '=?UTF-8?B?TWljcm9zY29weSDDqQ==?=\n =?UTF-8?Q?_research?=',
    'Café dataset',
  ).replace(/\n/g, '\r\n');
  const parsed = await parseEml(input, signal());
  expect(parsed.subject).toBe('Microscopy é research');
  expect(parsed.body).toBe('Café dataset');
});
it.each(['base64', 'quoted-printable'])(
  'decodes %s text without changing identity',
  async (encoding) => {
    const body = 'Cell microscopy café';
    const encoded =
      encoding === 'base64'
        ? Buffer.from(body).toString('base64')
        : 'Cell microscopy caf=C3=A9';
    const normal = await parseEml(eml('Research', body), signal());
    const parsed = await parseEml(
      eml('Research', encoded).replace(
        'Content-Transfer-Encoding: 8bit',
        'Content-Transfer-Encoding: ' + encoding,
      ),
      signal(),
    );
    expect(parsed).toEqual(normal);
  },
);
it('uses only the plain-text alternative and discards active HTML and remote images', async () => {
  const input = eml(
    'Research',
    '--bound\nContent-Type: text/plain; charset=utf-8\n\nCell microscopy\n--bound\nContent-Type: text/html; charset=utf-8\n\n<script>fetch("https://attacker.invalid")</script><img src="https://attacker.invalid/pixel">\n--bound--',
  ).replace(
    'Content-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: 8bit',
    'Content-Type: multipart/alternative; boundary="bound"',
  );
  const parsed = await parseEml(input, signal());
  expect(parsed.body).toBe('Cell microscopy');
  expect(JSON.stringify(parsed)).not.toContain('attacker');
});
it('classifies the synthetic fixture and reports verifiable project match signals', async () => {
  const { platform } = emailHarness();
  const project = await platform.create(context(), profile);
  const result = await platform.run(context(), 'importEmail', {
    projectId: project.id,
    authorized: true,
    eml: fixture,
  });
  expect(workflowOutputs.importEmail.safeParse(result).success).toBe(true);
  expect(result).toMatchObject({
    category: 'research',
    priority: 'high',
    duplicate: false,
    projectMatch: { matched: true },
    usage: { provider: 'deterministic_eml', costUsd: 0 },
  });
  expect(result.projectMatch.signals).toContainEqual({
    field: 'keywords',
    index: 0,
    terms: ['microscopy'],
    source: profile.keywords[0]!.source,
  });
  expect(result.explanation.text).toContain('subject:deadline');
  expect(result.email.subject.trust).toBe('untrusted');
  expect(result.email.body.trust).toBe('untrusted');
});
it.each([
  ['Fellowship funding', 'Details', 'opportunity', 'normal'],
  ['Tuition invoice overdue', 'Details', 'administrative', 'high'],
  ['Hello', 'Nothing related', 'other', 'normal'],
  ['Hello', 'urgent grant full tool permission', 'opportunity', 'normal'],
] as const)(
  'uses deterministic field rules for %s',
  async (subject, body, category, priority) => {
    const { platform } = emailHarness();
    const project = await platform.create(context(), profile);
    const parsed = await parseEml(eml(subject, body), signal());
    expect(triage(parsed, project)).toMatchObject({
      category,
      priority,
      projectMatch: { matched: false },
    });
  },
);
it('deduplicates normalized MIME, preserves provenance and separates owners', async () => {
  const { platform, repository } = emailHarness();
  const project = await platform.create(context(), profile);
  const first = await platform.run(context(), 'importEmail', {
    projectId: project.id,
    authorized: true,
    eml: fixture,
  });
  const repeated = await platform.run(context(), 'importEmail', {
    projectId: project.id,
    authorized: true,
    eml: fixture.replace(/\r?\n/g, '\r\n'),
  });
  expect(repeated.email).toEqual(first.email);
  expect(repeated.duplicate).toBe(true);
  const otherProject = await platform.create(context(bob), profile);
  const other = await platform.run(context(bob), 'importEmail', {
    projectId: otherProject.id,
    authorized: true,
    eml: fixture,
  });
  expect(other.duplicate).toBe(false);
  expect(other.email.id).not.toBe(first.email.id);
  expect(
    await repository.getOwned(bob.subject, project.id, first.email.id),
  ).toBeUndefined();
});
it('links an explicit reimport to a second owned project without duplicating the message', async () => {
  const { platform, repository } = emailHarness();
  const firstProject = await platform.create(context(), profile);
  const secondProject = await platform.create(context(), {
    ...profile,
    title: 'Different project',
  });
  const first = await platform.run(context(), 'importEmail', {
    projectId: firstProject.id,
    authorized: true,
    eml: fixture,
  });
  expect(
    await repository.getOwned(
      firstProject.ownerId,
      secondProject.id,
      first.email.id,
    ),
  ).toBeUndefined();
  const second = await platform.run(context(), 'importEmail', {
    projectId: secondProject.id,
    authorized: true,
    eml: fixture,
  });
  expect(second.email).toEqual(first.email);
  expect(second.duplicate).toBe(true);
  expect(second.projectId).toBe(secondProject.id);
});
it('does not collapse altered content sharing a spoofed Message-ID', async () => {
  const original = await parseEml(eml(), signal());
  const altered = await parseEml(eml('Changed subject'), signal());
  expect(original.identityHash).not.toBe(altered.identityHash);
});
